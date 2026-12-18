<script module lang="ts">
  import { ASH_PLACES, buildAshModel, MERAPI, radialProfile } from '../lib/hazard/ash';
  import { areaAbove, contourRings, gridIntegral, sampleGrid, windFrame, type Grid } from '../lib/hazard/grid';
  import type { Pt } from '../lib/geo/geometry';
  import { EN, tr } from '../lib/i18n';

  // Model dan grid halus dibangun sekali (±20 ms).
  const model = buildAshModel();
  const FINE = 250;
  const fine = sampleGrid(model.h, model.bbox, FINE);
  const vFine = gridIntegral(fine);

  /** Ukuran sel untuk jumlah Riemann, m. */
  const CELLS = [250, 500, 1000, 2000, 4000, 8000, 16000];
  const coarse = new Map<number, Grid>(CELLS.map((c) => [c, c === FINE ? fine : sampleGrid(model.h, model.bbox, c)]));
  const convergence = CELLS.map((c) => ({ c, v: gridIntegral(coarse.get(c)!), n: coarse.get(c)!.v.length }));

  /** Isopach (garis tebal sama), mm. */
  const LEVELS_MM = [1, 2, 5, 10, 20, 50, 100];
  const frame = windFrame(model.vent, MERAPI.windBearingDeg);
  const isopachs = LEVELS_MM.map((mm) => {
    const rings = contourRings(fine, mm / 1000);
    // label di ujung hilir cincin terbesar
    const big = rings.reduce((a, r) => (r.length > a.length ? r : a), rings[0] ?? []);
    const tip = big.reduce<Pt | null>((best, p) => (!best || frame.toST(...p)[0] > frame.toST(...best)[0] ? p : best), null);
    return { mm, rings, tip, area: areaAbove(fine, mm / 1000) };
  });

  const profile = radialProfile(model, 90000, 500);
  const vRadial = profile.cum[profile.cum.length - 1];

  const one = isopachs[0].rings.flat();
  const lonLats = one.map((p) => model.proj.inverse(p));
  const initialBounds: [Pt, Pt] = [
    [Math.min(...lonLats.map((p) => p[0])), Math.min(...lonLats.map((p) => p[1]))],
    [Math.max(...lonLats.map((p) => p[0])), Math.max(...lonLats.map((p) => p[1]))],
  ];

  export const ASH_LABEL = tr(
    `Gunung Merapi, perbatasan Jawa Tengah–DIY · UTM ${model.proj.zone}${model.proj.south ? 'S' : 'N'}`,
    `Mount Merapi, Central Java–Yogyakarta border · UTM ${model.proj.zone}${model.proj.south ? 'S' : 'N'}`,
  );
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import FieldMap from './FieldMap.svelte';
  import StepGuide from './StepGuide.svelte';
  import ColumnChart from './ColumnChart.svelte';
  import Formula from './Formula.svelte';
  import AnimatedNumber from './AnimatedNumber.svelte';
  import { ashLoad, H0_M, K_PER_M } from '../lib/hazard/ash';
  import { circle, columnIntegrals, integralAbove, linearFit } from '../lib/hazard/grid';
  import { tween } from '../lib/anim';
  import { ashColor, rgbaCss } from '../lib/map/colormap';
  import type { Annotation } from '../lib/map/annotations';
  import { fmt, fmtSig } from '../lib/integral/units';
  import { bearing } from '../lib/integral/applications';

  type Tab = 'volume' | 'pyle' | 'radius' | 'atap';
  const TABS: { id: Tab; label: string }[] = [
    { id: 'volume', label: tr('Volume abu', 'Ash volume') },
    { id: 'pyle', label: tr('Rumus Pyle', 'Pyle formula') },
    { id: 'radius', label: tr('Radius bahaya', 'Hazard radius') },
    { id: 'atap', label: tr('Beban atap', 'Roof load') },
  ];
  let tab = $state<Tab>('volume');

  let contentEl: HTMLDivElement;
  $effect(() => {
    void tab;
    if (contentEl) contentEl.scrollTop = 0;
  });

  const texNum = (v: number, digits = 0) => fmt(v, digits).replace(/\./g, '{.}').replace(/,/g, '{,}');
  const mm = (hM: number) => (hM * 1000 < 0.01 ? tr('< 0,01', '< 0.01') : fmt(hM * 1000, hM * 1000 < 1 ? 2 : 1));
  const juta = (v: number, d = 1) => `${fmt(v / 1e6, d)} ${tr('juta', 'million')}`;
  /** Selisih relatif bertanda; selisih kecil diberi 2 desimal supaya tidak tampil "+0 %". */
  const pct = (v: number, ref: number) => {
    const p = ((v - ref) / ref) * 100;
    return `${p >= 0 ? '+' : '−'}${fmt(Math.abs(p), Math.abs(p) < 1 ? 2 : 1)} %`;
  };
  // Nama arah mata angin dalam bahasa Inggris, dari azimut.
  const WIND_EN = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  const dirName = (b: { deg: number; name: string }) => (EN ? WIND_EN[Math.round(b.deg / 45) % 8] : b.name);
  const places = ASH_PLACES.map((p) => {
    const xy = model.proj.forward(p.lonLat);
    const d = Math.hypot(xy[0] - model.vent[0], xy[1] - model.vent[1]);
    return { ...p, xy, h: model.h(xy[0], xy[1]), d, dir: dirName(bearing(model.vent, xy)) };
  });

  // ================= Volume =================
  let cellIdx = $state(4); // 4 km
  const cell = $derived(CELLS[cellIdx]);
  const g = $derived(coarse.get(cell)!);
  const vGrid = $derived(gridIntegral(g));
  let rho = $state(1000); // kg/m³
  const TRUCK_M3 = 8;

  // Animasi sapuan barat → timur: kolom demi kolom dijumlahkan.
  const cols = $derived(columnIntegrals(g));
  let sweep = $state<number | null>(null);
  const vSweep = $derived.by(() => {
    if (sweep === null) return vGrid;
    let s = 0;
    for (let i = 0; i < sweep; i++) s += cols[i];
    return s;
  });
  let stopAnim: (() => void) | null = null;
  function stopAll() {
    stopAnim?.();
    stopAnim = null;
    sweep = null;
    rPlaying = false;
  }
  function playSweep() {
    stopAll();
    sweep = 0;
    const nx = g.nx;
    stopAnim = tween(
      Math.min(8000, Math.max(4000, nx * 60)),
      (f) => (sweep = Math.floor(f * nx)),
      () => (sweep = null),
    );
  }

  // Animasi radius: lingkaran membesar dari puncak, persen abu ikut naik.
  let rPlaying = $state(false);
  function playRadius() {
    stopAll();
    rPlaying = true;
    stopAnim = tween(
      7000,
      (f) => (rKm = Math.max(1, Math.round(f * 80))),
      () => (rPlaying = false),
    );
  }
  // Pindah tab, ganti ukuran sel, atau tutup tampilan → hentikan animasi.
  $effect(() => {
    void tab;
    void cell;
    untrack(stopAll);
  });
  $effect(() => () => stopAnim?.());

  // ================= Pyle =================
  const fit = linearFit(
    isopachs.map((i) => Math.sqrt(i.area) / 1000),
    isopachs.map((i) => Math.log(i.mm)),
  );
  const kFit = -fit.b / 1000; // per m
  const h0Fit = Math.exp(fit.a) / 1000; // m
  const vPyle = (2 * h0Fit) / (kFit * kFit);

  const PW = 400,
    PH = 190,
    PP = { l: 40, r: 10, t: 14, b: 30 };
  const PX_MAX = 40; // km
  const LN_MIN = Math.log(0.5),
    LN_MAX = Math.log(400);
  const px = (km: number) => PP.l + (km / PX_MAX) * (PW - PP.l - PP.r);
  const py = (ln: number) => PH - PP.b - ((ln - LN_MIN) / (LN_MAX - LN_MIN)) * (PH - PP.t - PP.b);

  // ================= Radius =================
  let rKm = $state(20);
  const rIdx = $derived(Math.min(profile.r.length - 1, Math.max(0, Math.round((rKm * 1000) / profile.dr) - 1)));
  const fracIn = $derived(profile.cum[rIdx] / vRadial);
  const RW = 400,
    RH = 180,
    RP = { l: 36, r: 10, t: 14, b: 30 };
  const R_MAX = 80;
  const rx = (km: number) => RP.l + (km / R_MAX) * (RW - RP.l - RP.r);
  const ry = (f: number) => RH - RP.b - f * (RH - RP.t - RP.b);
  const ringDensity = profile.r.map((_, k) => 2 * Math.PI * (k + 0.5) * profile.dr * profile.hMean[k]);
  const ringMax = Math.max(...ringDensity);
  const cumPath = profile.r
    .map((r, k) => (r / 1000 <= R_MAX ? `${k ? 'L' : 'M'}${rx(r / 1000).toFixed(1)},${ry(profile.cum[k] / vRadial).toFixed(1)}` : ''))
    .join('');
  const ringPath =
    `M${rx(0)},${ry(0)}` +
    profile.r
      .map((r, k) => (r / 1000 <= R_MAX ? `L${rx(r / 1000).toFixed(1)},${ry((0.9 * ringDensity[k]) / ringMax).toFixed(1)}` : ''))
      .join('') +
    `L${rx(R_MAX)},${ry(0)}Z`;
  const peakRingKm = (ringDensity.indexOf(ringMax) + 0.5) * (profile.dr / 1000);

  // ================= Beban atap =================
  let wet = $state(false);
  const rhoRoof = $derived(wet ? 1500 : 1000);
  let loadStar = $state(100); // kg/m²
  const hStar = $derived(loadStar / rhoRoof);
  const aStar = $derived(areaAbove(fine, hStar));
  const vStar = $derived(integralAbove(fine, hStar));
  const starRings = $derived(tab === 'atap' ? contourRings(fine, hStar) : []);

  // ================= Peta =================
  const raster = $derived(
    tab === 'volume'
      ? { grid: g, color: ashColor, pixelated: cell > FINE, label: tr(`sel ${cell} m`, `cell ${cell} m`) }
      : { grid: fine, color: ashColor, label: tr('tebal abu', 'ash thickness') },
  );
  const isoLines = (bold = false): Annotation[] =>
    isopachs.flatMap((i) => [
      ...i.rings.map((pts) => ({ kind: 'line' as const, pts, color: '#ffffff', weight: bold ? 1.4 : 0.9, label: `Isopach ${i.mm} mm` })),
      ...(i.tip ? [{ kind: 'label' as const, at: i.tip, text: `${i.mm} mm` }] : []),
    ]);
  const annotations = $derived.by<Annotation[]>(() => {
    if (tab === 'pyle') return isoLines(true);
    if (tab === 'radius') {
      const c = circle(model.vent, rKm * 1000);
      return [
        ...isoLines(),
        { kind: 'line', pts: c, color: '#f2c94c', weight: 2.5, dash: '8 6', label: `Radius ${rKm} km` },
        { kind: 'label', at: [model.vent[0], model.vent[1] + rKm * 1000], text: `r = ${rKm} km`, color: '#f2c94c' },
      ];
    }
    if (tab === 'atap')
      return starRings.map((pts) => ({
        kind: 'line' as const,
        pts,
        color: '#e5534b',
        weight: 2.5,
        label: tr(
          `Beban ≥ ${loadStar} kg/m² (tebal ≥ ${fmt(hStar * 1000, 0)} mm)`,
          `Load ≥ ${loadStar} kg/m² (thickness ≥ ${fmt(hStar * 1000, 0)} mm)`,
        ),
      }));
    return [];
  });
  /** Radius: lingkaran terbesar antara r dan isopach 1 mm. Lainnya: seluruh isopach 1 mm. */
  const focus = $derived.by(() => {
    if (tab !== 'radius') return { key: 'all', bounds: initialBounds };
    // saat animasi, siapkan tampilan untuk lingkaran terbesar (80 km) sejak awal
    const r = (rPlaying ? 80 : untrack(() => rKm)) * 1000;
    const c = [model.proj.inverse([model.vent[0] - r, model.vent[1] - r]), model.proj.inverse([model.vent[0] + r, model.vent[1] + r])];
    return {
      key: rPlaying ? 'radius-play' : 'radius',
      bounds: [
        [Math.min(c[0][0], initialBounds[0][0]), Math.min(c[0][1], initialBounds[0][1])],
        [Math.max(c[1][0], initialBounds[1][0]), Math.max(c[1][1], initialBounds[1][1])],
      ] as [Pt, Pt],
    };
  });

  // ================= Angka untuk penjelasan langkah demi langkah =================
  const A1 = isopachs[0].area; // luas isopach 1 mm, m²
  const A100 = isopachs[isopachs.length - 1].area; // luas isopach 100 mm, m²
  const vIn1 = integralAbove(fine, 0.001); // abu di dalam isopach 1 mm, m³
  /** Pencocokan "tangan" dari dua isopach saja (1 mm dan 100 mm). */
  const kHand = Math.log(100 / 1) / (Math.sqrt(A1) - Math.sqrt(A100)); // per m
  const h0Hand = 0.001 * Math.exp(kHand * Math.sqrt(A1)); // m
  const vHand = (2 * h0Hand) / (kHand * kHand);
  /** Bagian volume Pyle yang ada di dalam isopach 1 mm: 1 − (1 + kb)e^(−kb), b = √A₁. */
  const kb1 = kFit * Math.sqrt(A1);
  const fracInside1mm = 1 - (1 + kb1) * Math.exp(-kb1);
  const maxCol = $derived(Math.max(...cols));
  /** Titik tengah cincin terakhir, sama dengan yang dipakai radialProfile. */
  const ringR = $derived((rIdx + 0.5) * profile.dr);
  const ringH = $derived(profile.hMean[rIdx]);
  const ringV = $derived(2 * Math.PI * ringR * ringH * profile.dr);
  const aDry = $derived(areaAbove(fine, loadStar / 1000));
  const aWet = $derived(areaAbove(fine, loadStar / 1500));

  const legend = {
    title: tr('Tebal abu', 'Ash thickness'),
    items: [0.0001, 0.001, 0.01, 0.05, 0.2].map((h) => ({
      color: rgbaCss(ashColor(h)).replace(/,[\d.]+\)$/, ',0.95)'),
      label: h < 0.001 ? tr('0,1 mm', '0.1 mm') : `${fmt(h * 1000)} mm`,
    })),
  };

  function describe(x: number, y: number) {
    const h = model.h(x, y);
    const d = Math.hypot(x - model.vent[0], y - model.vent[1]);
    const b = bearing(model.vent, [x, y]);
    return tr(
      `Jarak dari puncak: ${fmt(d / 1000, 1)} km ke ${b.name}<br>` +
        `Tebal abu: <b>${mm(h)} mm</b><br>` +
        `Beban: ${fmt(ashLoad(h, 1000), 1)} kg/m² (kering), ${fmt(ashLoad(h, 1500), 1)} kg/m² (basah)`,
      `Distance from the summit: ${fmt(d / 1000, 1)} km to the ${dirName(b)}<br>` +
        `Ash thickness: <b>${mm(h)} mm</b><br>` +
        `Load: ${fmt(ashLoad(h, 1000), 1)} kg/m² (dry), ${fmt(ashLoad(h, 1500), 1)} kg/m² (wet)`,
    );
  }
</script>

<main class="view">
  <div class="view-map">
    <FieldMap
      proj={model.proj}
      source={{ lonLat: MERAPI.vent, kind: 'volcano', label: tr('Gunung Merapi (2.930 m), sumber abu (simulasi)', 'Mount Merapi (2,930 m), ash source (simulation)') }}
      places={ASH_PLACES}
      {focus}
      {raster}
      {annotations}
      {legend}
      sweep={tab === 'volume' ? sweep : null}
      {describe}
    />
  </div>

  <aside class="view-aside">
    <div class="view-tabs" role="tablist" aria-label={tr('Pelajaran abu vulkanik', 'Volcanic ash lessons')}>
      {#each TABS as s (s.id)}
        <button role="tab" aria-selected={tab === s.id} class:on={tab === s.id} onclick={() => (tab = s.id)}>
          {s.label}
        </button>
      {/each}
    </div>
    <div class="view-content" bind:this={contentEl}>
      <section class="lesson">
        <p class="scenario-note"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>
          {#if EN}
          <span>
          Scenario: a hypothetical explosive eruption of Mount Merapi in the dry season. An easterly wind blows the ash
          west, toward Muntilan and Magelang. The falling ash forms a layer with a thickness <i>h(x, y)</i> that differs
          from place to place, just like oil on the sea. Click the map to see the ash thickness at that point.</span>
          {:else}
          <span>
          Skenario: letusan eksplosif hipotetis Gunung Merapi di musim kemarau. Angin timuran meniup abu ke arah barat,
          ke Muntilan dan Magelang. Abu yang jatuh membentuk lapisan dengan tebal <i>h(x, y)</i> yang berbeda di tiap
          tempat, mirip minyak di laut. Klik peta untuk melihat tebal abu di titik itu.</span>
          {/if}
        </p>


        <!-- ===================== VOLUME ===================== -->
        {#if tab === 'volume'}
          <h3>{tr('Berapa banyak abu yang jatuh?', 'How much ash fell?')}</h3>
          {#if EN}
          <p>
            The method is exactly the same as for the oil volume: thickness × area, summed over the whole region. The only
            difference is the units: ash is measured in <b>millimeters</b>, and the region covers thousands of km².
          </p>
          {:else}
          <p>
            Caranya sama persis dengan volume minyak: tebal × luas, dijumlahkan di seluruh wilayah. Bedanya hanya
            satuan: abu diukur dalam <b>milimeter</b>, wilayahnya ribuan km².
          </p>
          {/if}
          <Formula tex={String.raw`V=\iint_R h(x,y)\,dA\;\approx\;\sum_{i} h_i\,\Delta A`} />
          {#if EN}
          <p class="explain">
            The map now shows the ash cut into {fmt(cell / 1000, cell < 1000 ? 2 : 0)} km squares. Each square gets a
            single color: the thickness at its center point. Drag the slider to the left: the squares get smaller and
            the map gets smoother.
          </p>
          {:else}
          <p class="explain">
            Peta sekarang menampilkan abu yang dipotong menjadi kotak {fmt(cell / 1000, cell < 1000 ? 2 : 0)} km. Setiap
            kotak diberi satu warna, yaitu tebal di titik tengahnya. Geser slider ke kiri: kotaknya makin kecil dan
            peta makin halus.
          </p>
          {/if}
          <label>
            {tr('Ukuran sel Δx = Δy', 'Cell size Δx = Δy')}: <b>{cell >= 1000 ? `${fmt(cell / 1000)} km` : `${cell} m`}</b> ({fmt(g.v.length)} {tr('sel', 'cells')})
            <input type="range" min="0" max={CELLS.length - 1} step="1" bind:value={cellIdx} />
          </label>
          <div class="counter">
            <div class="big"><AnimatedNumber value={vSweep} format={(v) => juta(v, 2)} instant={sweep !== null} /> <small>{tr('m³ abu', 'm³ of ash')}</small></div>
            <div class="muted">
              {sweep === null
                ? tr(`jumlah Riemann 2D, ${fmt(g.v.length)} sel`, `2D Riemann sum, ${fmt(g.v.length)} cells`)
                : tr(`kolom ${sweep} dari ${g.nx}, barat → timur`, `column ${sweep} of ${g.nx}, west → east`)}
            </div>
          </div>
          <div class="controls">
            {#if sweep !== null}
              <button onclick={stopAll}>{tr('Berhenti', 'Stop')}</button>
            {:else}
              <button class="primary" onclick={playSweep}>{tr('▶ Animasikan integral', '▶ Animate the integral')}</button>
            {/if}
          </div>
          {#if sweep !== null && sweep > 0}
            {@const i = sweep - 1}
            <div class="live">
              {#if EN}
              <b>Column {sweep} of {g.nx}</b> (yellow line on the map)
              <div>Column contribution = Σⱼ hᵢⱼ · ΔA = <b>{fmtSig(cols[i] / 1e6, 3)} million m³</b></div>
              <div>Running total = <b>{juta(vSweep, 2)} m³</b></div>
              {:else}
              <b>Kolom {sweep} dari {g.nx}</b> (garis kuning di peta)
              <div>Sumbangan kolom = Σⱼ hᵢⱼ · ΔA = <b>{fmtSig(cols[i] / 1e6, 3)} juta m³</b></div>
              <div>Total sementara = <b>{juta(vSweep, 2)} m³</b></div>
              {/if}
            </div>
          {/if}
          <ColumnChart values={cols.map((c) => c / cell)} shown={sweep} unit="m²" label={tr('Gambar 7', 'Figure 7')} />
          {#if EN}
          <p class="caption">
            <b class="fig">Figure 7 · S(x) chart.</b> Each bar is <b>S(x)</b>: the cross-sectional area of ash in one
            north–south column (thickness × cell width, summed), in m². The area under this chart, Σ S(xᵢ)·Δx, is the
            volume. The tallest bar is in the column just west of the crater, where the ash is thickest. Farther west
            the bars get shorter: the deposit does spread wider, but its thickness drops faster.
          </p>
          {:else}
          <p class="caption">
            <b class="fig">Gambar 7 · Grafik S(x).</b> Tiap batang adalah <b>S(x)</b>: luas penampang abu di satu kolom
            utara–selatan (tebal × lebar sel, dijumlahkan), dalam m². Luas di bawah grafik ini, yaitu Σ S(xᵢ)·Δx, adalah
            volumenya. Batang tertinggi ada di kolom tepat di sebelah barat kawah, tempat abu paling tebal. Makin ke barat
            batangnya memendek: endapan memang melebar, tapi tebalnya turun lebih cepat.
          </p>
          {/if}
          <div class="calc">
            <div>ΔA = {fmt(cell)} m × {fmt(cell)} m = {fmt(cell * cell)} m²</div>
            <div>{tr('Σ hᵢ = jumlah tebal semua sel (dalam meter)', 'Σ hᵢ = sum of the thicknesses of all cells (in meters)')}</div>
            <div class="result">V ≈ Σ hᵢ · ΔA = <b>{juta(vGrid, 2)} m³</b></div>
          </div>
          <table>
            <thead><tr><th>{tr('Ukuran sel', 'Cell size')}</th><th class="num">{tr('Jumlah sel', 'Number of cells')}</th><th class="num">{tr('V (juta m³)', 'V (million m³)')}</th><th class="num">{tr('Beda dari sel 250 m', 'Difference from 250 m cells')}</th></tr></thead>
            <tbody>
              {#each convergence as r (r.c)}
                <tr class:hl={r.c === cell}>
                  <td>{r.c >= 1000 ? `${fmt(r.c / 1000)} km` : `${r.c} m`}</td>
                  <td class="num">{fmt(r.n)}</td>
                  <td class="num">{fmt(r.v / 1e6, 3)}</td>
                  <td class="num">{r.c === FINE ? '—' : pct(r.v, vFine)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
          {#if EN}
          <p class="insight">
            16 km cells are too coarse: the squares near the crater are treated as if they were as thick as the summit, so the result is off by
            {fmt(((convergence[convergence.length - 1].v - vFine) / vFine) * 100, 0)} %. From 2 km cells onward, the result is already stable at around
            {juta(vFine, 1)} m³. That is the sign that the Riemann sum is approaching its integral.
          </p>
          {:else}
          <p class="insight">
            Sel 16 km terlalu kasar: kotak di dekat kawah ikut dianggap setebal puncaknya, jadi hasilnya meleset
            {fmt(((convergence[convergence.length - 1].v - vFine) / vFine) * 100, 0)} %. Mulai sel 2 km, hasilnya sudah stabil di sekitar
            {juta(vFine, 1)} m³. Itulah tanda jumlah Riemann sudah mendekati integralnya.
          </p>
          {/if}

          <h4>{tr('Dari volume ke massa dan truk', 'From volume to mass and trucks')}</h4>
          <label>
            {tr('Massa jenis endapan ρ', 'Deposit density ρ')}: <b>{fmt(rho)} kg/m³</b> ({rho >= 1300 ? tr('basah, padat', 'wet, compact') : tr('kering, gembur', 'dry, loose')})
            <input type="range" min="600" max="1600" step="50" bind:value={rho} />
          </label>
          <div class="calc">
            <div>M = ρ · V = {fmt(rho)} × {fmt(vFine)} kg</div>
            <div class="result">M ≈ <b>{juta((rho * vFine) / 1000, 1)} {tr('ton', 'tons')}</b></div>
            <div>{tr(`Diangkut truk ${TRUCK_M3} m³: ${juta(vFine / TRUCK_M3, 1)} rit truk`, `Hauled by ${TRUCK_M3} m³ trucks: ${juta(vFine / TRUCK_M3, 1)} truckloads`)}</div>
          </div>
          {#if EN}
          <p class="explain">
            Luckily, not all of it has to be hauled away. On rice fields and gardens, a thin layer of ash actually makes the soil more fertile. What must be
            cleaned up are the roads and roofs. Say 1 km² of roads and roofs in Muntilan, with an ash thickness of
            {mm(places[0].h)} mm: V ≈ h × A = {fmt(places[0].h * 1e6)} m³ ≈ {fmt(Math.ceil((places[0].h * 1e6) / TRUCK_M3))}
            truckloads. Over a region that small the ash thickness is nearly uniform, so the integral is simply "thickness × area".
          </p>
          {:else}
          <p class="explain">
            Untungnya tidak semua harus diangkut. Di sawah dan kebun, abu tipis justru menyuburkan tanah. Yang wajib
            dibersihkan adalah jalan dan atap. Misalnya 1 km² jalan dan atap di Muntilan, dengan tebal abu
            {mm(places[0].h)} mm: V ≈ h × A = {fmt(places[0].h * 1e6)} m³ ≈ {fmt(Math.ceil((places[0].h * 1e6) / TRUCK_M3))}
            rit truk. Di wilayah sekecil itu tebal abu hampir rata, jadi integralnya cukup "tebal × luas".
          </p>
          {/if}

          <StepGuide>
            {#snippet ringkas()}
              {#if EN}
              <li><b>The problem.</b> How many m³ of ash fell? The ash thickness <i>h</i> differs from place to place, so we use <Formula display={false} tex={String.raw`V=\iint_R h\,dA`} />.</li>
              <li><b>Cut the map into cells.</b> Cells of {fmt(cell / 1000, cell < 1000 ? 2 : 0)} km × {fmt(cell / 1000, cell < 1000 ? 2 : 0)} km, {fmt(g.v.length)} cells in total. In each cell, the thickness is taken to be the thickness at its center point.</li>
              <li><b>Volume of one cell = thickness × cell area.</b> Example cell in Muntilan: {mm(places[0].h)} mm × {fmt(cell * cell)} m² = {fmt(places[0].h * cell * cell)} m³.</li>
              <li><b>Add up all the cells, column by column</b> (the ▶ Animate the integral button). The result is V ≈ {juta(vGrid, 2)} m³.</li>
              <li><b>Make the cells smaller.</b> The result stops changing at around {juta(vFine, 2)} m³. This stable number is the value of the integral.</li>
              <li><b>Convert to mass.</b> M = ρ × V = {fmt(rho)} × {juta(vFine, 1)} ≈ {juta((rho * vFine) / 1000, 1)} tons.</li>
              {:else}
              <li><b>Soalnya.</b> Berapa m³ abu yang jatuh? Tebal abu <i>h</i> berbeda di tiap tempat, jadi kita pakai <Formula display={false} tex={String.raw`V=\iint_R h\,dA`} />.</li>
              <li><b>Potong peta jadi sel.</b> Sel {fmt(cell / 1000, cell < 1000 ? 2 : 0)} km × {fmt(cell / 1000, cell < 1000 ? 2 : 0)} km, ada {fmt(g.v.length)} sel. Di tiap sel, tebalnya dianggap sama dengan tebal di titik tengahnya.</li>
              <li><b>Volume satu sel = tebal × luas sel.</b> Contoh sel di Muntilan: {mm(places[0].h)} mm × {fmt(cell * cell)} m² = {fmt(places[0].h * cell * cell)} m³.</li>
              <li><b>Jumlahkan semua sel, kolom demi kolom</b> (tombol ▶ Animasikan integral). Hasilnya V ≈ {juta(vGrid, 2)} m³.</li>
              <li><b>Perkecil sel.</b> Hasilnya berhenti berubah di sekitar {juta(vFine, 2)} m³. Angka stabil inilah nilai integralnya.</li>
              <li><b>Ubah ke massa.</b> M = ρ × V = {fmt(rho)} × {juta(vFine, 1)} ≈ {juta((rho * vFine) / 1000, 1)} ton.</li>
              {/if}
            {/snippet}
            {#snippet detail()}
              {#if EN}
              <li>
                <b>Step 1 · Write down what is given and what is asked</b>
                Given: a map of ash thickness <i>h(x, y)</i> in meters. Asked: the volume <i>V</i> in m³. Check the units first:
                thickness (m) × area (m²) = m³. So every thickness must be converted from mm to m (divided by 1,000) before calculating.
              </li>
              <li>
                <b>Step 2 · Why isn't thickness × area enough?</b>
                The region inside the 1 mm isopach has an area of {fmt(A1 / 1e6)} km². If we use a single thickness for that whole
                region, the result is way off:
                <span class="num-line">
                  using the crater thickness {fmt(H0_M * 1000)} mm: {fmt(H0_M)} × {fmt(A1)} = {juta(H0_M * A1, 0)} m³ (too big)<br />
                  using the edge thickness 1 mm: 0.001 × {fmt(A1)} = {juta(0.001 * A1, 2)} m³ (too small)
                </span>
                The correct answer ({juta(vFine, 1)} m³) lies between the two. Because the thickness changes, we have to
                add up small pieces whose thickness is nearly uniform.
              </li>
              <li>
                <b>Step 3 · Riemann sum</b>
                Divide the region into <i>N</i> cells of size ΔA = Δx·Δy. Take the thickness at the center point of each cell:
                <Formula tex={String.raw`V\approx\sum_{i=1}^{N} h(x_i,y_i)\,\Delta A,\qquad N=${texNum(g.v.length)},\ \Delta A=${texNum(cell)}\times${texNum(cell)}=${texNum(cell * cell)}\ \text{m}^2`} />
              </li>
              <li>
                <b>Step 4 · Work out one cell as an example</b>
                Muntilan, thickness {mm(places[0].h)} mm = {fmtSig(places[0].h, 3)} m:
                <span class="num-line">h · ΔA = {fmtSig(places[0].h, 3)} m × {fmt(cell * cell)} m² = {fmt(places[0].h * cell * cell)} m³</span>
                <span class="tip">The most common mistake: forgetting to convert mm to m, which makes the result 1,000 times too big.</span>
              </li>
              <li>
                <b>Step 5 · Sum by column (Fubini)</b>
                Instead of adding the {fmt(g.v.length)} cells one by one, first sum each north–south column, then
                add those {g.nx} columns from west to east. The result is the same; only the order is different:
                <Formula tex={String.raw`V\approx\sum_{i}\Big(\sum_{j} h_{ij}\,\Delta y\Big)\Delta x`} />
                The largest column contributes {fmtSig(maxCol / 1e6, 3)} million m³. Each column is one bar in <b>Figure 7</b>, and the yellow
                line on the map marks the column being summed. The total is {juta(vGrid, 2)} m³.
              </li>
              <li>
                <b>Step 6 · Limit: smaller and smaller cells</b>
                The integral is the value the Riemann sum approaches as the cells shrink without limit:
                <Formula tex={String.raw`V=\lim_{\Delta A\to 0}\sum_i h_i\,\Delta A`} />
                With {cell >= 1000 ? `${fmt(cell / 1000)} km` : `${cell} m`} cells the result {cell === FINE ? 'is the reference' : `differs by ${pct(vGrid, vFine)} from 250 m cells`}.
                Look at the table above: from 2 km cells down to 250 m the number barely changes anymore.
              </li>
              <li>
                <b>Step 7 · From volume to mass and trucks</b>
                ρ is the same everywhere, so it can be pulled out of the integral:
                <Formula tex={String.raw`M=\iint_R \rho\,h\,dA=\rho\,V=${texNum(rho)}\times${texNum(vFine / 1e6, 2)}\times10^6\ \text{kg}\approx${texNum((rho * vFine) / 1e9, 1)}\ \text{million tons}`} />
                Divided by a truck load of {TRUCK_M3} m³: {juta(vFine / TRUCK_M3, 1)} trips.
              </li>
              <li>
                <b>Step 8 · Check whether it makes sense</b>
                Average thickness inside the 1 mm isopach = (ash inside that isopach) ÷ its area = {fmt(vIn1)} ÷ {fmt(A1)} ≈ {fmt((vIn1 / A1) * 1000, 1)} mm.
                This number lies between 1 mm (edge) and {fmt(H0_M * 1000)} mm (crater). If your result falls outside
                that range, something is definitely wrong.
              </li>
              {:else}
              <li>
                <b>Langkah 1 · Tulis yang diketahui dan yang ditanya</b>
                Diketahui peta tebal abu <i>h(x, y)</i> dalam meter. Ditanya volume <i>V</i> dalam m³. Cek satuan dulu:
                tebal (m) × luas (m²) = m³. Jadi semua tebal harus diubah dari mm ke m (dibagi 1.000) sebelum dihitung.
              </li>
              <li>
                <b>Langkah 2 · Kenapa tidak cukup tebal × luas?</b>
                Wilayah di dalam isopach 1 mm luasnya {fmt(A1 / 1e6)} km². Kalau kita pakai satu tebal untuk seluruh
                wilayah itu, hasilnya meleset jauh:
                <span class="num-line">
                  pakai tebal kawah {fmt(H0_M * 1000)} mm: {fmt(H0_M)} × {fmt(A1)} = {juta(H0_M * A1, 0)} m³ (terlalu besar)<br />
                  pakai tebal tepi 1 mm: 0,001 × {fmt(A1)} = {juta(0.001 * A1, 2)} m³ (terlalu kecil)
                </span>
                Jawaban yang benar ({juta(vFine, 1)} m³) ada di antara keduanya. Karena tebal berubah, kita harus
                menjumlahkan potongan kecil yang tebalnya hampir rata.
              </li>
              <li>
                <b>Langkah 3 · Jumlah Riemann</b>
                Bagi wilayah menjadi <i>N</i> sel berukuran ΔA = Δx·Δy. Ambil tebal di titik tengah tiap sel:
                <Formula tex={String.raw`V\approx\sum_{i=1}^{N} h(x_i,y_i)\,\Delta A,\qquad N=${texNum(g.v.length)},\ \Delta A=${texNum(cell)}\times${texNum(cell)}=${texNum(cell * cell)}\ \text{m}^2`} />
              </li>
              <li>
                <b>Langkah 4 · Hitung satu sel sebagai contoh</b>
                Muntilan, tebal {mm(places[0].h)} mm = {fmtSig(places[0].h, 3)} m:
                <span class="num-line">h · ΔA = {fmtSig(places[0].h, 3)} m × {fmt(cell * cell)} m² = {fmt(places[0].h * cell * cell)} m³</span>
                <span class="tip">Kesalahan paling sering: lupa mengubah mm ke m, sehingga hasilnya 1.000 kali terlalu besar.</span>
              </li>
              <li>
                <b>Langkah 5 · Jumlahkan per kolom (Fubini)</b>
                Daripada menjumlah {fmt(g.v.length)} sel satu per satu, jumlahkan dulu tiap kolom utara–selatan, lalu
                jumlahkan {g.nx} kolom itu dari barat ke timur. Hasilnya sama, hanya urutannya berbeda:
                <Formula tex={String.raw`V\approx\sum_{i}\Big(\sum_{j} h_{ij}\,\Delta y\Big)\Delta x`} />
                Kolom terbesar menyumbang {fmtSig(maxCol / 1e6, 3)} juta m³. Tiap kolom adalah satu batang di <b>Gambar 7</b>, dan garis
                kuning di peta menandai kolom yang sedang dijumlahkan. Totalnya {juta(vGrid, 2)} m³.
              </li>
              <li>
                <b>Langkah 6 · Limit: sel makin kecil</b>
                Integral adalah nilai yang didekati jumlah Riemann ketika sel mengecil tanpa batas:
                <Formula tex={String.raw`V=\lim_{\Delta A\to 0}\sum_i h_i\,\Delta A`} />
                Pada sel {cell >= 1000 ? `${fmt(cell / 1000)} km` : `${cell} m`} hasilnya {cell === FINE ? 'menjadi acuan' : `berbeda ${pct(vGrid, vFine)} dari sel 250 m`}.
                Lihat tabel di atas: dari sel 2 km ke 250 m angkanya hampir tidak berubah lagi.
              </li>
              <li>
                <b>Langkah 7 · Dari volume ke massa dan truk</b>
                ρ sama di semua tempat, jadi boleh dikeluarkan dari integral:
                <Formula tex={String.raw`M=\iint_R \rho\,h\,dA=\rho\,V=${texNum(rho)}\times${texNum(vFine / 1e6, 2)}\times10^6\ \text{kg}\approx${texNum((rho * vFine) / 1e9, 1)}\ \text{juta ton}`} />
                Dibagi muatan truk {TRUCK_M3} m³: {juta(vFine / TRUCK_M3, 1)} rit.
              </li>
              <li>
                <b>Langkah 8 · Cek apakah masuk akal</b>
                Tebal rata-rata di dalam isopach 1 mm = (abu di dalam isopach itu) ÷ luasnya = {fmt(vIn1)} ÷ {fmt(A1)} ≈ {fmt((vIn1 / A1) * 1000, 1)} mm.
                Angka ini ada di antara 1 mm (tepi) dan {fmt(H0_M * 1000)} mm (kawah). Kalau hasil hitunganmu di luar
                rentang itu, pasti ada yang salah.
              </li>
              {/if}
            {/snippet}
          </StepGuide>
        {/if}

        <!-- ===================== PYLE ===================== -->
        {#if tab === 'pyle'}
          <h3>{tr('Rumus Pyle: volume dari garis isopach', 'Pyle formula: volume from isopach lines')}</h3>
          {#if EN}
          <p>
            In the field, volcanologists don't have a complete thickness map. They only measure the ash thickness at
            a few dozen points, then draw <b>isopachs</b>: lines connecting places with the same thickness (the white lines
            on the map). From the area inside each isopach, the volume can be calculated with a single-variable integral.
          </p>
          {:else}
          <p>
            Di lapangan, ahli gunung api tidak punya peta tebal yang lengkap. Mereka hanya mengukur tebal abu di
            puluhan titik, lalu menggambar <b>isopach</b>: garis yang menghubungkan tempat dengan tebal sama (garis putih
            di peta). Dari luas tiap isopach, volume bisa dihitung dengan integral satu variabel.
          </p>
          {/if}

          <table>
            <thead><tr><th>Isopach</th><th class="num">{tr('Luas A', 'Area A')}</th><th class="num">√A</th></tr></thead>
            <tbody>
              {#each isopachs as i (i.mm)}
                <tr><td>{i.mm} mm</td><td class="num">{fmt(i.area / 1e6, 1)} km²</td><td class="num">{fmt(Math.sqrt(i.area) / 1000, 2)} km</td></tr>
              {/each}
            </tbody>
          </table>

          <svg viewBox="0 0 {PW} {PH}" class="chart" role="img" aria-label={tr('Gambar 8', 'Figure 8')}>
            {#each [1, 10, 100] as v (v)}
              <line x1={PP.l} x2={PW - PP.r} y1={py(Math.log(v))} y2={py(Math.log(v))} class="gridline" />
              <text x={PP.l - 4} y={py(Math.log(v)) + 3} text-anchor="end">{v}</text>
            {/each}
            {#each [0, 10, 20, 30, 40] as v (v)}
              <text x={px(v)} y={PH - 14} text-anchor="middle">{v}</text>
            {/each}
            <line x1={px(0)} y1={py(fit.a)} x2={px(PX_MAX)} y2={py(fit.a + fit.b * PX_MAX)} stroke="#f2994a" stroke-width="2" />
            {#each isopachs as i (i.mm)}
              <circle cx={px(Math.sqrt(i.area) / 1000)} cy={py(Math.log(i.mm))} r="4" fill="#fff" />
            {/each}
            <circle cx={px(0)} cy={py(fit.a)} r="4" fill="#f2994a" />
            <text x={px(0) + 8} y={py(fit.a) + 4} style="fill:#f2994a">h₀ ≈ {fmt(Math.exp(fit.a))} mm</text>
            <line x1={PP.l} x2={PW - PP.r} y1={PH - PP.b} y2={PH - PP.b} class="axis" />
            <line x1={PP.l} x2={PP.l} y1={PP.t} y2={PH - PP.b} class="axis" />
            <text x={(PW + PP.l) / 2} y={PH - 2} text-anchor="middle">√A (km)</text>
            <text x={4} y={10}>mm</text>
          </svg>
          {#if EN}
          <p class="caption">
            <b class="fig">Figure 8 · Isopach thickness versus √area.</b> The vertical axis is on a log scale. White dots =
            isopachs from the map, orange line = line of best fit (R² = {fmt(Math.floor(fit.r2 * 1000) / 1000, 3)}). Because the points lie on a line, the thickness
            thins out exponentially: <Formula display={false} tex={String.raw`h=h_0\,e^{-k\sqrt{A}}`} />.
          </p>
          {:else}
          <p class="caption">
            <b class="fig">Gambar 8 · Tebal isopach terhadap √luasnya.</b> Sumbu tegak berskala log. Titik putih =
            isopach dari peta, garis oranye = garis lurus terbaik (R² = {fmt(Math.floor(fit.r2 * 1000) / 1000, 3)}). Karena titiknya segaris, tebal
            menipis secara eksponensial: <Formula display={false} tex={String.raw`h=h_0\,e^{-k\sqrt{A}}`} />.
          </p>
          {/if}
          <div class="calc">
            <div>{tr(`Kemiringan garis = −k → k = ${fmtSig(kFit * 1000, 3)} per km`, `Slope of the line = −k → k = ${fmtSig(kFit * 1000, 3)} per km`)}</div>
            <div>{tr(`Titik potong di √A = 0 → h₀ = ${fmt(h0Fit * 1000)} mm (tebal "di kawah")`, `Intercept at √A = 0 → h₀ = ${fmt(h0Fit * 1000)} mm (thickness "at the crater")`)}</div>
          </div>

          <h4>{tr('Kenapa integral ganda menjadi integral tunggal?', 'Why does the double integral become a single integral?')}</h4>
          {#if EN}
          <p class="explain">
            Picture the ash deposit as a layered cake. Group the region by isopach: every place
            between the isopach with area <i>A</i> and the one with area <i>A + dA</i> has nearly the same thickness, <i>h(A)</i>. So the
            volume of that "ring" = <i>h(A)·dA</i>. Add up all the rings from the crater (A = 0) out to very far away:
          </p>
          {:else}
          <p class="explain">
            Bayangkan endapan abu sebagai tumpukan kue lapis. Kelompokkan wilayah menurut isopach: semua tempat di
            antara isopach seluas <i>A</i> dan <i>A + dA</i> punya tebal hampir sama, yaitu <i>h(A)</i>. Jadi
            volume "cincin" itu = <i>h(A)·dA</i>. Jumlahkan semua cincin dari kawah (A = 0) sampai jauh sekali:
          </p>
          {/if}
          <Formula tex={String.raw`V=\iint_R h\,dA=\int_0^{\infty} h_0\,e^{-k\sqrt{A}}\,dA`} />

          <h4>{tr('Langkah 1 · Substitusi u = √A', 'Step 1 · Substitute u = √A')}</h4>
          {#if EN}
          <p class="explain">
            The square root in the exponent of <i>e</i> makes things hard. Change the variable: <Formula display={false} tex={String.raw`u=\sqrt A`} />,
            so <Formula display={false} tex={String.raw`A=u^2`} /> and <Formula display={false} tex={String.raw`dA=2u\,du`} />.
            The limits stay 0 to ∞.
          </p>
          {:else}
          <p class="explain">
            Akar di pangkat <i>e</i> menyulitkan. Ganti variabelnya: <Formula display={false} tex={String.raw`u=\sqrt A`} />,
            jadi <Formula display={false} tex={String.raw`A=u^2`} /> dan <Formula display={false} tex={String.raw`dA=2u\,du`} />.
            Batasnya tetap 0 sampai ∞.
          </p>
          {/if}
          <Formula tex={String.raw`V=\int_0^{\infty} h_0\,e^{-ku}\cdot 2u\,du=2h_0\int_0^{\infty} u\,e^{-ku}\,du`} />

          <h4>{tr('Langkah 2 · Integral parsial', 'Step 2 · Integration by parts')}</h4>
          {#if EN}
          <p class="explain">
            Use <Formula display={false} tex={String.raw`\int f\,dg=fg-\int g\,df`} /> with
            <Formula display={false} tex={String.raw`f=u`} /> and <Formula display={false} tex={String.raw`dg=e^{-ku}du`} />
            (so <Formula display={false} tex={String.raw`g=-\tfrac1k e^{-ku}`} />):
          </p>
          {:else}
          <p class="explain">
            Pakai <Formula display={false} tex={String.raw`\int f\,dg=fg-\int g\,df`} /> dengan
            <Formula display={false} tex={String.raw`f=u`} /> dan <Formula display={false} tex={String.raw`dg=e^{-ku}du`} />
            (jadi <Formula display={false} tex={String.raw`g=-\tfrac1k e^{-ku}`} />):
          </p>
          {/if}
          <Formula
            tex={String.raw`\int_0^{\infty} u\,e^{-ku}du=\Big[-\tfrac{u}{k}e^{-ku}\Big]_0^{\infty}+\frac1k\int_0^{\infty}e^{-ku}du=0+\frac1k\cdot\frac1k=\frac{1}{k^2}`}
          />
          {#if EN}
          <p class="explain">
            The first term is zero at both ends: at u = 0 because it is multiplied by 0, and as u → ∞ because <i>e</i><sup>−ku</sup> falls much
            faster than <i>u</i> grows.
          </p>
          {:else}
          <p class="explain">
            Suku pertama nol di kedua ujung: di u = 0 karena dikali 0, di u → ∞ karena <i>e</i><sup>−ku</sup> turun jauh
            lebih cepat daripada <i>u</i> naik.
          </p>
          {/if}

          <h4>{tr('Langkah 3 · Hasil', 'Step 3 · Result')}</h4>
          <Formula
            tex={EN
              ? String.raw`V=\frac{2h_0}{k^2}=\frac{2\times ${texNum(h0Fit, 3)}\ \text{m}}{(${texNum(kFit * 1e4, 3)}\times10^{-4}\ \text{m}^{-1})^2}\approx ${texNum(vPyle / 1e6, 1)}\ \text{million m}^3`
              : String.raw`V=\frac{2h_0}{k^2}=\frac{2\times ${texNum(h0Fit, 3)}\ \text{m}}{(${texNum(kFit * 1e4, 3)}\times10^{-4}\ \text{m}^{-1})^2}\approx ${texNum(vPyle / 1e6, 1)}\ \text{juta m}^3`}
          />
          <table>
            <tbody>
              <tr><td>{tr('Rumus Pyle dari 7 isopach', 'Pyle formula from 7 isopachs')}</td><td class="num">{juta(vPyle, 2)} m³</td></tr>
              <tr><td>{tr('Jumlah Riemann sel 250 m (tab Volume)', 'Riemann sum with 250 m cells (Volume tab)')}</td><td class="num">{juta(vFine, 2)} m³</td></tr>
              <tr><td>{tr('Selisih', 'Difference')}</td><td class="num">{pct(vPyle, vFine)}</td></tr>
            </tbody>
          </table>
          {#if EN}
          <p class="insight">
            With just 7 area values, this closed-form formula gives almost the same volume as adding up
            {fmt(fine.v.length)} cells. The improper integral (out to ∞) also includes the very thin ash beyond the map,
            which the grid doesn't record. Volcanologists have really used this formula since Pyle (1989) to estimate
            the size of eruptions.
          </p>
          <p class="muted small">
            This simulation model was in fact built with h₀ = {fmt(H0_M * 1000)} mm and k = {fmtSig(K_PER_M * 1000, 3)} per km,
            plus random texture. The line fit above doesn't know those numbers, yet it recovers them
            fairly closely.
          </p>
          {:else}
          <p class="insight">
            Hanya dengan 7 angka luas, rumus tertutup ini memberi volume yang hampir sama dengan menjumlah
            {fmt(fine.v.length)} sel. Integral tak wajar (sampai ∞) juga memasukkan abu sangat tipis di luar peta,
            yang tidak tercatat oleh grid. Rumus ini dipakai sungguhan oleh vulkanolog sejak Pyle (1989) untuk menaksir
            besar letusan.
          </p>
          <p class="muted small">
            Model simulasi ini memang dibuat dengan h₀ = {fmt(H0_M * 1000)} mm dan k = {fmtSig(K_PER_M * 1000, 3)} per km,
            ditambah tekstur acak. Hasil pencocokan garis di atas tidak tahu angka itu, tapi menemukannya kembali
            dengan cukup dekat.
          </p>
          {/if}

          <StepGuide>
            {#snippet ringkas()}
              {#if EN}
              <li><b>Measure the area of each isopach.</b> There are {isopachs.length} lines, from 1 mm to 100 mm (table above).</li>
              <li><b>Plot ln(thickness) against √area.</b> The points lie on a line (Figure 8), so the thickness drops exponentially: h = h₀e<sup>−k√A</sup>.</li>
              <li><b>Read h₀ and k from the line.</b> h₀ ≈ {fmt(h0Fit * 1000)} mm, k ≈ {fmtSig(kFit * 1000, 3)} per km.</li>
              <li><b>Set up the integral.</b> Volume = sum of the "rings" between isopachs: <Formula display={false} tex={String.raw`V=\int_0^\infty h(A)\,dA`} />.</li>
              <li><b>Solve it.</b> Substituting u = √A and then integrating by parts gives <Formula display={false} tex={String.raw`V=2h_0/k^2`} />.</li>
              <li><b>Plug in the numbers.</b> V ≈ {juta(vPyle, 2)} m³, a difference of {pct(vPyle, vFine)} from adding up {fmt(fine.v.length)} cells.</li>
              {:else}
              <li><b>Ukur luas tiap isopach.</b> Ada {isopachs.length} garis, dari 1 mm sampai 100 mm (tabel di atas).</li>
              <li><b>Gambar ln(tebal) terhadap √luas.</b> Titiknya segaris (Gambar 8), jadi tebal turun eksponensial: h = h₀e<sup>−k√A</sup>.</li>
              <li><b>Baca h₀ dan k dari garis.</b> h₀ ≈ {fmt(h0Fit * 1000)} mm, k ≈ {fmtSig(kFit * 1000, 3)} per km.</li>
              <li><b>Susun integralnya.</b> Volume = jumlah "cincin" antar-isopach: <Formula display={false} tex={String.raw`V=\int_0^\infty h(A)\,dA`} />.</li>
              <li><b>Selesaikan.</b> Substitusi u = √A lalu integral parsial memberi <Formula display={false} tex={String.raw`V=2h_0/k^2`} />.</li>
              <li><b>Masukkan angka.</b> V ≈ {juta(vPyle, 2)} m³, beda {pct(vPyle, vFine)} dari menjumlah {fmt(fine.v.length)} sel.</li>
              {/if}
            {/snippet}
            {#snippet detail()}
              {#if EN}
              <li>
                <b>Step 1 · Why does ln make a straight line?</b>
                Take the natural logarithm of both sides of <Formula display={false} tex={String.raw`h=h_0e^{-k\sqrt A}`} />:
                <Formula tex={String.raw`\ln h=\ln h_0-k\sqrt A\quad\Longleftrightarrow\quad y=a+b\,x,\ \ y=\ln h,\ x=\sqrt A`} />
                So if the points (√A, ln h) lie on a line, the model fits. Slope of the line = −k, intercept = ln h₀.
              </li>
              <li>
                <b>Step 2 · Compute k by hand from two isopachs</b>
                Use the 1 mm isopach (√A = {fmt(Math.sqrt(A1) / 1000, 2)} km) and the 100 mm isopach (√A = {fmt(Math.sqrt(A100) / 1000, 2)} km):
                <Formula tex={String.raw`k=\frac{\ln 100-\ln 1}{\sqrt{A_1}-\sqrt{A_{100}}}=\frac{${texNum(Math.log(100), 3)}}{${texNum((Math.sqrt(A1) - Math.sqrt(A100)) / 1000, 2)}\ \text{km}}=${texNum(kHand * 1000, 3)}\ \text{per km}`} />
              </li>
              <li>
                <b>Step 3 · Compute h₀</b>
                Go back from the 1 mm isopach to √A = 0:
                <span class="num-line">h₀ = 1 mm × e<sup>k·√A₁</sup> = e<sup>{fmt(kHand * Math.sqrt(A1), 2)}</sup> mm ≈ {fmt(h0Hand * 1000)} mm</span>
                The regression line through all seven points gives h₀ = {fmt(h0Fit * 1000)} mm and k = {fmtSig(kFit * 1000, 3)} per km. The two-point
                result is quite close.
              </li>
              <li>
                <b>Step 4 · Set up the integral</b>
                Places with an isopach area between <i>A</i> and <i>A + dA</i> have nearly the same thickness, h(A). Their volume is
                h(A)·dA. Add up from the crater (A = 0) outward:
                <Formula tex={String.raw`V=\int_0^{\infty} h_0\,e^{-k\sqrt A}\,dA`} />
              </li>
              <li>
                <b>Step 5 · Substitute u = √A</b>
                If u = √A then A = u² and dA = 2u du. The limits stay 0 to ∞:
                <Formula tex={String.raw`V=2h_0\int_0^\infty u\,e^{-ku}\,du`} />
              </li>
              <li>
                <b>Step 6 · Integration by parts and the limit</b>
                The antiderivative of <Formula display={false} tex={String.raw`u\,e^{-ku}`} /> is
                <Formula display={false} tex={String.raw`-\tfrac{1}{k^2}(1+ku)e^{-ku}`} /> (differentiate it to check).
                The integral out to ∞ is computed as a limit:
                <Formula tex={String.raw`\int_0^\infty u\,e^{-ku}du=\lim_{b\to\infty}\Big[-\tfrac{1}{k^2}(1+ku)e^{-ku}\Big]_0^b=0-\Big(-\tfrac1{k^2}\Big)=\frac1{k^2}`} />
                So <Formula display={false} tex={String.raw`V=2h_0/k^2`} />.
              </li>
              <li>
                <b>Step 7 · Plug in the numbers and check the units</b>
                <span class="num-line">
                  two points: V = 2 × {fmtSig(h0Hand, 3)} m ÷ ({fmtSig(kHand, 3)} /m)² ≈ {juta(vHand, 1)} m³<br />
                  seven points: V = 2 × {fmtSig(h0Fit, 3)} m ÷ ({fmtSig(kFit, 3)} /m)² ≈ {juta(vPyle, 2)} m³
                </span>
                Units: m ÷ (1/m)² = m × m² = m³. It checks out.
              </li>
              <li>
                <b>Step 8 · How much lies beyond the map?</b>
                If the upper limit is b = √A₁ (the 1 mm isopach) instead of ∞, the result is
                <Formula display={false} tex={String.raw`\tfrac{2h_0}{k^2}\big[1-(1+kb)e^{-kb}\big]`} />. With kb = {fmt(kb1, 2)},
                the 1 mm isopach contains {fmt(fracInside1mm * 100, 1)} % of the volume. The remaining {fmt((1 - fracInside1mm) * 100, 1)} % is
                very thin ash beyond it, which only gets counted thanks to the ∞ limit.
              </li>
              {:else}
              <li>
                <b>Langkah 1 · Kenapa ln membuat garis lurus?</b>
                Ambil logaritma natural kedua ruas <Formula display={false} tex={String.raw`h=h_0e^{-k\sqrt A}`} />:
                <Formula tex={String.raw`\ln h=\ln h_0-k\sqrt A\quad\Longleftrightarrow\quad y=a+b\,x,\ \ y=\ln h,\ x=\sqrt A`} />
                Jadi kalau titik (√A, ln h) segaris, modelnya cocok. Kemiringan garis = −k, titik potong = ln h₀.
              </li>
              <li>
                <b>Langkah 2 · Hitung k dengan tangan dari dua isopach</b>
                Pakai isopach 1 mm (√A = {fmt(Math.sqrt(A1) / 1000, 2)} km) dan 100 mm (√A = {fmt(Math.sqrt(A100) / 1000, 2)} km):
                <Formula tex={String.raw`k=\frac{\ln 100-\ln 1}{\sqrt{A_1}-\sqrt{A_{100}}}=\frac{${texNum(Math.log(100), 3)}}{${texNum((Math.sqrt(A1) - Math.sqrt(A100)) / 1000, 2)}\ \text{km}}=${texNum(kHand * 1000, 3)}\ \text{per km}`} />
              </li>
              <li>
                <b>Langkah 3 · Hitung h₀</b>
                Mundur dari isopach 1 mm ke √A = 0:
                <span class="num-line">h₀ = 1 mm × e<sup>k·√A₁</sup> = e<sup>{fmt(kHand * Math.sqrt(A1), 2)}</sup> mm ≈ {fmt(h0Hand * 1000)} mm</span>
                Garis regresi dari ketujuh titik memberi h₀ = {fmt(h0Fit * 1000)} mm dan k = {fmtSig(kFit * 1000, 3)} per km. Hasil
                dua titik cukup dekat.
              </li>
              <li>
                <b>Langkah 4 · Susun integralnya</b>
                Tempat dengan luas isopach antara <i>A</i> dan <i>A + dA</i> punya tebal hampir sama, h(A). Volumenya
                h(A)·dA. Jumlahkan dari kawah (A = 0) ke luar:
                <Formula tex={String.raw`V=\int_0^{\infty} h_0\,e^{-k\sqrt A}\,dA`} />
              </li>
              <li>
                <b>Langkah 5 · Substitusi u = √A</b>
                Kalau u = √A maka A = u² dan dA = 2u du. Batas tetap 0 sampai ∞:
                <Formula tex={String.raw`V=2h_0\int_0^\infty u\,e^{-ku}\,du`} />
              </li>
              <li>
                <b>Langkah 6 · Integral parsial dan limit</b>
                Antiturunan <Formula display={false} tex={String.raw`u\,e^{-ku}`} /> adalah
                <Formula display={false} tex={String.raw`-\tfrac{1}{k^2}(1+ku)e^{-ku}`} /> (turunkan untuk mengecek).
                Integral sampai ∞ dihitung sebagai limit:
                <Formula tex={String.raw`\int_0^\infty u\,e^{-ku}du=\lim_{b\to\infty}\Big[-\tfrac{1}{k^2}(1+ku)e^{-ku}\Big]_0^b=0-\Big(-\tfrac1{k^2}\Big)=\frac1{k^2}`} />
                Jadi <Formula display={false} tex={String.raw`V=2h_0/k^2`} />.
              </li>
              <li>
                <b>Langkah 7 · Masukkan angka dan cek satuan</b>
                <span class="num-line">
                  dua titik: V = 2 × {fmtSig(h0Hand, 3)} m ÷ ({fmtSig(kHand, 3)} /m)² ≈ {juta(vHand, 1)} m³<br />
                  tujuh titik: V = 2 × {fmtSig(h0Fit, 3)} m ÷ ({fmtSig(kFit, 3)} /m)² ≈ {juta(vPyle, 2)} m³
                </span>
                Satuan: m ÷ (1/m)² = m × m² = m³. Cocok.
              </li>
              <li>
                <b>Langkah 8 · Berapa yang ada di luar peta?</b>
                Kalau batas atasnya b = √A₁ (isopach 1 mm), bukan ∞, hasilnya
                <Formula display={false} tex={String.raw`\tfrac{2h_0}{k^2}\big[1-(1+kb)e^{-kb}\big]`} />. Dengan kb = {fmt(kb1, 2)},
                isopach 1 mm memuat {fmt(fracInside1mm * 100, 1)} % volume. Sisanya {fmt((1 - fracInside1mm) * 100, 1)} % adalah
                abu sangat tipis di luarnya, yang hanya ikut terhitung berkat batas ∞.
              </li>
              {/if}
            {/snippet}
          </StepGuide>
        {/if}

        <!-- ===================== RADIUS ===================== -->
        {#if tab === 'radius'}
          <h3>{tr('Berapa persen abu jatuh dalam radius r?', 'What percentage of the ash falls within radius r?')}</h3>
          {#if EN}
          <p>
            A volcano's hazard zone is drawn as a <b>circle</b> around the summit. During the 2010 Merapi eruption, the hazard
            zone was extended out to 20 km. For a circular region, it is easier to calculate with
            <b>polar coordinates</b> (distance <i>r</i> and angle θ) than with x and y.
          </p>
          {:else}
          <p>
            Zona bahaya gunung api digambar sebagai <b>lingkaran</b> di sekitar puncak. Pada letusan Merapi 2010, zona
            bahaya diperluas sampai 20 km. Untuk wilayah berbentuk lingkaran, lebih mudah menghitung dengan
            <b>koordinat polar</b> (jarak <i>r</i> dan sudut θ) daripada x dan y.
          </p>
          {/if}
          <Formula
            tex={String.raw`V(r)=\int_0^{2\pi}\!\!\int_0^{r} h(\rho,\theta)\;\rho\,d\rho\,d\theta=\int_0^{r} 2\pi\rho\;\bar h(\rho)\,d\rho`}
          />
          {#if EN}
          <p class="explain">
            Where does that extra <b>ρ</b> come from? Cut the circle into thin rings of width <i>dρ</i>, then imagine
            cutting one ring open and straightening it out. You get a strip as long as the circumference <i>2πρ</i> and <i>dρ</i> wide,
            so its area is <Formula display={false} tex={String.raw`dA=2\pi\rho\,d\rho`} />. Far-out rings are much
            longer than nearby rings, even though their ash is thinner. <Formula display={false} tex={String.raw`\bar h(\rho)`} />
            is the average thickness along that ring.
          </p>
          {:else}
          <p class="explain">
            Dari mana <b>ρ</b> tambahan itu? Potong lingkaran menjadi cincin tipis selebar <i>dρ</i>, lalu bayangkan
            cincin itu digunting dan diluruskan. Hasilnya pita sepanjang keliling <i>2πρ</i> dan selebar <i>dρ</i>,
            jadi luasnya <Formula display={false} tex={String.raw`dA=2\pi\rho\,d\rho`} />. Cincin yang jauh lebih
            panjang daripada cincin yang dekat, walau abunya lebih tipis. <Formula display={false} tex={String.raw`\bar h(\rho)`} />
            adalah tebal rata-rata di sepanjang cincin itu.
          </p>
          {/if}
          <label>
            Radius r: <b>{rKm} km</b>
            <input type="range" min="1" max="80" step="1" bind:value={rKm} oninput={() => rPlaying && stopAll()} />
          </label>
          <div class="controls">
            {#if rPlaying}
              <button onclick={stopAll}>{tr('Berhenti', 'Stop')}</button>
            {:else}
              <button class="primary" onclick={playRadius}>{tr('▶ Animasikan radius 1 → 80 km', '▶ Animate the radius 1 → 80 km')}</button>
            {/if}
          </div>
          <div class="calc">
            {#if EN}
            <div>V({rKm} km) = {juta(profile.cum[rIdx], 2)} m³ out of a total of {juta(vRadial, 2)} m³</div>
            <div class="result">Within a radius of {rKm} km: <b>{fmt(fracIn * 100, 1)} %</b> of the ash</div>
            {:else}
            <div>V({rKm} km) = {juta(profile.cum[rIdx], 2)} m³ dari total {juta(vRadial, 2)} m³</div>
            <div class="result">Dalam radius {rKm} km: <b>{fmt(fracIn * 100, 1)} %</b> abu</div>
            {/if}
          </div>

          <svg viewBox="0 0 {RW} {RH}" class="chart" role="img" aria-label={tr('Gambar 9', 'Figure 9')}>
            {#each [0, 0.25, 0.5, 0.75, 1] as f (f)}
              <line x1={RP.l} x2={RW - RP.r} y1={ry(f)} y2={ry(f)} class="gridline" />
              <text x={RP.l - 4} y={ry(f) + 3} text-anchor="end">{f * 100}%</text>
            {/each}
            {#each [0, 20, 40, 60, 80] as v (v)}
              <text x={rx(v)} y={RH - 14} text-anchor="middle">{v}</text>
            {/each}
            <path d={ringPath} fill="#4a90b8" fill-opacity="0.35" stroke="#4a90b8" stroke-width="1" />
            <path d={cumPath} fill="none" stroke="#f2994a" stroke-width="2.2" />
            <line x1={rx(rKm)} x2={rx(rKm)} y1={RP.t} y2={RH - RP.b} stroke="#f2c94c" stroke-dasharray="4 4" />
            <circle cx={rx(rKm)} cy={ry(fracIn)} r="4" fill="#f2c94c" />
            <line x1={RP.l} x2={RW - RP.r} y1={RH - RP.b} y2={RH - RP.b} class="axis" />
            <text x={(RW + RP.l) / 2} y={RH - 2} text-anchor="middle">{tr('jarak dari puncak r (km)', 'distance from the summit r (km)')}</text>
          </svg>
          {#if EN}
          <p class="caption">
            <b class="fig">Figure 9 · Cumulative ash versus radius.</b> Orange curve = V(r) as a percentage of the total. Blue area
            = the integrand 2πr·h̄(r), i.e. the amount of ash per km of distance. It peaks at r ≈ {fmt(peakRingKm, 1)} km, not at
            the crater: near the crater the ash is thick but the rings are short.
          </p>
          {:else}
          <p class="caption">
            <b class="fig">Gambar 9 · Abu kumulatif terhadap radius.</b> Kurva oranye = V(r) dalam persen total. Area biru
            = isi integral 2πr·h̄(r), yaitu banyak abu per km jarak. Puncaknya di r ≈ {fmt(peakRingKm, 1)} km, bukan di
            kawah: dekat kawah abu tebal tapi cincinnya pendek.
          </p>
          {/if}
          <table>
            <thead><tr><th>{tr('Tempat', 'Place')}</th><th class="num">{tr('Jarak', 'Distance')}</th><th class="num">{tr('Tebal abu', 'Ash thickness')}</th></tr></thead>
            <tbody>
              {#each places as p (p.name)}
                <tr class:hl={p.d <= rKm * 1000}>
                  <td>{p.name}</td>
                  <td class="num">{fmt(p.d / 1000, 1)} km {tr('ke', 'to the')} {p.dir}</td>
                  <td class="num">{mm(p.h)} mm</td>
                </tr>
              {/each}
            </tbody>
          </table>
          {#if EN}
          <p class="insight">
            The hazard circle treats every direction the same, but the ash doesn't: the wind carries it west. Pakem ({fmt(places[5].d / 1000, 0)}
            km) only gets {mm(places[5].h)} mm, while Borobudur, which is farther away ({fmt(places[1].d / 1000, 0)} km), gets
            {mm(places[1].h)} mm. That is why radius circles are used for pyroclastic flows and flying rocks, while
            ash warnings follow the wind direction.
          </p>
          {:else}
          <p class="insight">
            Lingkaran bahaya itu adil ke semua arah, tapi abu tidak: angin membawanya ke barat. Pakem ({fmt(places[5].d / 1000, 0)}
            km) hanya kena {mm(places[5].h)} mm, sedangkan Borobudur yang lebih jauh ({fmt(places[1].d / 1000, 0)} km) kena
            {mm(places[1].h)} mm. Karena itu lingkaran radius dipakai untuk awan panas dan lontaran batu, sedangkan
            peringatan abu mengikuti arah angin.
          </p>
          {/if}

          <StepGuide>
            {#snippet ringkas()}
              {#if EN}
              <li><b>The region is a circle,</b> so use the distance from the summit (ρ) and the angle (θ), not x and y.</li>
              <li><b>Cut the circle into thin rings</b> of width dρ = {fmt(profile.dr)} m. Area of one ring ≈ circumference × width = 2πρ·dρ.</li>
              <li><b>The thickness of each ring</b> = the average thickness along its circumference, h̄(ρ).</li>
              <li><b>Ring volume</b> = 2πρ·h̄·dρ. The ring at {fmt(ringR / 1000, 1)} km: {fmt(ringV)} m³.</li>
              <li><b>Add up the rings from 0 to r</b> = {rKm} km: V(r) = {juta(profile.cum[rIdx], 2)} m³.</li>
              <li><b>Divide by the total:</b> {fmt(fracIn * 100, 1)} % of the ash lies within a radius of {rKm} km.</li>
              {:else}
              <li><b>Wilayahnya lingkaran,</b> jadi pakai jarak dari puncak (ρ) dan sudut (θ), bukan x dan y.</li>
              <li><b>Potong lingkaran jadi cincin tipis</b> selebar dρ = {fmt(profile.dr)} m. Luas satu cincin ≈ keliling × lebar = 2πρ·dρ.</li>
              <li><b>Tebal tiap cincin</b> = rata-rata tebal di sepanjang kelilingnya, h̄(ρ).</li>
              <li><b>Volume cincin</b> = 2πρ·h̄·dρ. Cincin di {fmt(ringR / 1000, 1)} km: {fmt(ringV)} m³.</li>
              <li><b>Jumlahkan cincin dari 0 sampai r</b> = {rKm} km: V(r) = {juta(profile.cum[rIdx], 2)} m³.</li>
              <li><b>Bagi dengan total:</b> {fmt(fracIn * 100, 1)} % abu ada di dalam radius {rKm} km.</li>
              {/if}
            {/snippet}
            {#snippet detail()}
              {#if EN}
              <li>
                <b>Step 1 · Switch to polar coordinates</b>
                A point is written as a distance ρ and an angle θ from the summit: x = x₀ + ρ cos θ, y = y₀ + ρ sin θ. A small polar
                box has sides dρ (outward) and ρ·dθ (along the arc), so its area is:
                <Formula tex={String.raw`dA=\rho\,d\rho\,d\theta`} />
                This factor ρ is the one people often forget to write.
              </li>
              <li>
                <b>Step 2 · Inner integral: around one ring</b>
                First sum in the angular direction. The result is the circumference times the ring's average thickness:
                <Formula tex={String.raw`\int_0^{2\pi} h(\rho,\theta)\,d\theta=2\pi\,\bar h(\rho)`} />
              </li>
              <li>
                <b>Step 3 · One ring as an example</b>
                The ring at ρ = {fmt(ringR / 1000, 2)} km, width Δρ = {fmt(profile.dr)} m, average thickness {mm(ringH)} mm:
                <span class="num-line">
                  area = 2π × {fmt(ringR)} × {fmt(profile.dr)} = {fmt(2 * Math.PI * ringR * profile.dr)} m²<br />
                  volume = area × h̄ = {fmt(2 * Math.PI * ringR * profile.dr)} × {fmtSig(ringH, 3)} = {fmt(ringV)} m³
                </span>
              </li>
              <li>
                <b>Step 4 · Add up the rings (a 1D Riemann sum)</b>
                <Formula tex={String.raw`V(r)\approx\sum_{k=1}^{${rIdx + 1}} 2\pi\rho_k\,\bar h(\rho_k)\,\Delta\rho=${texNum(profile.cum[rIdx] / 1e6, 2)}\ \text{million m}^3`} />
                The double integral becomes a single integral, because the angle has already been "used up" in step 2.
              </li>
              <li>
                <b>Step 5 · Percentage</b>
                <span class="num-line">{juta(profile.cum[rIdx], 2)} ÷ {juta(vRadial, 2)} = {fmt(fracIn * 100, 1)} %</span>
              </li>
              <li>
                <b>Step 6 · Check with an easy case</b>
                If the thickness is the same everywhere (h̄ = c), the formula must give circle area × thickness:
                <Formula tex={String.raw`\int_0^r 2\pi\rho\,c\,d\rho=2\pi c\cdot\frac{r^2}{2}=\pi r^2\,c\ \checkmark`} />
              </li>
              <li>
                <b>Step 7 · Why isn't the peak of Figure 9 at the crater?</b>
                The integrand 2πρ·h̄(ρ) is the product of two opposing things: 2πρ grows, h̄ shrinks. For the simple
                example f(ρ) = ρe<sup>−aρ</sup>, the derivative f′ = (1 − aρ)e<sup>−aρ</sup> = 0 at ρ = 1/a, not at ρ = 0.
                In this model the peak is at around {fmt(peakRingKm, 1)} km.
              </li>
              {:else}
              <li>
                <b>Langkah 1 · Ganti ke koordinat polar</b>
                Titik ditulis sebagai jarak ρ dan sudut θ dari puncak: x = x₀ + ρ cos θ, y = y₀ + ρ sin θ. Kotak kecil
                polar punya sisi dρ (ke luar) dan ρ·dθ (sepanjang busur), jadi luasnya:
                <Formula tex={String.raw`dA=\rho\,d\rho\,d\theta`} />
                Faktor ρ inilah yang sering lupa ditulis.
              </li>
              <li>
                <b>Langkah 2 · Integral dalam: keliling satu cincin</b>
                Jumlahkan dulu ke arah sudut. Hasilnya keliling dikali tebal rata-rata cincin:
                <Formula tex={String.raw`\int_0^{2\pi} h(\rho,\theta)\,d\theta=2\pi\,\bar h(\rho)`} />
              </li>
              <li>
                <b>Langkah 3 · Satu cincin sebagai contoh</b>
                Cincin di ρ = {fmt(ringR / 1000, 2)} km, lebar Δρ = {fmt(profile.dr)} m, tebal rata-rata {mm(ringH)} mm:
                <span class="num-line">
                  luas = 2π × {fmt(ringR)} × {fmt(profile.dr)} = {fmt(2 * Math.PI * ringR * profile.dr)} m²<br />
                  volume = luas × h̄ = {fmt(2 * Math.PI * ringR * profile.dr)} × {fmtSig(ringH, 3)} = {fmt(ringV)} m³
                </span>
              </li>
              <li>
                <b>Langkah 4 · Jumlahkan cincin (jumlah Riemann 1 dimensi)</b>
                <Formula tex={String.raw`V(r)\approx\sum_{k=1}^{${rIdx + 1}} 2\pi\rho_k\,\bar h(\rho_k)\,\Delta\rho=${texNum(profile.cum[rIdx] / 1e6, 2)}\ \text{juta m}^3`} />
                Integral ganda berubah menjadi integral tunggal, karena sudut sudah "dihabiskan" di langkah 2.
              </li>
              <li>
                <b>Langkah 5 · Persen</b>
                <span class="num-line">{juta(profile.cum[rIdx], 2)} ÷ {juta(vRadial, 2)} = {fmt(fracIn * 100, 1)} %</span>
              </li>
              <li>
                <b>Langkah 6 · Cek dengan kasus mudah</b>
                Kalau tebalnya sama di mana-mana (h̄ = c), rumusnya harus memberi luas lingkaran × tebal:
                <Formula tex={String.raw`\int_0^r 2\pi\rho\,c\,d\rho=2\pi c\cdot\frac{r^2}{2}=\pi r^2\,c\ \checkmark`} />
              </li>
              <li>
                <b>Langkah 7 · Kenapa puncak Gambar 9 tidak di kawah?</b>
                Isi integral 2πρ·h̄(ρ) adalah hasil kali dua hal yang berlawanan: 2πρ naik, h̄ turun. Untuk contoh
                sederhana f(ρ) = ρe<sup>−aρ</sup>, turunannya f′ = (1 − aρ)e<sup>−aρ</sup> = 0 di ρ = 1/a, bukan di ρ = 0.
                Di model ini puncaknya di sekitar {fmt(peakRingKm, 1)} km.
              </li>
              {/if}
            {/snippet}
          </StepGuide>
        {/if}

        <!-- ===================== BEBAN ATAP ===================== -->
        {#if tab === 'atap'}
          <h3>{tr('Di mana atap berisiko runtuh?', 'Where are roofs at risk of collapsing?')}</h3>
          {#if EN}
          <p>
            Ash is heavy. The load on a roof = thickness × density. Ash that gets rained on soaks up water and becomes much
            heavier. Zinc or asbestos roofs with weak frames start to fail at around 100 kg/m².
          </p>
          {:else}
          <p>
            Abu itu berat. Beban di atap = tebal × massa jenis. Abu yang terkena hujan menyerap air dan menjadi jauh
            lebih berat. Atap seng atau asbes dengan rangka lemah mulai rusak di sekitar 100 kg/m².
          </p>
          {/if}
          <Formula
            tex={EN
              ? String.raw`\text{load}(x,y)=\rho\,h(x,y)\quad\left[\tfrac{\text{kg}}{\text{m}^3}\cdot\text{m}=\tfrac{\text{kg}}{\text{m}^2}\right]`
              : String.raw`\text{beban}(x,y)=\rho\,h(x,y)\quad\left[\tfrac{\text{kg}}{\text{m}^3}\cdot\text{m}=\tfrac{\text{kg}}{\text{m}^2}\right]`}
          />
          <div class="chips">
            <button class:on={!wet} onclick={() => (wet = false)}>{tr('Abu kering · 1.000 kg/m³', 'Dry ash · 1,000 kg/m³')}</button>
            <button class:on={wet} onclick={() => (wet = true)}>{tr('Abu basah kena hujan · 1.500 kg/m³', 'Rain-soaked wet ash · 1,500 kg/m³')}</button>
          </div>
          <label>
            {tr('Batas beban atap', 'Roof load limit')}: <b>{loadStar} kg/m²</b>
            <input type="range" min="20" max="400" step="10" bind:value={loadStar} />
          </label>
          {#if EN}
          <p class="explain">
            The at-risk region is every point with a load ≥ {loadStar} kg/m², i.e. thickness ≥ {loadStar} ÷ {fmt(rhoRoof)} =
            <b>{fmt(hStar * 1000, 0)} mm</b> (red line on the map). Its area is calculated with the integral of a function that
            equals 1 inside the region and 0 outside:
          </p>
          {:else}
          <p class="explain">
            Wilayah berisiko adalah semua titik dengan beban ≥ {loadStar} kg/m², yaitu tebal ≥ {loadStar} ÷ {fmt(rhoRoof)} =
            <b>{fmt(hStar * 1000, 0)} mm</b> (garis merah di peta). Luasnya dihitung dengan integral dari fungsi yang
            bernilai 1 di dalam wilayah dan 0 di luar:
          </p>
          {/if}
          <Formula
            tex={EN
              ? String.raw`A_{\text{risk}}=\iint_R \mathbf 1\big[\rho\,h(x,y)\ge ${loadStar}\big]\,dA`
              : String.raw`A_{\text{risiko}}=\iint_R \mathbf 1\big[\rho\,h(x,y)\ge ${loadStar}\big]\,dA`}
          />
          <div class="calc">
            {#if EN}
            <div>Number of 250 m cells with thickness ≥ {fmt(hStar * 1000, 0)} mm × 62,500 m²</div>
            <div class="result">A<sub>risk</sub> = <b>{fmt(aStar / 1e6, 1)} km²</b></div>
            <div>Ash in that region = {juta(vStar, 2)} m³ ({fmt((vStar / vFine) * 100, 0)} % of the total)</div>
            {:else}
            <div>Jumlah sel 250 m dengan tebal ≥ {fmt(hStar * 1000, 0)} mm × 62.500 m²</div>
            <div class="result">A<sub>risiko</sub> = <b>{fmt(aStar / 1e6, 1)} km²</b></div>
            <div>Abu di wilayah itu = {juta(vStar, 2)} m³ ({fmt((vStar / vFine) * 100, 0)} % dari total)</div>
            {/if}
          </div>
          <table>
            <thead><tr><th>{tr('Tempat', 'Place')}</th><th class="num">{tr('Tebal', 'Thickness')}</th><th class="num">{tr('Beban', 'Load')}</th><th class="num">{tr('Atap 100 m²', '100 m² roof')}</th></tr></thead>
            <tbody>
              {#each places as p (p.name)}
                {@const load = ashLoad(p.h, rhoRoof)}
                <tr>
                  <td><span class="dot" style:background={load >= loadStar ? '#e5534b' : load >= loadStar / 2 ? '#f2c94c' : '#57ab5a'}></span>{p.name}</td>
                  <td class="num">{mm(p.h)} mm</td>
                  <td class="num">{fmt(load, load < 10 ? 1 : 0)} kg/m²</td>
                  <td class="num">{fmt((load * 100) / 1000, 2)} {tr('ton', 'tons')}</td>
                </tr>
              {/each}
            </tbody>
          </table>
          <p class="insight">
            {#if wet}
              {#if EN}
              Rain raises the load by 50 % without adding a single extra grain of ash, and the at-risk region widens. That is why
              residents are asked to clean their roofs <b>before</b> the rain comes.
              {:else}
              Hujan membuat beban naik 50 % tanpa abu bertambah setetes pun, dan wilayah berisiko melebar. Karena itu
              warga diminta membersihkan atap <b>sebelum</b> hujan turun.
              {/if}
            {:else}
              {#if EN}
              Try choosing "wet ash": the thickness numbers don't change, but the load rises by 50 % and the red line widens. This is an
              example of the same integral over a <b>region of integration</b> that changes.
              {:else}
              Coba pilih "abu basah": angka tebal tidak berubah, tapi beban naik 50 % dan garis merah melebar. Ini
              contoh integral yang sama dengan <b>daerah integrasi</b> yang berubah.
              {/if}
            {/if}
          </p>
          {#if EN}
          <p class="muted small">
            The 100 kg/m² limit is a rough guide for weak roofs. The real strength of a roof depends on its material,
            span, and slope.
          </p>
          {:else}
          <p class="muted small">
            Batas 100 kg/m² adalah gambaran kasar untuk atap lemah. Kekuatan atap sebenarnya bergantung pada bahan,
            bentangan, dan kemiringan.
          </p>
          {/if}

          <StepGuide>
            {#snippet ringkas()}
              {#if EN}
              <li><b>Load = density × thickness.</b> {wet ? 'Wet' : 'Dry'} ash: ρ = {fmt(rhoRoof)} kg/m³.</li>
              <li><b>Find the critical thickness.</b> The roof holds {loadStar} kg/m², so h* = {loadStar} ÷ {fmt(rhoRoof)} = {fmt(hStar * 1000, 0)} mm.</li>
              <li><b>The at-risk region</b> = every place with thickness ≥ {fmt(hStar * 1000, 0)} mm (red line).</li>
              <li><b>Its area = the integral of a 1/0 function</b>, i.e. count the cells inside × cell area: {fmt(aStar / 1e6, 1)} km².</li>
              <li><b>Rain changes the region of integration:</b> dry {fmt(aDry / 1e6, 1)} km², wet {fmt(aWet / 1e6, 1)} km².</li>
              {:else}
              <li><b>Beban = massa jenis × tebal.</b> Abu {wet ? 'basah' : 'kering'}: ρ = {fmt(rhoRoof)} kg/m³.</li>
              <li><b>Cari tebal kritis.</b> Atap kuat {loadStar} kg/m², jadi h* = {loadStar} ÷ {fmt(rhoRoof)} = {fmt(hStar * 1000, 0)} mm.</li>
              <li><b>Wilayah berisiko</b> = semua tempat dengan tebal ≥ {fmt(hStar * 1000, 0)} mm (garis merah).</li>
              <li><b>Luasnya = integral dari fungsi 1/0</b>, yaitu hitung sel yang masuk × luas sel: {fmt(aStar / 1e6, 1)} km².</li>
              <li><b>Hujan mengubah daerah integrasi:</b> kering {fmt(aDry / 1e6, 1)} km², basah {fmt(aWet / 1e6, 1)} km².</li>
              {/if}
            {/snippet}
            {#snippet detail()}
              {#if EN}
              <li>
                <b>Step 1 · Units of load</b>
                <Formula tex={String.raw`\rho\,h=\frac{\text{kg}}{\text{m}^3}\times\text{m}=\frac{\text{kg}}{\text{m}^2}`} />
                Meaning: the weight of ash on top of each 1 m² of roof.
              </li>
              <li>
                <b>Step 2 · Turn the load condition into a thickness condition</b>
                Solve the inequality for h (divide both sides by ρ, which is positive):
                <Formula tex={String.raw`\rho\,h\ge ${loadStar}\iff h\ge\frac{${loadStar}}{${texNum(rhoRoof)}}=${texNum(hStar, 3)}\ \text{m}=${texNum(hStar * 1000, 0)}\ \text{mm}`} />
              </li>
              <li>
                <b>Step 3 · Indicator function</b>
                <Formula display={false} tex={String.raw`\mathbf 1[\,\cdot\,]`} /> equals 1 when the condition is true and 0 when it is
                false. Integrating a function whose value is 1 is the same as measuring the area where it equals 1:
                <Formula tex={String.raw`A_{\text{risk}}=\iint_R\mathbf 1\big[h\ge h^*\big]\,dA`} />
                Think of floor tiles: just count the tiles covered by thick enough ash, then multiply by the area of one tile.
              </li>
              <li>
                <b>Step 4 · Riemann sum</b>
                250 m cells, ΔA = 62,500 m²:
                <span class="num-line">
                  number of cells with h ≥ {fmt(hStar * 1000, 0)} mm = {fmt(aStar / 62500)}<br />
                  A = {fmt(aStar / 62500)} × 62,500 m² = {fmt(aStar)} m² = {fmt(aStar / 1e6, 1)} km²
                </span>
              </li>
              <li>
                <b>Step 5 · Ash in that region</b>
                Multiply the indicator by h before integrating:
                <Formula tex={String.raw`\iint_R h\cdot\mathbf 1[h\ge h^*]\,dA=${texNum(vStar / 1e6, 2)}\ \text{million m}^3\ (${texNum((vStar / vFine) * 100, 0)}\,\%\ \text{of total})`} />
              </li>
              <li>
                <b>Step 6 · Example: one house</b>
                A 100 m² roof in Muntilan with an ash thickness of {mm(places[0].h)} mm:
                <span class="num-line">total load = {fmt(rhoRoof)} × {fmtSig(places[0].h, 3)} × 100 = {fmt(ashLoad(places[0].h, rhoRoof) * 100)} kg</span>
              </li>
              <li>
                <b>Step 7 · Rain changes the region of integration</b>
                The {loadStar} kg/m² limit stays the same, but the critical thickness changes:
                <span class="num-line">
                  dry: h* = {fmt(loadStar)} mm → A = {fmt(aDry / 1e6, 1)} km²<br />
                  wet: h* = {fmt(loadStar / 1.5, 0)} mm → A = {fmt(aWet / 1e6, 1)} km²
                </span>
                The function h(x, y) doesn't change. Only the region we sum over changes.
              </li>
              {:else}
              <li>
                <b>Langkah 1 · Satuan beban</b>
                <Formula tex={String.raw`\rho\,h=\frac{\text{kg}}{\text{m}^3}\times\text{m}=\frac{\text{kg}}{\text{m}^2}`} />
                Artinya: berat abu di atas tiap 1 m² atap.
              </li>
              <li>
                <b>Langkah 2 · Ubah syarat beban menjadi syarat tebal</b>
                Selesaikan pertidaksamaan untuk h (bagi kedua ruas dengan ρ, yang positif):
                <Formula tex={String.raw`\rho\,h\ge ${loadStar}\iff h\ge\frac{${loadStar}}{${texNum(rhoRoof)}}=${texNum(hStar, 3)}\ \text{m}=${texNum(hStar * 1000, 0)}\ \text{mm}`} />
              </li>
              <li>
                <b>Langkah 3 · Fungsi indikator</b>
                <Formula display={false} tex={String.raw`\mathbf 1[\,\cdot\,]`} /> bernilai 1 kalau syaratnya benar dan 0 kalau
                salah. Mengintegralkan fungsi yang isinya 1 sama dengan mengukur luas tempat ia bernilai 1:
                <Formula tex={String.raw`A_{\text{risiko}}=\iint_R\mathbf 1\big[h\ge h^*\big]\,dA`} />
                Bayangkan ubin lantai: hitung saja ubin yang terkena abu cukup tebal, lalu kalikan luas satu ubin.
              </li>
              <li>
                <b>Langkah 4 · Jumlah Riemann</b>
                Sel 250 m, ΔA = 62.500 m²:
                <span class="num-line">
                  jumlah sel dengan h ≥ {fmt(hStar * 1000, 0)} mm = {fmt(aStar / 62500)}<br />
                  A = {fmt(aStar / 62500)} × 62.500 m² = {fmt(aStar)} m² = {fmt(aStar / 1e6, 1)} km²
                </span>
              </li>
              <li>
                <b>Langkah 5 · Abu di wilayah itu</b>
                Kalikan indikator dengan h sebelum diintegralkan:
                <Formula tex={String.raw`\iint_R h\cdot\mathbf 1[h\ge h^*]\,dA=${texNum(vStar / 1e6, 2)}\ \text{juta m}^3\ (${texNum((vStar / vFine) * 100, 0)}\,\%\ \text{total})`} />
              </li>
              <li>
                <b>Langkah 6 · Contoh satu rumah</b>
                Atap 100 m² di Muntilan dengan tebal abu {mm(places[0].h)} mm:
                <span class="num-line">beban total = {fmt(rhoRoof)} × {fmtSig(places[0].h, 3)} × 100 = {fmt(ashLoad(places[0].h, rhoRoof) * 100)} kg</span>
              </li>
              <li>
                <b>Langkah 7 · Hujan mengubah daerah integrasi</b>
                Batas {loadStar} kg/m² sama, tapi tebal kritisnya berubah:
                <span class="num-line">
                  kering: h* = {fmt(loadStar)} mm → A = {fmt(aDry / 1e6, 1)} km²<br />
                  basah: h* = {fmt(loadStar / 1.5, 0)} mm → A = {fmt(aWet / 1e6, 1)} km²
                </span>
                Fungsi h(x, y) tidak berubah. Yang berubah hanya wilayah tempat kita menjumlah.
              </li>
              {/if}
            {/snippet}
          </StepGuide>
        {/if}
      </section>
    </div>
  </aside>
</main>
