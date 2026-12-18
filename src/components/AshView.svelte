<script module lang="ts">
  import { ASH_PLACES, buildAshModel, MERAPI, radialProfile } from '../lib/hazard/ash';
  import { areaAbove, contourRings, gridIntegral, sampleGrid, windFrame, type Grid } from '../lib/hazard/grid';
  import type { Pt } from '../lib/geo/geometry';

  // Model dan grid halus dibangun sekali (±20 ms).
  const model = buildAshModel();
  const FINE = 250;
  const fine = sampleGrid(model.h, model.bbox, FINE);
  const vFine = gridIntegral(fine);

  /** Ukuran sel untuk jumlah Riemann, m. */
  const CELLS = [16000, 8000, 4000, 2000, 1000, 500, 250];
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

  export const ASH_LABEL = `Gunung Merapi, perbatasan Jawa Tengah–DIY · UTM ${model.proj.zone}${model.proj.south ? 'S' : 'N'}`;
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import FieldMap from './FieldMap.svelte';
  import Formula from './Formula.svelte';
  import { ashLoad, H0_M, K_PER_M } from '../lib/hazard/ash';
  import { circle, integralAbove, linearFit } from '../lib/hazard/grid';
  import { ashColor, rgbaCss } from '../lib/map/colormap';
  import type { Annotation } from '../lib/map/annotations';
  import { fmt, fmtSig } from '../lib/integral/units';
  import { bearing } from '../lib/integral/applications';

  type Tab = 'volume' | 'pyle' | 'radius' | 'atap';
  const TABS: { id: Tab; label: string }[] = [
    { id: 'volume', label: 'Volume abu' },
    { id: 'pyle', label: 'Rumus Pyle' },
    { id: 'radius', label: 'Radius bahaya' },
    { id: 'atap', label: 'Beban atap' },
  ];
  let tab = $state<Tab>('volume');

  let contentEl: HTMLDivElement;
  $effect(() => {
    void tab;
    if (contentEl) contentEl.scrollTop = 0;
  });

  const texNum = (v: number, digits = 0) => fmt(v, digits).replace(/\./g, '{.}').replace(/,/g, '{,}');
  const mm = (hM: number) => (hM * 1000 < 0.01 ? '< 0,01' : fmt(hM * 1000, hM * 1000 < 1 ? 2 : 1));
  const juta = (v: number, d = 1) => `${fmt(v / 1e6, d)} juta`;
  /** Selisih relatif bertanda; selisih kecil diberi 2 desimal supaya tidak tampil "+0 %". */
  const pct = (v: number, ref: number) => {
    const p = ((v - ref) / ref) * 100;
    return `${p >= 0 ? '+' : '−'}${fmt(Math.abs(p), Math.abs(p) < 1 ? 2 : 1)} %`;
  };
  const places = ASH_PLACES.map((p) => {
    const xy = model.proj.forward(p.lonLat);
    const d = Math.hypot(xy[0] - model.vent[0], xy[1] - model.vent[1]);
    return { ...p, xy, h: model.h(xy[0], xy[1]), d, dir: bearing(model.vent, xy).name };
  });

  // ================= Volume =================
  let cellIdx = $state(2);
  const cell = $derived(CELLS[cellIdx]);
  const g = $derived(coarse.get(cell)!);
  const vGrid = $derived(gridIntegral(g));
  let rho = $state(1000); // kg/m³
  const TRUCK_M3 = 8;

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
      ? { grid: g, color: ashColor, pixelated: cell > FINE, label: `sel ${cell} m` }
      : { grid: fine, color: ashColor, label: 'tebal abu' },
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
        label: `Beban ≥ ${loadStar} kg/m² (tebal ≥ ${fmt(hStar * 1000, 0)} mm)`,
      }));
    return [];
  });
  /** Radius: lingkaran terbesar antara r dan isopach 1 mm. Lainnya: seluruh isopach 1 mm. */
  const focus = $derived.by(() => {
    if (tab !== 'radius') return { key: 'all', bounds: initialBounds };
    const r = untrack(() => rKm) * 1000;
    const c = [model.proj.inverse([model.vent[0] - r, model.vent[1] - r]), model.proj.inverse([model.vent[0] + r, model.vent[1] + r])];
    return {
      key: 'radius',
      bounds: [
        [Math.min(c[0][0], initialBounds[0][0]), Math.min(c[0][1], initialBounds[0][1])],
        [Math.max(c[1][0], initialBounds[1][0]), Math.max(c[1][1], initialBounds[1][1])],
      ] as [Pt, Pt],
    };
  });

  const legend = {
    title: 'Tebal abu',
    items: [0.0001, 0.001, 0.01, 0.05, 0.2].map((h) => ({
      color: rgbaCss(ashColor(h)).replace(/,[\d.]+\)$/, ',0.95)'),
      label: h < 0.001 ? '0,1 mm' : `${fmt(h * 1000)} mm`,
    })),
  };

  function describe(x: number, y: number) {
    const h = model.h(x, y);
    const d = Math.hypot(x - model.vent[0], y - model.vent[1]);
    const b = bearing(model.vent, [x, y]);
    return (
      `Jarak dari puncak: ${fmt(d / 1000, 1)} km ke ${b.name}<br>` +
      `Tebal abu: <b>${mm(h)} mm</b><br>` +
      `Beban: ${fmt(ashLoad(h, 1000), 1)} kg/m² (kering), ${fmt(ashLoad(h, 1500), 1)} kg/m² (basah)`
    );
  }
</script>

<main class="view">
  <div class="view-map">
    <FieldMap
      proj={model.proj}
      source={{ lonLat: MERAPI.vent, kind: 'volcano', label: 'Gunung Merapi (2.930 m), sumber abu (simulasi)' }}
      places={ASH_PLACES}
      {focus}
      {raster}
      {annotations}
      {legend}
      {describe}
    />
  </div>

  <aside class="view-aside">
    <div class="view-content" bind:this={contentEl}>
      <section class="lesson">
        <p class="muted">
          Skenario: letusan eksplosif hipotetis Gunung Merapi di musim kemarau. Angin timuran meniup abu ke arah barat,
          ke Muntilan dan Magelang. Abu yang jatuh membentuk lapisan dengan tebal <i>h(x, y)</i> yang berbeda di tiap
          tempat, mirip minyak di laut. Klik peta untuk melihat tebal abu di titik itu.
        </p>

        <div class="subs" role="tablist" aria-label="Pelajaran abu vulkanik">
          {#each TABS as s (s.id)}
            <button role="tab" aria-selected={tab === s.id} class:on={tab === s.id} onclick={() => (tab = s.id)}>
              {s.label}
            </button>
          {/each}
        </div>

        <!-- ===================== VOLUME ===================== -->
        {#if tab === 'volume'}
          <h3>Berapa banyak abu yang jatuh?</h3>
          <p>
            Caranya sama persis dengan volume minyak: tebal × luas, dijumlahkan di seluruh wilayah. Bedanya hanya
            satuan: abu diukur dalam <b>milimeter</b>, wilayahnya ribuan km².
          </p>
          <Formula tex={String.raw`V=\iint_R h(x,y)\,dA\;\approx\;\sum_{i} h_i\,\Delta A`} />
          <p class="explain">
            Peta sekarang menampilkan abu yang dipotong menjadi kotak {fmt(cell / 1000, cell < 1000 ? 2 : 0)} km. Setiap
            kotak diberi satu warna, yaitu tebal di titik tengahnya. Geser slider ke kanan: kotaknya makin kecil dan
            peta makin halus.
          </p>
          <label>
            Ukuran sel Δx = Δy: <b>{cell >= 1000 ? `${fmt(cell / 1000)} km` : `${cell} m`}</b> ({fmt(g.v.length)} sel)
            <input type="range" min="0" max={CELLS.length - 1} step="1" bind:value={cellIdx} />
          </label>
          <div class="calc">
            <div>ΔA = {fmt(cell)} m × {fmt(cell)} m = {fmt(cell * cell)} m²</div>
            <div>Σ hᵢ = jumlah tebal semua sel (dalam meter)</div>
            <div class="result">V ≈ Σ hᵢ · ΔA = <b>{juta(vGrid, 2)} m³</b></div>
          </div>
          <table>
            <thead><tr><th>Ukuran sel</th><th class="num">Jumlah sel</th><th class="num">V (juta m³)</th><th class="num">Beda dari sel 250 m</th></tr></thead>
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
          <p class="insight">
            Sel 16 km terlalu kasar: kotak di dekat kawah ikut dianggap setebal puncaknya, jadi hasilnya meleset
            {fmt(((convergence[0].v - vFine) / vFine) * 100, 0)} %. Mulai sel 2 km, hasilnya sudah stabil di sekitar
            {juta(vFine, 1)} m³. Itulah tanda jumlah Riemann sudah mendekati integralnya.
          </p>

          <h4>Dari volume ke massa dan truk</h4>
          <label>
            Massa jenis endapan ρ: <b>{fmt(rho)} kg/m³</b> ({rho >= 1300 ? 'basah, padat' : 'kering, gembur'})
            <input type="range" min="600" max="1600" step="50" bind:value={rho} />
          </label>
          <div class="calc">
            <div>M = ρ · V = {fmt(rho)} × {fmt(vFine)} kg</div>
            <div class="result">M ≈ <b>{juta((rho * vFine) / 1000, 1)} ton</b></div>
            <div>Diangkut truk {TRUCK_M3} m³: {juta(vFine / TRUCK_M3, 1)} rit truk</div>
          </div>
          <p class="explain">
            Untungnya tidak semua harus diangkut. Di sawah dan kebun, abu tipis justru menyuburkan tanah. Yang wajib
            dibersihkan adalah jalan dan atap. Misalnya 1 km² jalan dan atap di Muntilan, dengan tebal abu
            {mm(places[0].h)} mm: V ≈ h × A = {fmt(places[0].h * 1e6)} m³ ≈ {fmt(Math.ceil((places[0].h * 1e6) / TRUCK_M3))}
            rit truk. Di wilayah sekecil itu tebal abu hampir rata, jadi integralnya cukup "tebal × luas".
          </p>
        {/if}

        <!-- ===================== PYLE ===================== -->
        {#if tab === 'pyle'}
          <h3>Rumus Pyle: volume dari garis isopach</h3>
          <p>
            Di lapangan, ahli gunung api tidak punya peta tebal yang lengkap. Mereka hanya mengukur tebal abu di
            puluhan titik, lalu menggambar <b>isopach</b>: garis yang menghubungkan tempat dengan tebal sama (garis putih
            di peta). Dari luas tiap isopach, volume bisa dihitung dengan integral satu variabel.
          </p>

          <table>
            <thead><tr><th>Isopach</th><th class="num">Luas A</th><th class="num">√A</th></tr></thead>
            <tbody>
              {#each isopachs as i (i.mm)}
                <tr><td>{i.mm} mm</td><td class="num">{fmt(i.area / 1e6, 1)} km²</td><td class="num">{fmt(Math.sqrt(i.area) / 1000, 2)} km</td></tr>
              {/each}
            </tbody>
          </table>

          <svg viewBox="0 0 {PW} {PH}" class="chart" role="img" aria-label="Gambar 7">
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
          <p class="caption">
            <b class="fig">Gambar 7 · Tebal isopach terhadap √luasnya.</b> Sumbu tegak berskala log. Titik putih =
            isopach dari peta, garis oranye = garis lurus terbaik (R² = {fmt(Math.floor(fit.r2 * 1000) / 1000, 3)}). Karena titiknya segaris, tebal
            menipis secara eksponensial: <Formula display={false} tex={String.raw`h=h_0\,e^{-k\sqrt{A}}`} />.
          </p>
          <div class="calc">
            <div>Kemiringan garis = −k → k = {fmtSig(kFit * 1000, 3)} per km</div>
            <div>Titik potong di √A = 0 → h₀ = {fmt(h0Fit * 1000)} mm (tebal "di kawah")</div>
          </div>

          <h4>Kenapa integral ganda menjadi integral tunggal?</h4>
          <p class="explain">
            Bayangkan endapan abu sebagai tumpukan kue lapis. Kelompokkan wilayah menurut isopach: semua tempat di
            antara isopach seluas <i>A</i> dan <i>A + dA</i> punya tebal hampir sama, yaitu <i>h(A)</i>. Jadi
            volume "cincin" itu = <i>h(A)·dA</i>. Jumlahkan semua cincin dari kawah (A = 0) sampai jauh sekali:
          </p>
          <Formula tex={String.raw`V=\iint_R h\,dA=\int_0^{\infty} h_0\,e^{-k\sqrt{A}}\,dA`} />

          <h4>Langkah 1 · Substitusi u = √A</h4>
          <p class="explain">
            Akar di pangkat <i>e</i> menyulitkan. Ganti variabelnya: <Formula display={false} tex={String.raw`u=\sqrt A`} />,
            jadi <Formula display={false} tex={String.raw`A=u^2`} /> dan <Formula display={false} tex={String.raw`dA=2u\,du`} />.
            Batasnya tetap 0 sampai ∞.
          </p>
          <Formula tex={String.raw`V=\int_0^{\infty} h_0\,e^{-ku}\cdot 2u\,du=2h_0\int_0^{\infty} u\,e^{-ku}\,du`} />

          <h4>Langkah 2 · Integral parsial</h4>
          <p class="explain">
            Pakai <Formula display={false} tex={String.raw`\int f\,dg=fg-\int g\,df`} /> dengan
            <Formula display={false} tex={String.raw`f=u`} /> dan <Formula display={false} tex={String.raw`dg=e^{-ku}du`} />
            (jadi <Formula display={false} tex={String.raw`g=-\tfrac1k e^{-ku}`} />):
          </p>
          <Formula
            tex={String.raw`\int_0^{\infty} u\,e^{-ku}du=\Big[-\tfrac{u}{k}e^{-ku}\Big]_0^{\infty}+\frac1k\int_0^{\infty}e^{-ku}du=0+\frac1k\cdot\frac1k=\frac{1}{k^2}`}
          />
          <p class="explain">
            Suku pertama nol di kedua ujung: di u = 0 karena dikali 0, di u → ∞ karena <i>e</i><sup>−ku</sup> turun jauh
            lebih cepat daripada <i>u</i> naik.
          </p>

          <h4>Langkah 3 · Hasil</h4>
          <Formula
            tex={String.raw`V=\frac{2h_0}{k^2}=\frac{2\times ${texNum(h0Fit, 3)}\ \text{m}}{(${texNum(kFit * 1e4, 3)}\times10^{-4}\ \text{m}^{-1})^2}\approx ${texNum(vPyle / 1e6, 1)}\ \text{juta m}^3`}
          />
          <table>
            <tbody>
              <tr><td>Rumus Pyle dari 7 isopach</td><td class="num">{juta(vPyle, 2)} m³</td></tr>
              <tr><td>Jumlah Riemann sel 250 m (tab Volume)</td><td class="num">{juta(vFine, 2)} m³</td></tr>
              <tr><td>Selisih</td><td class="num">{pct(vPyle, vFine)}</td></tr>
            </tbody>
          </table>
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

        <!-- ===================== RADIUS ===================== -->
        {#if tab === 'radius'}
          <h3>Berapa persen abu jatuh dalam radius r?</h3>
          <p>
            Zona bahaya gunung api digambar sebagai <b>lingkaran</b> di sekitar puncak. Pada letusan Merapi 2010, zona
            bahaya diperluas sampai 20 km. Untuk wilayah berbentuk lingkaran, lebih mudah menghitung dengan
            <b>koordinat polar</b> (jarak <i>r</i> dan sudut θ) daripada x dan y.
          </p>
          <Formula
            tex={String.raw`V(r)=\int_0^{2\pi}\!\!\int_0^{r} h(\rho,\theta)\;\rho\,d\rho\,d\theta=\int_0^{r} 2\pi\rho\;\bar h(\rho)\,d\rho`}
          />
          <p class="explain">
            Dari mana <b>ρ</b> tambahan itu? Potong lingkaran menjadi cincin tipis selebar <i>dρ</i>, lalu bayangkan
            cincin itu digunting dan diluruskan. Hasilnya pita sepanjang keliling <i>2πρ</i> dan selebar <i>dρ</i>,
            jadi luasnya <Formula display={false} tex={String.raw`dA=2\pi\rho\,d\rho`} />. Cincin yang jauh lebih
            panjang daripada cincin yang dekat, walau abunya lebih tipis. <Formula display={false} tex={String.raw`\bar h(\rho)`} />
            adalah tebal rata-rata di sepanjang cincin itu.
          </p>
          <label>
            Radius r: <b>{rKm} km</b>
            <input type="range" min="1" max="80" step="1" bind:value={rKm} />
          </label>
          <div class="calc">
            <div>V({rKm} km) = {juta(profile.cum[rIdx], 2)} m³ dari total {juta(vRadial, 2)} m³</div>
            <div class="result">Dalam radius {rKm} km: <b>{fmt(fracIn * 100, 1)} %</b> abu</div>
          </div>

          <svg viewBox="0 0 {RW} {RH}" class="chart" role="img" aria-label="Gambar 8">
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
            <text x={(RW + RP.l) / 2} y={RH - 2} text-anchor="middle">jarak dari puncak r (km)</text>
          </svg>
          <p class="caption">
            <b class="fig">Gambar 8 · Abu kumulatif terhadap radius.</b> Kurva oranye = V(r) dalam persen total. Area biru
            = isi integral 2πr·h̄(r), yaitu banyak abu per km jarak. Puncaknya di r ≈ {fmt(peakRingKm, 1)} km, bukan di
            kawah: dekat kawah abu tebal tapi cincinnya pendek.
          </p>
          <table>
            <thead><tr><th>Tempat</th><th class="num">Jarak</th><th class="num">Tebal abu</th></tr></thead>
            <tbody>
              {#each places as p (p.name)}
                <tr class:hl={p.d <= rKm * 1000}>
                  <td>{p.name}</td>
                  <td class="num">{fmt(p.d / 1000, 1)} km ke {p.dir}</td>
                  <td class="num">{mm(p.h)} mm</td>
                </tr>
              {/each}
            </tbody>
          </table>
          <p class="insight">
            Lingkaran bahaya itu adil ke semua arah, tapi abu tidak: angin membawanya ke barat. Pakem ({fmt(places[5].d / 1000, 0)}
            km) hanya kena {mm(places[5].h)} mm, sedangkan Borobudur yang lebih jauh ({fmt(places[1].d / 1000, 0)} km) kena
            {mm(places[1].h)} mm. Karena itu lingkaran radius dipakai untuk awan panas dan lontaran batu, sedangkan
            peringatan abu mengikuti arah angin.
          </p>
        {/if}

        <!-- ===================== BEBAN ATAP ===================== -->
        {#if tab === 'atap'}
          <h3>Di mana atap berisiko runtuh?</h3>
          <p>
            Abu itu berat. Beban di atap = tebal × massa jenis. Abu yang terkena hujan menyerap air dan menjadi jauh
            lebih berat. Atap seng atau asbes dengan rangka lemah mulai rusak di sekitar 100 kg/m².
          </p>
          <Formula tex={String.raw`\text{beban}(x,y)=\rho\,h(x,y)\quad\left[\tfrac{\text{kg}}{\text{m}^3}\cdot\text{m}=\tfrac{\text{kg}}{\text{m}^2}\right]`} />
          <div class="chips">
            <button class:on={!wet} onclick={() => (wet = false)}>Abu kering · 1.000 kg/m³</button>
            <button class:on={wet} onclick={() => (wet = true)}>Abu basah kena hujan · 1.500 kg/m³</button>
          </div>
          <label>
            Batas beban atap: <b>{loadStar} kg/m²</b>
            <input type="range" min="20" max="400" step="10" bind:value={loadStar} />
          </label>
          <p class="explain">
            Wilayah berisiko adalah semua titik dengan beban ≥ {loadStar} kg/m², yaitu tebal ≥ {loadStar} ÷ {fmt(rhoRoof)} =
            <b>{fmt(hStar * 1000, 0)} mm</b> (garis merah di peta). Luasnya dihitung dengan integral dari fungsi yang
            bernilai 1 di dalam wilayah dan 0 di luar:
          </p>
          <Formula tex={String.raw`A_{\text{risiko}}=\iint_R \mathbf 1\big[\rho\,h(x,y)\ge ${loadStar}\big]\,dA`} />
          <div class="calc">
            <div>Jumlah sel 250 m dengan tebal ≥ {fmt(hStar * 1000, 0)} mm × 62.500 m²</div>
            <div class="result">A<sub>risiko</sub> = <b>{fmt(aStar / 1e6, 1)} km²</b></div>
            <div>Abu di wilayah itu = {juta(vStar, 2)} m³ ({fmt((vStar / vFine) * 100, 0)} % dari total)</div>
          </div>
          <table>
            <thead><tr><th>Tempat</th><th class="num">Tebal</th><th class="num">Beban</th><th class="num">Atap 100 m²</th></tr></thead>
            <tbody>
              {#each places as p (p.name)}
                {@const load = ashLoad(p.h, rhoRoof)}
                <tr>
                  <td><span class="dot" style:background={load >= loadStar ? '#e5534b' : load >= loadStar / 2 ? '#f2c94c' : '#57ab5a'}></span>{p.name}</td>
                  <td class="num">{mm(p.h)} mm</td>
                  <td class="num">{fmt(load, load < 10 ? 1 : 0)} kg/m²</td>
                  <td class="num">{fmt((load * 100) / 1000, 2)} ton</td>
                </tr>
              {/each}
            </tbody>
          </table>
          <p class="insight">
            {#if wet}
              Hujan membuat beban naik 50 % tanpa abu bertambah setetes pun, dan wilayah berisiko melebar. Karena itu
              warga diminta membersihkan atap <b>sebelum</b> hujan turun.
            {:else}
              Coba pilih "abu basah": angka tebal tidak berubah, tapi beban naik 50 % dan garis merah melebar. Ini
              contoh integral yang sama dengan <b>daerah integrasi</b> yang berubah.
            {/if}
          </p>
          <p class="muted small">
            Batas 100 kg/m² adalah gambaran kasar untuk atap lemah. Kekuatan atap sebenarnya bergantung pada bahan,
            bentangan, dan kemiringan.
          </p>
        {/if}
      </section>
    </div>
  </aside>
</main>
