<script module lang="ts">
  import { buildFireModel, burnGrid, FIRE, SMOKE_PLACES } from '../lib/hazard/smoke';
  import { cellsAbove, contourRings, gridIntegral } from '../lib/hazard/grid';
  import type { Pt } from '../lib/geo/geometry';
  import { EN, tr } from '../lib/i18n';

  const fire = buildFireModel();
  const BURN_CELL = 100;
  const burn = burnGrid(fire, BURN_CELL);
  const burnArea = cellsAbove(burn, 1e-9) * BURN_CELL * BURN_CELL;
  const burnVol = gridIntegral(burn);
  const burnOutline = contourRings(burn, 0.002);

  const bb = fire.burnBBox;
  const burnBounds: [Pt, Pt] = [fire.proj.inverse([bb.minX, bb.minY]), fire.proj.inverse([bb.maxX, bb.maxY])];
  const view = [FIRE.center, ...SMOKE_PLACES.slice(0, 4).map((p) => p.lonLat)];
  const initialBounds: [Pt, Pt] = [
    [Math.min(...view.map((p) => p[0])), Math.min(...view.map((p) => p[1]))],
    [Math.max(...view.map((p) => p[0])), Math.max(...view.map((p) => p[1]))],
  ];

  export const SMOKE_LABEL = tr(
    `Lahan gambut antara Palangka Raya dan Pulang Pisau, Kalimantan Tengah · UTM ${fire.proj.zone}${fire.proj.south ? 'S' : 'N'}`,
    `Peatland between Palangka Raya and Pulang Pisau, Central Kalimantan · UTM ${fire.proj.zone}${fire.proj.south ? 'S' : 'N'}`,
  );
</script>

<script lang="ts">
  import FieldMap from './FieldMap.svelte';
  import StepGuide from './StepGuide.svelte';
  import ColumnChart from './ColumnChart.svelte';
  import Formula from './Formula.svelte';
  import AnimatedNumber from './AnimatedNumber.svelte';
  import {
    BAKU_MUTU_24H,
    concAt,
    conditionsAt,
    crosswindAnalytic,
    crosswindProfile,
    ISPU,
    ispuOf,
    plumeGrid,
    sigmaY,
    sigmaZEff,
    sourcesFromBurn,
    SZ0,
    STABILITY,
    timeSeries,
    trapz,
    UG_PER_CIGARETTE_DAY,
    WHO_24H,
    type Stab,
    type Wind,
  } from '../lib/hazard/smoke';
  import { areaAbove, columnIntegrals, windFrame } from '../lib/hazard/grid';
  import { tween } from '../lib/anim';
  import { untrack } from 'svelte';
  import { burnColor, rgbaCss, smokeColor } from '../lib/map/colormap';
  import type { Annotation } from '../lib/map/annotations';
  import { fmt, fmtSig } from '../lib/integral/units';
  import { bearing } from '../lib/integral/applications';

  type Tab = 'emisi' | 'sebaran' | 'paparan';
  const TABS: { id: Tab; label: string }[] = [
    { id: 'emisi', label: tr('Emisi gambut', 'Peat emissions') },
    { id: 'sebaran', label: tr('Sebaran asap', 'Smoke spread') },
    { id: 'paparan', label: tr('Paparan harian', 'Daily exposure') },
  ];
  let tab = $state<Tab>('emisi');
  let contentEl: HTMLDivElement;
  $effect(() => {
    void tab;
    if (contentEl) contentEl.scrollTop = 0;
  });

  const texNum = (v: number, digits = 0) => fmt(v, digits).replace(/\./g, '{.}').replace(/,/g, '{,}');
  const dirName = (deg: number) => {
    const r = (deg * Math.PI) / 180;
    const b = bearing([0, 0], [Math.sin(r), Math.cos(r)]);
    return EN ? DIR_EN[Math.round(b.deg / 45) % 8] : b.name;
  };
  const DIR_EN = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  const places = SMOKE_PLACES.map((p) => ({ ...p, xy: fire.proj.forward(p.lonLat) }));
  const hhmm = (t: number) => {
    const h = Math.floor(t + 1e-9) % 24,
      m = Math.round((t - Math.floor(t + 1e-9)) * 60);
    return `${String(h).padStart(2, '0')}${EN ? ':' : '.'}${String(m).padStart(2, '0')}`;
  };

  // ================= Emisi (berlaku untuk semua tab) =================
  let rhoPeat = $state(100); // kg/m³
  let efPm = $state(15); // g/kg
  let days = $state(60);
  const EF_CO2 = 1564; // g/kg, gambut tropis
  const CARBON_FRAC = 0.55;
  const peatMass = $derived(rhoPeat * burnVol); // kg
  const pmTon = $derived((peatMass * efPm) / 1e6);
  const src = $derived(sourcesFromBurn(burn, rhoPeat, efPm, days));
  const Q = $derived(src.reduce((s, p) => s + p.q, 0)); // g/s

  // ================= Sebaran =================
  let u = $state(3.5);
  let windDeg = $state(330);
  let stab = $state<Stab>('C');
  const wind = $derived<Wind>({ u, bearingDeg: windDeg, stab });
  let distKm = $state(30);
  const HALF = 40000;
  const prof = $derived(tab === 'sebaran' ? crosswindProfile(src, wind, fire.center, distKm * 1000, HALF, 100) : null);
  const cyAnalytic = $derived(tab === 'sebaran' ? crosswindAnalytic(src, wind, fire.center, distKm * 1000) : 0);

  // ================= Paparan =================
  let placeIdx = $state(0);
  let hour = $state(6);
  const DTS = [1, 3, 6];
  let dtIdx = $state(0);
  const reportDt = $derived(DTS[dtIdx]);
  const BASE_BEARING = 330;
  const receptor = $derived(places[placeIdx]);
  const ts = $derived(tab === 'paparan' ? timeSeries(src, receptor.xy, 24, 1 / 6, BASE_BEARING) : null);
  const cMean = $derived(ts ? trapz(ts.c, ts.dt) / 24 : 0);
  /** Indeks sampel 10 menit yang jatuh tepat di jam laporan stasiun. */
  const reportIdx = $derived(ts ? ts.t.map((_, k) => k).filter((k) => k % Math.round(reportDt / ts.dt) === 0) : []);
  const cMeanReport = $derived(ts ? trapz(reportIdx.map((k) => ts.c[k]), reportDt) / 24 : 0);
  const hoursAbove = (lim: number) => (ts ? ts.c.slice(1).reduce((s, c, k) => s + ((c + ts.c[k]) / 2 > lim ? ts.dt : 0), 0) : 0);
  const dose = $derived(ts ? trapz(ts.c.map((c, k) => c * ts.breath[k]), ts.dt) : 0); // µg
  const airIn = $derived(ts ? trapz(ts.breath, ts.dt) : 0); // m³
  /** Waktu-waktu saat c(t) = c̄ (teorema nilai rata-rata). */
  const meanHits = $derived.by(() => {
    if (!ts) return [];
    const out: number[] = [];
    for (let k = 1; k < ts.c.length; k++) {
      const a = ts.c[k - 1] - cMean,
        b = ts.c[k] - cMean;
      if (a === 0 || a * b < 0) out.push(ts.t[k - 1] + (ts.dt * Math.abs(a)) / (Math.abs(a) + Math.abs(b)));
    }
    return out;
  });
  const cond = $derived(conditionsAt(hour, BASE_BEARING));

  // ================= Animasi =================
  // Emisi: sapuan barat → timur di atas peta kedalaman terbakar.
  const burnCols = columnIntegrals(burn);
  let sweep = $state<number | null>(null);
  const volSweep = $derived.by(() => {
    if (sweep === null) return burnVol;
    let s = 0;
    for (let i = 0; i < sweep; i++) s += burnCols[i];
    return s;
  });
  // Paparan: jam berjalan 00.00 → 24.00, integral c dt dan dosis terkumpul sampai jam itu.
  let dayPlaying = $state(false);
  let stopAnim: (() => void) | null = null;
  function stopAll() {
    stopAnim?.();
    stopAnim = null;
    sweep = null;
    dayPlaying = false;
  }
  function playSweep() {
    stopAll();
    sweep = 0;
    const nx = burn.nx;
    stopAnim = tween(6000, (f) => (sweep = Math.floor(f * nx)), () => (sweep = null));
  }
  function playDay() {
    stopAll();
    dayPlaying = true;
    // langkah 15 menit supaya peta asap cukup dihitung ulang ±100 kali
    stopAnim = tween(14000, (f) => (hour = Math.round(f * 96) / 4), () => (dayPlaying = false));
  }
  $effect(() => {
    void tab;
    untrack(stopAll);
  });
  $effect(() => () => stopAnim?.());
  /** Indeks sampel 10 menit sampai jam yang tampil. */
  const kNow = $derived(ts ? Math.min(ts.c.length - 1, Math.round(hour / ts.dt)) : 0);
  const intSoFar = $derived(ts ? trapz(ts.c.slice(0, kNow + 1), ts.dt) : 0);
  const doseSoFar = $derived(ts ? trapz(ts.c.slice(0, kNow + 1).map((c, k) => c * ts.breath[k]), ts.dt) : 0);

  const TW = 400,
    TH = 190,
    TP = { l: 44, r: 10, t: 14, b: 30 };
  const tMax = $derived(ts ? Math.max(BAKU_MUTU_24H * 2, ...ts.c) * 1.08 : 1);
  const tx = (t: number) => TP.l + (t / 24) * (TW - TP.l - TP.r);
  const ty = (c: number) => TH - TP.b - (c / tMax) * (TH - TP.t - TP.b);
  const tsPath = $derived(ts ? ts.t.map((t, k) => `${k ? 'L' : 'M'}${tx(t).toFixed(1)},${ty(ts.c[k]).toFixed(1)}`).join('') : '');
  const tsTraps = $derived(
    ts
      ? reportIdx.slice(1).map((k, n) => {
          const k0 = reportIdx[n];
          return `M${tx(ts.t[k0])},${ty(0)}L${tx(ts.t[k0])},${ty(ts.c[k0])}L${tx(ts.t[k])},${ty(ts.c[k])}L${tx(ts.t[k])},${ty(0)}Z`;
        })
      : [],
  );
  /** Luas di bawah kurva dari 00.00 sampai jam di peta (selama animasi). */
  const soFarPath = $derived(
    ts && kNow > 0
      ? `M${tx(0)},${ty(0)}` + ts.t.slice(0, kNow + 1).map((t, k) => `L${tx(t).toFixed(1)},${ty(ts.c[k]).toFixed(1)}`).join('') + `L${tx(ts.t[kNow]).toFixed(1)},${ty(0)}Z`
      : '',
  );
  const tTicks = $derived(niceTicks(tMax));
  function niceTicks(max: number) {
    const step = [50, 100, 200, 250, 500, 1000, 2000].find((s) => max / s <= 5) ?? 5000;
    const out: number[] = [];
    for (let v = 0; v <= max; v += step) out.push(v);
    return out;
  }

  // Gambar 11: profil melintang
  const CW = 400,
    CH = 170,
    CP = { l: 44, r: 10, t: 14, b: 30 };
  const cMaxProf = $derived(prof ? Math.max(1, ...prof.c) * 1.1 : 1);
  const cx = (t: number) => CP.l + ((t + HALF) / (2 * HALF)) * (CW - CP.l - CP.r);
  const cy = (c: number) => CH - CP.b - (c / cMaxProf) * (CH - CP.t - CP.b);
  const profPath = $derived(
    prof
      ? `M${cx(-HALF)},${cy(0)}` + prof.t.map((t, k) => `L${cx(t).toFixed(1)},${cy(prof.c[k]).toFixed(1)}`).join('') + `L${cx(HALF)},${cy(0)}Z`
      : '',
  );
  const profTicks = $derived(niceTicks(cMaxProf));

  // ================= Peta =================
  const mapWind = $derived<Wind>(tab === 'paparan' ? { u: cond.u, bearingDeg: cond.bearingDeg, stab: cond.stab } : wind);
  const mapSrc = $derived(tab === 'paparan' ? src.map((p) => ({ ...p, q: p.q * cond.fire })) : src);
  const plume = $derived(tab === 'emisi' ? null : plumeGrid(mapSrc, mapWind, fire.smokeBBox, 1000));
  const ispuLines = $derived(
    plume
      ? ISPU.slice(2).map((k) => ({ k, rings: contourRings(plume, k.min), area: areaAbove(plume, k.min) }))
      : [],
  );
  const raster = $derived(
    tab === 'emisi'
      ? { grid: burn, color: burnColor, label: tr('kedalaman gambut terbakar', 'burned peat depth') }
      : plume
        ? { grid: plume, color: smokeColor, label: 'PM2.5' }
        : null,
  );
  const annotations = $derived.by<Annotation[]>(() => {
    const out: Annotation[] = burnOutline.map((pts) => ({ kind: 'line', pts, color: '#ff8c42', weight: tab === 'emisi' ? 1.5 : 1, label: tr('Batas lahan terbakar', 'Burned area boundary') }));
    for (const l of ispuLines)
      for (const pts of l.rings) out.push({ kind: 'line', pts, color: l.k.color, weight: 1.6, label: `PM2.5 > ${fmt(l.k.min, 1)} µg/m³ (${l.k.name})` });
    if (tab === 'sebaran' && prof)
      out.push({ kind: 'line', pts: [...prof.ends], color: '#8fb8d0', weight: 2, dash: '6 6', label: tr(`Garis hitung ∫c dy, ${distKm} km dari api`, `∫c dy line, ${distKm} km from the fire`) });
    if (tab === 'paparan') out.push({ kind: 'point', at: receptor.xy, color: '#f2c94c', label: `${receptor.name} · ${hhmm(hour)}` });
    return out;
  });
  const focus = $derived(tab === 'emisi' ? { key: 'emisi', bounds: burnBounds } : { key: 'kota', bounds: initialBounds });

  // ================= Angka untuk penjelasan langkah demi langkah =================
  const burnCells = Math.round(burnArea / (BURN_CELL * BURN_CELL));
  const dCenter = fire.depth(fire.center[0], fire.center[1]);
  /** Contoh "satu sumber": seluruh Q dianggap keluar dari titik tengah api, dihitung di Palangka Raya. */
  const one = $derived.by(() => {
    const pr = places[0];
    const [s, t] = windFrame(fire.center, windDeg).toST(pr.xy[0], pr.xy[1]);
    if (s <= 0) return { name: pr.name, s, t, sy: 0, sz: 0, c: 0, real: concAt(src, wind, pr.xy[0], pr.xy[1]) };
    const sy = sigmaY(stab, s),
      sz = sigmaZEff(stab, s, SZ0);
    const c = (Q / (Math.PI * u * sy * sz)) * Math.exp(-(t * t) / (2 * sy * sy)) * 1e6;
    return { name: pr.name, s, t, sy, sz, c, real: concAt(src, wind, pr.xy[0], pr.xy[1]) };
  });
  const k1 = $derived(ts && reportIdx.length > 1 ? reportIdx[1] : 0);

  const legend = $derived(
    tab === 'emisi'
      ? {
          title: tr('Kedalaman gambut terbakar', 'Burned peat depth'),
          items: [0.05, 0.2, 0.4, 0.6].map((d) => ({ color: rgbaCss(burnColor(d)), label: `${fmt(d * 100)} cm` })),
        }
      : {
          title: tr('PM2.5 (garis = batas ISPU)', 'PM2.5 (lines = ISPU thresholds)'),
          items: ISPU.slice(2).map((k) => ({ color: k.color, label: `${k.name} > ${fmt(k.min, 0)}` })),
        },
  );

  function describe(x: number, y: number) {
    const d = fire.depth(x, y);
    const c = plume ? concAtMap(x, y) : null;
    let html = '';
    if (d > 0) html += tr(`Gambut terbakar sedalam <b>${fmt(d * 100)} cm</b><br>`, `Peat burned <b>${fmt(d * 100)} cm</b> deep<br>`);
    if (c !== null) html += `PM2.5: <b>${fmt(c)} µg/m³</b> · ${ispuOf(c).name}<br>`;
    if (!html) html = tr('<span class="muted">Di luar lahan terbakar</span>', '<span class="muted">Outside the burned area</span>');
    return html;
  }
  const concAtMap = (x: number, y: number) => concAt(mapSrc, mapWind, x, y);
</script>

<main class="view">
  <div class="view-map">
    <FieldMap
      proj={fire.proj}
      source={{ lonLat: FIRE.center, kind: 'fire', label: tr('Kebakaran lahan gambut (simulasi)', 'Peatland fire (simulation)') }}
      places={SMOKE_PLACES}
      {focus}
      {raster}
      {annotations}
      {legend}
      sweep={tab === 'emisi' ? sweep : null}
      {describe}
    />
  </div>

  <aside class="view-aside">
    <div class="view-tabs" role="tablist" aria-label={tr('Pelajaran asap kebakaran', 'Fire smoke lessons')}>
      {#each TABS as s (s.id)}
        <button role="tab" aria-selected={tab === s.id} class:on={tab === s.id} onclick={() => (tab = s.id)}>
          {s.label}
        </button>
      {/each}
    </div>
    <div class="view-content" bind:this={contentEl}>
      <section class="lesson">
        <p class="scenario-note"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>
          <span>
          {#if EN}
          Scenario: a peatland fire in the dry season, between Palangka Raya and Pulang Pisau. A southeasterly wind
          carries the smoke northwest, toward Palangka Raya. We work out three things: how much burned, where the
          smoke goes, and how much of it residents breathe in.
          {:else}
          Skenario: kebakaran lahan gambut di musim kemarau, di antara Palangka Raya dan Pulang Pisau. Angin tenggara
          membawa asap ke barat laut, ke arah Palangka Raya. Kita menghitung tiga hal: berapa yang terbakar, ke mana
          asapnya, dan berapa yang terhirup warga.
          {/if}</span>
        </p>


        <!-- ===================== EMISI ===================== -->
        {#if tab === 'emisi'}
          <h3>{tr('Berapa gambut yang terbakar?', 'How much peat burned?')}</h3>
          {#if EN}
          <p>
            A peatland fire spreads <b>underground</b>, burning the peat layer anywhere from ten to several tens of
            centimeters deep. Satellite images only show how wide it is. To know how much burned, we need the burn
            depth <i>d(x, y)</i> at every point. This depth is measured by comparing the ground height before and after
            the fire (for example with airborne LiDAR).
          </p>
          {:else}
          <p>
            Api di lahan gambut menjalar <b>ke bawah tanah</b>, membakar lapisan gambut sedalam belasan sampai puluhan
            sentimeter. Citra satelit hanya melihat luasnya. Untuk tahu banyaknya, kita perlu kedalaman terbakar
            <i>d(x, y)</i> di tiap titik. Kedalaman ini diukur dengan membandingkan tinggi tanah sebelum dan sesudah
            kebakaran (misalnya dengan LiDAR dari pesawat).
          </p>
          {/if}
          <Formula tex={String.raw`M=\iint_R \rho\,d(x,y)\,dA=\rho\iint_R d(x,y)\,dA`} />
          {#if EN}
          <p class="explain">
            The form is the same as the oil volume (thickness → depth) and the ash (thickness → thickness). The density
            ρ of dry peat is very low, about 0.1 g/cm³ = 100 kg/m³, a tenth of water. Dark red on the map = burned
            deepest.
          </p>
          {:else}
          <p class="explain">
            Bentuknya sama dengan volume minyak (tebal → kedalaman) dan abu (tebal → tebal). Massa jenis gambut kering
            ρ sangat ringan, sekitar 0,1 g/cm³ = 100 kg/m³, sepersepuluh air. Warna merah tua di peta = terbakar paling
            dalam.
          </p>
          {/if}
          <label>
            {tr('Massa jenis gambut ρ:', 'Peat density ρ:')} <b>{rhoPeat} kg/m³</b>
            <input type="range" min="50" max="200" step="5" bind:value={rhoPeat} />
          </label>
          <div class="counter">
            <div class="big"><AnimatedNumber value={(rhoPeat * volSweep) / 1e9} format={(v) => fmt(v, 2)} instant={sweep !== null} /> <small>{tr('juta ton gambut', 'million tonnes of peat')}</small></div>
            <div class="muted">
              {sweep === null
                ? tr(`∬ ρ d dA, ${fmt(burn.v.length)} sel ${BURN_CELL} m`, `∬ ρ d dA, ${fmt(burn.v.length)} cells of ${BURN_CELL} m`)
                : tr(`kolom ${sweep} dari ${burn.nx}, barat → timur`, `column ${sweep} of ${burn.nx}, west → east`)}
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
            <div class="live">
              {#if EN}
              <b>Column {sweep} of {burn.nx}</b> (yellow line on the map)
              <div>Column contribution = ρ · Σⱼ dᵢⱼ · ΔA = <b>{fmt((rhoPeat * burnCols[sweep - 1]) / 1e3)} tonnes</b></div>
              <div>Burned volume so far = <b>{fmt(volSweep / 1e6, 2)} million m³</b></div>
              {:else}
              <b>Kolom {sweep} dari {burn.nx}</b> (garis kuning di peta)
              <div>Sumbangan kolom = ρ · Σⱼ dᵢⱼ · ΔA = <b>{fmt((rhoPeat * burnCols[sweep - 1]) / 1e3)} ton</b></div>
              <div>Volume terbakar sementara = <b>{fmt(volSweep / 1e6, 2)} juta m³</b></div>
              {/if}
            </div>
          {/if}
          <ColumnChart values={burnCols.map((c) => c / BURN_CELL)} shown={sweep} unit="m²" label={tr('Gambar 10', 'Figure 10')} />
          {#if EN}
          <p class="caption">
            <b class="fig">Figure 10 · S(x) chart.</b> Each bar is <b>S(x)</b>: the cross-section area of burned peat
            in one north–south column (depth × cell width, summed), in m². Area under the chart =
            Σ S(xᵢ)·Δx = burned volume. The two "hills" on the chart are the two burn areas on the map.
          </p>
          {:else}
          <p class="caption">
            <b class="fig">Gambar 10 · Grafik S(x).</b> Tiap batang adalah <b>S(x)</b>: luas penampang gambut yang
            terbakar di satu kolom utara–selatan (kedalaman × lebar sel, dijumlahkan), dalam m². Luas di bawah grafik =
            Σ S(xᵢ)·Δx = volume terbakar. Dua "bukit" pada grafik adalah dua area kebakaran di peta.
          </p>
          {/if}
          <div class="calc">
            {#if EN}
            <div>Burned area A = {fmt(burnArea / 1e4)} ha ({fmt(burnArea / 1e6, 1)} km²) ≈ {fmt(burnArea / 1e4 / 0.714)} soccer fields</div>
            <div>∬ d dA = {fmt(burnVol / 1e6, 2)} million m³ ({BURN_CELL} m cells)</div>
            <div>Mean depth d̄ = (∬ d dA) ÷ A = {fmt((burnVol / burnArea) * 100, 1)} cm</div>
            <div class="result">M = {rhoPeat} × {fmt(burnVol / 1e6, 2)} million = <b>{fmt(peatMass / 1e9, 2)} million tonnes</b> of peat</div>
            {:else}
            <div>Luas terbakar A = {fmt(burnArea / 1e4)} ha ({fmt(burnArea / 1e6, 1)} km²) ≈ {fmt(burnArea / 1e4 / 0.714)} lapangan sepak bola</div>
            <div>∬ d dA = {fmt(burnVol / 1e6, 2)} juta m³ (sel {BURN_CELL} m)</div>
            <div>Kedalaman rata-rata d̄ = (∬ d dA) ÷ A = {fmt((burnVol / burnArea) * 100, 1)} cm</div>
            <div class="result">M = {rhoPeat} × {fmt(burnVol / 1e6, 2)} juta = <b>{fmt(peatMass / 1e9, 2)} juta ton</b> gambut</div>
            {/if}
          </div>

          <h4>{tr('Dari massa ke emisi', 'From mass to emissions')}</h4>
          {#if EN}
          <p class="explain">
            Every kilogram of burned peat releases a certain amount of gas and particles, called the <b>emission
            factor</b> (EF). It is a constant, so it can be pulled out of the integral just like ρ:
          </p>
          {:else}
          <p class="explain">
            Setiap kilogram gambut yang terbakar melepas gas dan partikel dalam jumlah tertentu, disebut <b>faktor
            emisi</b> (EF). Ini konstanta, jadi boleh dikeluarkan dari integral seperti ρ:
          </p>
          {/if}
          <Formula tex={String.raw`E=\iint_R \text{EF}\cdot\rho\,d\,dA=\text{EF}\cdot M`} />
          <label>
            {tr('Faktor emisi PM2.5:', 'PM2.5 emission factor:')} <b>{efPm} g/kg</b>
            <input type="range" min="5" max="30" step="1" bind:value={efPm} />
          </label>
          <table>
            <tbody>
              {#if EN}
              <tr><td>Carbon lost (±{fmt(CARBON_FRAC * 100)} % of mass)</td><td class="num">{fmt((peatMass * CARBON_FRAC) / 1e9, 2)} million tonnes C</td></tr>
              <tr><td>CO₂ (EF ≈ {fmt(EF_CO2)} g/kg)</td><td class="num">{fmt((peatMass * EF_CO2) / 1e12, 2)} million tonnes</td></tr>
              <tr class="hl"><td>PM2.5, fine smoke particles (EF {efPm} g/kg)</td><td class="num">{fmt(pmTon)} tonnes</td></tr>
              {:else}
              <tr><td>Karbon yang hilang (±{fmt(CARBON_FRAC * 100)} % massa)</td><td class="num">{fmt((peatMass * CARBON_FRAC) / 1e9, 2)} juta ton C</td></tr>
              <tr><td>CO₂ (EF ≈ {fmt(EF_CO2)} g/kg)</td><td class="num">{fmt((peatMass * EF_CO2) / 1e12, 2)} juta ton</td></tr>
              <tr class="hl"><td>PM2.5, partikel halus asap (EF {efPm} g/kg)</td><td class="num">{fmt(pmTon)} ton</td></tr>
              {/if}
            </tbody>
          </table>

          <h4>{tr('Laju emisi untuk model asap', 'Emission rate for the smoke model')}</h4>
          {#if EN}
          <p class="explain">
            Peat smolders slowly for weeks. If this land burns out in T days, the average rate is:
          </p>
          {:else}
          <p class="explain">
            Gambut membara pelan berminggu-minggu. Kalau lahan ini habis terbakar dalam T hari, laju rata-ratanya:
          </p>
          {/if}
          <label>
            {tr('Lama terbakar T:', 'Burn duration T:')} <b>{days} {tr('hari', 'days')}</b>
            <input type="range" min="20" max="120" step="5" bind:value={days} />
          </label>
          <Formula
            tex={EN
              ? String.raw`Q=\frac{E}{T}=\frac{${texNum(pmTon)}\ \text{t}}{${days}\times 86{,}400\ \text{s}}=${texNum(Q)}\ \text{g/s}`
              : String.raw`Q=\frac{E}{T}=\frac{${texNum(pmTon)}\ \text{ton}}{${days}\times 86{.}400\ \text{s}}=${texNum(Q)}\ \text{g/s}`}
          />
          {#if EN}
          <p class="insight">
            This Q is the number used in the "Smoke spread" and "Daily exposure" tabs. Try changing ρ, EF, or T here,
            then open another tab: the smoke thins or thickens with it. The biggest uncertainty is in the depth and EF.
            In the literature, the PM2.5 EF of peat ranges from about 5–30 g/kg.
          </p>
          {:else}
          <p class="insight">
            Angka Q inilah yang dipakai di tab "Sebaran asap" dan "Paparan harian". Coba ubah ρ, EF, atau T di sini, lalu
            buka tab lain: asapnya ikut menipis atau menebal. Ketidakpastian terbesar ada di kedalaman dan EF. EF PM2.5
            gambut di literatur berkisar sekitar 5–30 g/kg.
          </p>
          {/if}

          <StepGuide>
            {#snippet ringkas()}
              {#if EN}
              <li><b>Measure the burn depth</b> d(x, y) at every point, for example from LiDAR before and after the fire.</li>
              <li><b>Burned volume = ∬ d dA.</b> The map is cut into {fmt(burnCells)} burned cells of {BURN_CELL} m (1 ha): {fmt(burnVol / 1e6, 2)} million m³.</li>
              <li><b>Mass = ρ × volume:</b> {rhoPeat} × {fmt(burnVol / 1e6, 2)} million = {fmt(peatMass / 1e9, 2)} million tonnes of peat.</li>
              <li><b>Emissions = EF × mass:</b> {efPm} g/kg × {fmt(peatMass / 1e9, 2)} million tonnes = {fmt(pmTon)} tonnes of PM2.5.</li>
              <li><b>Rate = emissions ÷ time:</b> divided by {days} days gives Q = {fmt(Q)} g/s. The smoke model uses this number.</li>
              {:else}
              <li><b>Ukur kedalaman terbakar</b> d(x, y) di tiap titik, misalnya dari LiDAR sebelum dan sesudah kebakaran.</li>
              <li><b>Volume terbakar = ∬ d dA.</b> Peta dipotong jadi {fmt(burnCells)} sel {BURN_CELL} m (1 ha) yang terbakar: {fmt(burnVol / 1e6, 2)} juta m³.</li>
              <li><b>Massa = ρ × volume:</b> {rhoPeat} × {fmt(burnVol / 1e6, 2)} juta = {fmt(peatMass / 1e9, 2)} juta ton gambut.</li>
              <li><b>Emisi = EF × massa:</b> {efPm} g/kg × {fmt(peatMass / 1e9, 2)} juta ton = {fmt(pmTon)} ton PM2.5.</li>
              <li><b>Laju = emisi ÷ waktu:</b> dibagi {days} hari menjadi Q = {fmt(Q)} g/s. Angka ini dipakai model asap.</li>
              {/if}
            {/snippet}
            {#snippet detail()}
              {#if EN}
              <li>
                <b>Step 1 · What we know and what we want</b>
                We know the burn depth d(x, y) in meters, the density ρ (kg/m³), and the emission factor EF (g/kg). We want
                the peat mass M, the PM2.5 emissions E, and the rate Q. Units: m × m² × kg/m³ = kg.
              </li>
              <li>
                <b>Step 2 · One cell as an example</b>
                A {BURN_CELL} m × {BURN_CELL} m cell = {fmt(BURN_CELL * BURN_CELL)} m² = 1 ha. At the main fire spot the peat
                burned {fmt(dCenter * 100)} cm deep:
                <span class="num-line">
                  volume = {fmt(dCenter, 2)} m × {fmt(BURN_CELL * BURN_CELL)} m² = {fmt(dCenter * BURN_CELL * BURN_CELL)} m³<br />
                  mass = {rhoPeat} × {fmt(dCenter * BURN_CELL * BURN_CELL)} = {fmt((rhoPeat * dCenter * BURN_CELL * BURN_CELL) / 1000)} tonnes
                </span>
              </li>
              <li>
                <b>Step 3 · Riemann sum over all cells</b>
                <Formula tex={String.raw`\iint_R d\,dA\approx\sum_{i=1}^{${texNum(burnCells)}} d_i\,\Delta A=${texNum(burnVol / 1e6, 2)}\ \text{million m}^3`} />
                The ▶ Animate the integral button adds it up column by column, from west to east. The sum of each column
                is one bar in <b>Figure 10</b>.
              </li>
              <li>
                <b>Step 4 · Mean depth (mean value of an integral)</b>
                <Formula tex={String.raw`\bar d=\frac1A\iint_R d\,dA=\frac{${texNum(burnVol / 1e6, 2)}\times10^6\ \text{m}^3}{${texNum(burnArea / 1e6, 1)}\times10^6\ \text{m}^2}=${texNum((burnVol / burnArea) * 100, 1)}\ \text{cm}`} />
                If the whole area had burned evenly {fmt((burnVol / burnArea) * 100, 1)} cm deep, the volume would be the same.
              </li>
              <li>
                <b>Step 5 · Constants come out of the integral</b>
                ρ and EF are assumed to be the same everywhere:
                <Formula tex={String.raw`E=\iint_R \text{EF}\,\rho\,d\,dA=\text{EF}\cdot\rho\iint_R d\,dA=${efPm}\ \tfrac{\text{g}}{\text{kg}}\times${texNum(peatMass / 1e9, 2)}\times10^9\ \text{kg}=${texNum(pmTon)}\ \text{t}`} />
                (g ÷ 10⁶ = tonnes.)
              </li>
              <li>
                <b>Step 6 · From total to rate</b>
                T = {days} days = {days} × 86,400 s = {fmt(days * 86400)} s:
                <Formula tex={String.raw`Q=\frac{E}{T}=\frac{${texNum(pmTon)}\times10^6\ \text{g}}{${texNum(days * 86400)}\ \text{s}}=${texNum(Q)}\ \text{g/s}`} />
                This is the average rate. A real peat fire is bigger during the day (see the Daily exposure tab).
              </li>
              {:else}
              <li>
                <b>Langkah 1 · Yang diketahui dan ditanya</b>
                Diketahui kedalaman terbakar d(x, y) dalam meter, massa jenis ρ (kg/m³), dan faktor emisi EF (g/kg). Ditanya
                massa gambut M, emisi PM2.5 E, dan laju Q. Satuan: m × m² × kg/m³ = kg.
              </li>
              <li>
                <b>Langkah 2 · Satu sel sebagai contoh</b>
                Sel {BURN_CELL} m × {BURN_CELL} m = {fmt(BURN_CELL * BURN_CELL)} m² = 1 ha. Di titik api utama gambut terbakar
                sedalam {fmt(dCenter * 100)} cm:
                <span class="num-line">
                  volume = {fmt(dCenter, 2)} m × {fmt(BURN_CELL * BURN_CELL)} m² = {fmt(dCenter * BURN_CELL * BURN_CELL)} m³<br />
                  massa = {rhoPeat} × {fmt(dCenter * BURN_CELL * BURN_CELL)} = {fmt((rhoPeat * dCenter * BURN_CELL * BURN_CELL) / 1000)} ton
                </span>
              </li>
              <li>
                <b>Langkah 3 · Jumlah Riemann semua sel</b>
                <Formula tex={String.raw`\iint_R d\,dA\approx\sum_{i=1}^{${texNum(burnCells)}} d_i\,\Delta A=${texNum(burnVol / 1e6, 2)}\ \text{juta m}^3`} />
                Tombol ▶ Animasikan integral menjumlahkannya kolom demi kolom, dari barat ke timur. Jumlah tiap kolom
                adalah satu batang di <b>Gambar 10</b>.
              </li>
              <li>
                <b>Langkah 4 · Kedalaman rata-rata (nilai rata-rata integral)</b>
                <Formula tex={String.raw`\bar d=\frac1A\iint_R d\,dA=\frac{${texNum(burnVol / 1e6, 2)}\times10^6\ \text{m}^3}{${texNum(burnArea / 1e6, 1)}\times10^6\ \text{m}^2}=${texNum((burnVol / burnArea) * 100, 1)}\ \text{cm}`} />
                Kalau seluruh lahan terbakar rata sedalam {fmt((burnVol / burnArea) * 100, 1)} cm, volumenya sama.
              </li>
              <li>
                <b>Langkah 5 · Konstanta keluar dari integral</b>
                ρ dan EF dianggap sama di semua tempat:
                <Formula tex={String.raw`E=\iint_R \text{EF}\,\rho\,d\,dA=\text{EF}\cdot\rho\iint_R d\,dA=${efPm}\ \tfrac{\text{g}}{\text{kg}}\times${texNum(peatMass / 1e9, 2)}\times10^9\ \text{kg}=${texNum(pmTon)}\ \text{ton}`} />
                (g ÷ 10⁶ = ton.)
              </li>
              <li>
                <b>Langkah 6 · Dari total ke laju</b>
                T = {days} hari = {days} × 86.400 s = {fmt(days * 86400)} s:
                <Formula tex={String.raw`Q=\frac{E}{T}=\frac{${texNum(pmTon)}\times10^6\ \text{g}}{${texNum(days * 86400)}\ \text{s}}=${texNum(Q)}\ \text{g/s}`} />
                Ini laju rata-rata. Api gambut sebenarnya lebih besar siang hari (lihat tab Paparan harian).
              </li>
              {/if}
            {/snippet}
          </StepGuide>
        {/if}

        <!-- ===================== SEBARAN ===================== -->
        {#if tab === 'sebaran' && prof}
          <h3>{tr('Ke mana asapnya pergi?', 'Where does the smoke go?')}</h3>
          {#if EN}
          <p>
            Smoke is carried by the wind while spreading sideways and upward. The most widely used model is the
            <b>Gaussian plume</b>: at each distance <i>x</i> from the fire, the crosswind concentration is bell-shaped (a
            Gaussian curve). For a single source at ground level:
          </p>
          {:else}
          <p>
            Asap terbawa angin sambil melebar ke samping dan ke atas. Model yang paling banyak dipakai adalah
            <b>Gaussian plume</b>: di tiap jarak <i>x</i> dari api, konsentrasi melintang berbentuk lonceng (kurva
            Gauss). Untuk satu sumber di permukaan tanah:
          </p>
          {/if}
          <Formula tex={String.raw`c(x,y)=\frac{Q}{\pi\,u\,\sigma_y\sigma_z}\,e^{-y^2/(2\sigma_y^2)}`} />
          {#if EN}
          <p class="explain">
            <i>u</i> = wind speed. σ<sub>y</sub> and σ<sub>z</sub> = the width of the bell sideways and upward. Both
            grow with distance <i>x</i>, and they are larger when the air is turbulent (hot midday) than when it is calm
            (night). The burned land is split into {src.length} small 1 km × 1 km sources, and their smoke is added up.
            This is also an integral, namely <b>superposition</b>.
          </p>
          {:else}
          <p class="explain">
            <i>u</i> = kecepatan angin. σ<sub>y</sub> dan σ<sub>z</sub> = lebar lonceng ke samping dan ke atas. Keduanya
            membesar dengan jarak <i>x</i>, dan makin besar kalau udara bergolak (siang terik) dibanding tenang (malam).
            Lahan terbakar dipecah menjadi {src.length} sumber kecil 1 km × 1 km, lalu asapnya dijumlahkan. Ini juga
            sebuah integral, yaitu <b>superposisi</b>.
          </p>
          {/if}
          <label>
            {tr('Kecepatan angin u:', 'Wind speed u:')} <b>{fmt(u, 1)} m/s</b> ({fmt(u * 3.6, 0)} {tr('km/jam', 'km/h')})
            <input type="range" min="1" max="8" step="0.5" bind:value={u} />
          </label>
          <label>
            {tr('Arah angin bertiup:', 'Wind blowing:')} <b>{tr('ke', 'toward')} {dirName(windDeg)}</b> ({((windDeg % 360) + 360) % 360}°)
            <input type="range" min="280" max="380" step="5" bind:value={windDeg} />
          </label>
          <div class="row">
            {tr('Kestabilan udara:', 'Atmospheric stability:')}
            <select bind:value={stab}>
              {#each Object.entries(STABILITY) as [k, s] (k)}<option value={k}>{s.name}</option>{/each}
            </select>
          </div>

          <table>
            <thead><tr><th>{tr('Kota', 'Town')}</th><th class="num">PM2.5 (µg/m³)</th><th>{tr('Kategori ISPU', 'ISPU category')}</th></tr></thead>
            <tbody>
              {#each places as p (p.name)}
                {@const c = concAt(src, wind, p.xy[0], p.xy[1])}
                {@const k = ispuOf(c)}
                <tr>
                  <td>{p.name}</td>
                  <td class="num">{fmt(c)}</td>
                  <td><span class="dot" style:background={k.color}></span>{k.name}</td>
                </tr>
              {/each}
            </tbody>
          </table>
          {#if EN}
          <p class="muted small">
            Area {ispuLines.map((l) => `${l.k.name.toLowerCase()}: ${fmt(l.area / 1e6)} km²`).join(' · ')}
            (∬ 1[c &gt; threshold] dA, 1 km cells).
          </p>
          {:else}
          <p class="muted small">
            Luas wilayah {ispuLines.map((l) => `${l.k.name.toLowerCase()}: ${fmt(l.area / 1e6)} km²`).join(' · ')}
            (∬ 1[c &gt; batas] dA, sel 1 km).
          </p>
          {/if}

          <h4>{tr('Integral Gauss: seluruh asap di satu garis melintang', 'The Gaussian integral: all the smoke on one crosswind line')}</h4>
          {#if EN}
          <p class="explain">
            The dashed blue line on the map cuts across the smoke {distKm} km from the fire. Add up the concentration
            along that line:
          </p>
          {:else}
          <p class="explain">
            Garis putus-putus biru di peta memotong asap {distKm} km dari api. Jumlahkan konsentrasi di sepanjang garis
            itu:
          </p>
          {/if}
          <label>
            {tr('Jarak garis dari api:', 'Line distance from the fire:')} <b>{distKm} km</b>
            <input type="range" min="5" max="90" step="1" bind:value={distKm} />
          </label>
          <svg viewBox="0 0 {CW} {CH}" class="chart" role="img" aria-label={tr('Gambar 11', 'Figure 11')}>
            {#each profTicks as v (v)}
              <line x1={CP.l} x2={CW - CP.r} y1={cy(v)} y2={cy(v)} class="gridline" />
              <text x={CP.l - 4} y={cy(v) + 3} text-anchor="end">{fmt(v)}</text>
            {/each}
            <path d={profPath} fill="#d8cdb8" fill-opacity="0.45" stroke="#e9dcc2" stroke-width="1.4" />
            <line x1={CP.l} x2={CW - CP.r} y1={cy(0)} y2={cy(0)} class="axis" />
            <text x={CP.l} y={CH - 14}>{tr('−40 km (kiri)', '−40 km (left)')}</text>
            <text x={cx(0)} y={CH - 14} text-anchor="middle">{tr('sumbu angin', 'wind axis')}</text>
            <text x={CW - CP.r} y={CH - 14} text-anchor="end">{tr('+40 km (kanan)', '+40 km (right)')}</text>
            <text x={4} y={10}>µg/m³</text>
          </svg>
          {#if EN}
          <p class="caption">
            <b class="fig">Figure 11 · PM2.5 concentration along the calculation line.</b> Area under the curve =
            ∫ c dy. It is bell-shaped, or a combination of several bells from different sources.
          </p>
          <p class="explain">
            The key is the famous Gaussian integral, <Formula display={false} tex={String.raw`\int_{-\infty}^{\infty}e^{-s^2}ds=\sqrt\pi`} />.
            With the substitution <Formula display={false} tex={String.raw`s=y/(\sigma\sqrt2)`} />:
          </p>
          {:else}
          <p class="caption">
            <b class="fig">Gambar 11 · Konsentrasi PM2.5 sepanjang garis hitung.</b> Luas di bawah kurva =
            ∫ c dy. Bentuknya lonceng, atau gabungan beberapa lonceng dari sumber yang berbeda.
          </p>
          <p class="explain">
            Kuncinya adalah integral Gauss yang terkenal, <Formula display={false} tex={String.raw`\int_{-\infty}^{\infty}e^{-s^2}ds=\sqrt\pi`} />.
            Dengan substitusi <Formula display={false} tex={String.raw`s=y/(\sigma\sqrt2)`} />:
          </p>
          {/if}
          <Formula
            tex={String.raw`\int_{-\infty}^{\infty}e^{-y^2/(2\sigma_y^2)}dy=\sigma_y\sqrt{2\pi}\;\Longrightarrow\;\int_{-\infty}^{\infty}c\,dy=\frac{Q}{\pi u\sigma_y\sigma_z}\cdot\sigma_y\sqrt{2\pi}=\frac{Q}{u\,\sigma_z}\sqrt{\frac2\pi}`}
          />
          {#if EN}
          <p class="explain">
            σ<sub>y</sub> <b>cancels out</b>: however wide the smoke spreads sideways, its crosswind total stays the same.
            The smoke doesn't disappear, it just gets spread out.
          </p>
          {:else}
          <p class="explain">
            σ<sub>y</sub> <b>saling coret</b>: selebar apa pun asap menyebar ke samping, jumlah melintangnya tetap.
            Asap tidak hilang, hanya diratakan.
          </p>
          {/if}
          <table>
            <tbody>
              <tr><td>{tr('Numerik: trapesium tiap 100 m sepanjang 80 km', 'Numerical: trapezoids every 100 m over 80 km')}</td><td class="num">{fmtSig(prof.integral / 1e6, 4)} g/m²</td></tr>
              <tr><td>{tr('Rumus: Σ qᵢ·√(2/π)/(u·σz,ᵢ)', 'Formula: Σ qᵢ·√(2/π)/(u·σz,ᵢ)')}</td><td class="num">{fmtSig(cyAnalytic / 1e6, 4)} g/m²</td></tr>
              <tr>
                <td>{tr('Selisih', 'Difference')}</td>
                <td class="num">
                  {#if Math.abs(prof.integral - cyAnalytic) / cyAnalytic < 1e-4}{tr('< 0,01 %', '< 0.01 %')}{:else}{fmt((Math.abs(prof.integral - cyAnalytic) / cyAnalytic) * 100, 2)} %{/if}
                </td>
              </tr>
            </tbody>
          </table>

          <h4>{tr('Bonus: hukum kekekalan massa', 'Bonus: conservation of mass')}</h4>
          {#if EN}
          <p class="explain">
            Smoke also spreads upward: the factor <Formula display={false} tex={String.raw`e^{-z^2/(2\sigma_z^2)}`} />, and
            <Formula display={false} tex={String.raw`\int_0^\infty e^{-z^2/(2\sigma_z^2)}dz=\sigma_z\sqrt{\pi/2}`} />.
            The smoke flux passing through the whole vertical plane at any distance:
          </p>
          {:else}
          <p class="explain">
            Asap juga menyebar ke atas: faktor <Formula display={false} tex={String.raw`e^{-z^2/(2\sigma_z^2)}`} />, dan
            <Formula display={false} tex={String.raw`\int_0^\infty e^{-z^2/(2\sigma_z^2)}dz=\sigma_z\sqrt{\pi/2}`} />.
            Fluks asap yang menembus seluruh bidang tegak di jarak mana pun:
          </p>
          {/if}
          <Formula
            tex={String.raw`\int_{-\infty}^{\infty}\!\int_0^{\infty}u\,c\,dz\,dy=u\cdot\frac{Q}{\pi u\sigma_y\sigma_z}\cdot\sigma_y\sqrt{2\pi}\cdot\sigma_z\sqrt{\tfrac{\pi}{2}}=Q`}
          />
          {#if EN}
          <p class="insight">
            All the σ and u cancel out, and only <b>Q</b> is left: the smoke passing by each second equals the smoke the
            fire releases each second. This model passes the conservation of mass test. That is a good way to check any
            model.
            {#if stab === 'E' || stab === 'F'}
              At night σ<sub>z</sub> is small (the smoke is trapped near the ground, here {fmt(sigmaZEff(stab, distKm * 1000, 150))} m),
              so the concentration on the ground is much denser.
            {/if}
          </p>
          {:else}
          <p class="insight">
            Semua σ dan u saling coret, dan yang tersisa hanya <b>Q</b>: asap yang lewat tiap detik sama dengan asap yang
            dikeluarkan api tiap detik. Model ini lolos uji kekekalan massa. Ini cara yang baik untuk memeriksa model
            apa pun.
            {#if stab === 'E' || stab === 'F'}
              Malam hari σ<sub>z</sub> kecil (asap tertahan dekat tanah, di sini {fmt(sigmaZEff(stab, distKm * 1000, 150))} m),
              jadi konsentrasi di darat jauh lebih pekat.
            {/if}
          </p>
          {/if}

          <StepGuide>
            {#snippet ringkas()}
              {#if EN}
              <li><b>One source forms a Gaussian bell</b> that widens downwind (the c(x, y) formula above).</li>
              <li><b>The land is split into {src.length} sources</b> of 1 km × 1 km. The smoke at a point = the sum of the smoke from all sources (superposition).</li>
              <li><b>The concentration in a town</b> is found by plugging in the downwind distance and the sideways distance. {one.name}: {fmt(one.real)} µg/m³.</li>
              <li><b>The ISPU category</b> follows from that number, and the area of each category = ∬ 1[c &gt; threshold] dA.</li>
              <li><b>Add up along a crosswind line:</b> ∫ c dy. The numerical method and the Gaussian formula give the same number.</li>
              <li><b>σ<sub>y</sub> cancels out</b>, and the total flux = Q: the smoke doesn't disappear, it just spreads.</li>
              {:else}
              <li><b>Satu sumber membentuk lonceng Gauss</b> yang melebar searah angin (rumus c(x, y) di atas).</li>
              <li><b>Lahan dipecah jadi {src.length} sumber</b> 1 km × 1 km. Asap di satu titik = jumlah asap dari semua sumber (superposisi).</li>
              <li><b>Konsentrasi di kota</b> dihitung dengan memasukkan jarak searah angin dan jarak ke samping. {one.name}: {fmt(one.real)} µg/m³.</li>
              <li><b>Kategori ISPU</b> dari angka itu, dan luas wilayah tiap kategori = ∬ 1[c &gt; batas] dA.</li>
              <li><b>Jumlahkan sepanjang garis melintang:</b> ∫ c dy. Numerik dan rumus Gauss memberi angka yang sama.</li>
              <li><b>σ<sub>y</sub> saling coret</b>, dan fluks total = Q: asap tidak hilang, hanya menyebar.</li>
              {/if}
            {/snippet}
            {#snippet detail()}
              {#if EN}
              <li>
                <b>Step 1 · Rotate the axes to follow the wind</b>
                To keep the formula simple, measure distance from the fire with two new axes: <i>x</i> downwind (toward {dirName(windDeg)})
                and <i>y</i> perpendicular to the right. {one.name} is at x = {fmt(one.s / 1000, 1)} km, y = {fmt(one.t / 1000, 1)} km.
              </li>
              <li>
                <b>Step 2 · Width of the bell at that distance</b>
                σ<sub>y</sub> and σ<sub>z</sub> are read from empirical formulas (Briggs) for stability class {stab}:
                {#if one.s > 0}
                  <span class="num-line">σy({fmt(one.s / 1000, 1)} km) = {fmt(one.sy)} m · σz = {fmt(one.sz)} m</span>
                {:else}
                  <span class="num-line">{one.name} is upwind (x ≤ 0), so it gets no smoke.</span>
                {/if}
              </li>
              {#if one.s > 0}
                <li>
                  <b>Step 3 · Plug into the formula, treating it as one source</b>
                  Suppose all of Q = {fmt(Q)} g/s came out of a single point in the middle of the fire:
                  <Formula tex={String.raw`c=\frac{${texNum(Q)}}{\pi\times${texNum(u, 1)}\times${texNum(one.sy)}\times${texNum(one.sz)}}\,e^{-(${texNum(one.t)})^2/(2\cdot${texNum(one.sy)}^2)}\times10^6=${texNum(one.c)}\ \mu\text{g/m}^3`} />
                  (× 10⁶ converts g/m³ to µg/m³.)
                </li>
              {/if}
              <li>
                <b>Step {one.s > 0 ? 4 : 3} · Superposition: add up all the sources</b>
                <Formula tex={String.raw`c(x,y)=\sum_{i=1}^{${src.length}} c_i(x,y)`} />
                Result of {src.length} sources at {one.name}: <b>{fmt(one.real)} µg/m³</b>. It differs from the single point because
                the fire is spread over several km, so some sources are closer to or farther from the wind axis.
              </li>
              <li>
                <b>Step {one.s > 0 ? 5 : 4} · Crosswind integral, numerically</b>
                Take a point every 100 m along 80 km of the blue line, then use trapezoids:
                <Formula tex={String.raw`\int c\,dy\approx\Delta y\Big[\tfrac{c_0}{2}+c_1+\dots+c_{n-1}+\tfrac{c_n}{2}\Big]=${texNum(prof.integral / 1e6, 2)}\ \text{g/m}^2`} />
              </li>
              <li>
                <b>Step {one.s > 0 ? 6 : 5} · Crosswind integral, by formula</b>
                Substitute <Formula display={false} tex={String.raw`s=y/(\sigma_y\sqrt2)`} />, so <Formula display={false} tex={String.raw`dy=\sigma_y\sqrt2\,ds`} />:
                <Formula tex={String.raw`\int_{-\infty}^{\infty}e^{-y^2/(2\sigma_y^2)}dy=\sigma_y\sqrt2\int_{-\infty}^{\infty}e^{-s^2}ds=\sigma_y\sqrt{2\pi}`} />
                Summed over all sources: {fmtSig(cyAnalytic / 1e6, 4)} g/m². The same as the numerical result.
              </li>
              <li>
                <b>Step {one.s > 0 ? 7 : 6} · Conservation of mass as a check</b>
                Multiply by u and also integrate upward (∫ e<sup>−z²/2σz²</sup> dz = σ<sub>z</sub>√(π/2)). All the σ and
                u cancel out, leaving Q = {fmt(Q)} g/s. A correct model must pass this test.
              </li>
              {:else}
              <li>
                <b>Langkah 1 · Putar sumbu searah angin</b>
                Supaya rumusnya sederhana, ukur jarak dari api dengan dua sumbu baru: <i>x</i> searah angin (ke {dirName(windDeg)})
                dan <i>y</i> tegak lurus ke kanan. {one.name} ada di x = {fmt(one.s / 1000, 1)} km, y = {fmt(one.t / 1000, 1)} km.
              </li>
              <li>
                <b>Langkah 2 · Lebar lonceng di jarak itu</b>
                σ<sub>y</sub> dan σ<sub>z</sub> dibaca dari rumus empiris (Briggs) untuk kestabilan {stab}:
                {#if one.s > 0}
                  <span class="num-line">σy({fmt(one.s / 1000, 1)} km) = {fmt(one.sy)} m · σz = {fmt(one.sz)} m</span>
                {:else}
                  <span class="num-line">{one.name} ada di hulu (x ≤ 0), jadi tidak terkena asap.</span>
                {/if}
              </li>
              {#if one.s > 0}
                <li>
                  <b>Langkah 3 · Masukkan ke rumus, anggap satu sumber</b>
                  Seandainya seluruh Q = {fmt(Q)} g/s keluar dari satu titik di tengah api:
                  <Formula tex={String.raw`c=\frac{${texNum(Q)}}{\pi\times${texNum(u, 1)}\times${texNum(one.sy)}\times${texNum(one.sz)}}\,e^{-(${texNum(one.t)})^2/(2\cdot${texNum(one.sy)}^2)}\times10^6=${texNum(one.c)}\ \mu\text{g/m}^3`} />
                  (× 10⁶ untuk mengubah g/m³ ke µg/m³.)
                </li>
              {/if}
              <li>
                <b>Langkah {one.s > 0 ? 4 : 3} · Superposisi: jumlahkan semua sumber</b>
                <Formula tex={String.raw`c(x,y)=\sum_{i=1}^{${src.length}} c_i(x,y)`} />
                Hasil {src.length} sumber di {one.name}: <b>{fmt(one.real)} µg/m³</b>. Bedanya dari satu titik terjadi karena
                api tersebar beberapa km, sehingga sebagian sumber lebih dekat atau lebih jauh dari sumbu angin.
              </li>
              <li>
                <b>Langkah {one.s > 0 ? 5 : 4} · Integral melintang secara numerik</b>
                Ambil titik tiap 100 m sepanjang 80 km di garis biru, lalu pakai trapesium:
                <Formula tex={String.raw`\int c\,dy\approx\Delta y\Big[\tfrac{c_0}{2}+c_1+\dots+c_{n-1}+\tfrac{c_n}{2}\Big]=${texNum(prof.integral / 1e6, 2)}\ \text{g/m}^2`} />
              </li>
              <li>
                <b>Langkah {one.s > 0 ? 6 : 5} · Integral melintang dengan rumus</b>
                Substitusi <Formula display={false} tex={String.raw`s=y/(\sigma_y\sqrt2)`} />, jadi <Formula display={false} tex={String.raw`dy=\sigma_y\sqrt2\,ds`} />:
                <Formula tex={String.raw`\int_{-\infty}^{\infty}e^{-y^2/(2\sigma_y^2)}dy=\sigma_y\sqrt2\int_{-\infty}^{\infty}e^{-s^2}ds=\sigma_y\sqrt{2\pi}`} />
                Dijumlahkan untuk semua sumber: {fmtSig(cyAnalytic / 1e6, 4)} g/m². Sama dengan hasil numerik.
              </li>
              <li>
                <b>Langkah {one.s > 0 ? 7 : 6} · Kekekalan massa sebagai pemeriksaan</b>
                Kalikan dengan u dan integralkan juga ke atas (∫ e<sup>−z²/2σz²</sup> dz = σ<sub>z</sub>√(π/2)). Semua σ dan
                u saling coret, sisanya Q = {fmt(Q)} g/s. Model yang benar harus lolos uji ini.
              </li>
              {/if}
            {/snippet}
          </StepGuide>
        {/if}

        <!-- ===================== PAPARAN ===================== -->
        {#if tab === 'paparan' && ts}
          <h3>{tr('Seberapa buruk udara dalam sehari?', 'How bad is the air over a day?')}</h3>
          {#if EN}
          <p>
            The weather changes throughout the day. At midday the air is turbulent, so the smoke rises and thins out. At
            night and in the morning the air is calm, so the smoke is trapped near the ground. The wind direction swings
            too. The concentration in a town becomes a function of time <i>c(t)</i>. Indonesia's air quality standard and
            ISPU use the <b>24-hour average</b>:
          </p>
          {:else}
          <p>
            Sepanjang hari cuaca berubah. Siang hari udara bergolak sehingga asap naik dan encer. Malam dan pagi hari
            udara tenang sehingga asap tertahan dekat tanah. Arah angin juga berayun. Konsentrasi di satu kota menjadi
            fungsi waktu <i>c(t)</i>. Baku mutu dan ISPU memakai <b>rata-rata 24 jam</b>:
          </p>
          {/if}
          <Formula
            tex={EN
              ? String.raw`\bar c=\frac{1}{24\ \text{h}}\int_0^{24} c(t)\,dt`
              : String.raw`\bar c=\frac{1}{24\ \text{jam}}\int_0^{24} c(t)\,dt`}
          />
          <div class="row">
            {tr('Kota:', 'Town:')}
            <select bind:value={placeIdx}>
              {#each places as p, i (p.name)}<option value={i}>{p.name}</option>{/each}
            </select>
          </div>
          <label>
            {#if EN}
            Time on the map: <b>{hhmm(hour)}</b> · stability {cond.stab}, wind {fmt(cond.u, 1)} m/s toward {dirName(cond.bearingDeg)}
            {:else}
            Jam di peta: <b>{hhmm(hour)}</b> · kestabilan {cond.stab}, angin {fmt(cond.u, 1)} m/s ke {dirName(cond.bearingDeg)}
            {/if}
            <input type="range" min="0" max="24" step="0.25" bind:value={hour} oninput={() => dayPlaying && stopAll()} />
          </label>
          <div class="controls">
            {#if dayPlaying}
              <button onclick={stopAll}>{tr('Berhenti', 'Stop')}</button>
            {:else}
              <button class="primary" onclick={playDay}>{tr('▶ Putar 24 jam', '▶ Play 24 hours')}</button>
            {/if}
          </div>
          {#if dayPlaying}
            <div class="live">
              {#if EN}
              <b>At {hhmm(hour)}</b> · PM2.5 in {receptor.name} now {fmt(ts.c[kNow])} µg/m³
              <div>Accumulated area ∫₀ᵗ c dt = <b>{fmt(intSoFar)} µg·h/m³</b> (yellow area in Figure 12)</div>
              <div>Dose inhaled so far = <b>{fmt(doseSoFar)} µg</b></div>
              {:else}
              <b>Pukul {hhmm(hour)}</b> · PM2.5 di {receptor.name} sekarang {fmt(ts.c[kNow])} µg/m³
              <div>Luas terkumpul ∫₀ᵗ c dt = <b>{fmt(intSoFar)} µg·jam/m³</b> (area kuning di Gambar 12)</div>
              <div>Dosis terhirup sejauh ini = <b>{fmt(doseSoFar)} µg</b></div>
              {/if}
            </div>
          {/if}

          <svg viewBox="0 0 {TW} {TH}" class="chart" role="img" aria-label={tr('Gambar 12', 'Figure 12')}>
            {#each tTicks as v (v)}
              <line x1={TP.l} x2={TW - TP.r} y1={ty(v)} y2={ty(v)} class="gridline" />
              <text x={TP.l - 4} y={ty(v) + 3} text-anchor="end">{fmt(v)}</text>
            {/each}
            {#each tsTraps as d, i (i)}<path {d} fill="#4a90b8" fill-opacity="0.35" stroke="#4a90b8" stroke-width="0.8" />{/each}
            {#if dayPlaying && soFarPath}<path d={soFarPath} fill="#f2c94c" fill-opacity="0.35" />{/if}
            <path d={tsPath} fill="none" stroke="#f2994a" stroke-width="2" />
            <line x1={TP.l} x2={TW - TP.r} y1={ty(BAKU_MUTU_24H)} y2={ty(BAKU_MUTU_24H)} stroke="#57ab5a" stroke-dasharray="3 3" />
            <line x1={TP.l} x2={TW - TP.r} y1={ty(cMean)} y2={ty(cMean)} stroke="#f2c94c" stroke-dasharray="7 4" stroke-width="1.5" />
            <text x={TW - TP.r - 2} y={ty(cMean) - 4} text-anchor="end" style="fill:#f2c94c">c̄ = {fmt(cMean)}</text>
            {#each meanHits as t (t)}<circle cx={tx(t)} cy={ty(cMean)} r="3.5" fill="#f2c94c" />{/each}
            <line x1={tx(hour)} x2={tx(hour)} y1={TP.t} y2={ty(0)} stroke="#fff" stroke-opacity="0.5" />
            <line x1={TP.l} x2={TW - TP.r} y1={ty(0)} y2={ty(0)} class="axis" />
            {#each [0, 6, 12, 18, 24] as h (h)}<text x={tx(h)} y={TH - 14} text-anchor={h === 0 ? 'start' : h === 24 ? 'end' : 'middle'}>{String(h).padStart(2, '0')}{EN ? ':' : '.'}00</text>{/each}
            <text x={4} y={10}>µg/m³</text>
          </svg>
          {#if EN}
          <p class="caption">
            <b class="fig">Figure 12 · PM2.5 in {receptor.name} over 24 hours.</b> Orange curve = concentration every 10
            minutes. Blue trapezoids = estimate from station reports every {reportDt} h. Yellow line = average c̄, green
            line = Indonesia's 24-hour standard of {BAKU_MUTU_24H} µg/m³. White line = the time shown on the map.
          </p>
          {:else}
          <p class="caption">
            <b class="fig">Gambar 12 · PM2.5 di {receptor.name} selama 24 jam.</b> Kurva oranye = konsentrasi tiap 10
            menit. Trapesium biru = perkiraan dari laporan stasiun tiap {reportDt} jam. Garis kuning = rata-rata c̄, garis
            hijau = baku mutu {BAKU_MUTU_24H} µg/m³. Garis putih = jam yang tampil di peta.
          </p>
          {/if}
          <label>
            {tr('Stasiun melapor tiap:', 'Station reports every:')} <b>{reportDt} {tr('jam', reportDt === 1 ? 'hour' : 'hours')}</b>
            <input type="range" min="0" max={DTS.length - 1} step="1" bind:value={dtIdx} />
          </label>
          <table>
            <tbody>
              {#if EN}
              <tr class="hl"><td>24-hour average c̄ (every 10 minutes)</td><td class="num">{fmt(cMean)} µg/m³ · {ispuOf(cMean).name}</td></tr>
              <tr>
                <td>From reports every {reportDt} h (trapezoids)</td>
                <td class="num">{fmt(cMeanReport)} µg/m³ ({cMean > 0 ? `${cMeanReport >= cMean ? '+' : ''}${fmt(((cMeanReport - cMean) / cMean) * 100, 0)} %` : '—'})</td>
              </tr>
              <tr><td>Compared with Indonesia's 24-hour standard ({BAKU_MUTU_24H}) / WHO guideline ({WHO_24H})</td><td class="num">{fmt(cMean / BAKU_MUTU_24H, 1)}× / {fmt(cMean / WHO_24H, 0)}×</td></tr>
              <tr><td>Time above {BAKU_MUTU_24H} µg/m³</td><td class="num">{fmt(hoursAbove(BAKU_MUTU_24H), 1)} h</td></tr>
              <tr><td>Time above 250 µg/m³ (hazardous)</td><td class="num">{fmt(hoursAbove(250.4), 1)} h</td></tr>
              {:else}
              <tr class="hl"><td>Rata-rata 24 jam c̄ (tiap 10 menit)</td><td class="num">{fmt(cMean)} µg/m³ · {ispuOf(cMean).name}</td></tr>
              <tr>
                <td>Dari laporan tiap {reportDt} jam (trapesium)</td>
                <td class="num">{fmt(cMeanReport)} µg/m³ ({cMean > 0 ? `${cMeanReport >= cMean ? '+' : ''}${fmt(((cMeanReport - cMean) / cMean) * 100, 0)} %` : '—'})</td>
              </tr>
              <tr><td>Dibanding baku mutu 24 jam ({BAKU_MUTU_24H}) / WHO ({WHO_24H})</td><td class="num">{fmt(cMean / BAKU_MUTU_24H, 1)}× / {fmt(cMean / WHO_24H, 0)}×</td></tr>
              <tr><td>Lama di atas {BAKU_MUTU_24H} µg/m³</td><td class="num">{fmt(hoursAbove(BAKU_MUTU_24H), 1)} jam</td></tr>
              <tr><td>Lama di atas 250 µg/m³ (berbahaya)</td><td class="num">{fmt(hoursAbove(250.4), 1)} jam</td></tr>
              {/if}
            </tbody>
          </table>
          {#if meanHits.length > 0}
            {#if EN}
            <p class="explain">
              <b>Mean value theorem for integrals:</b> if c(t) is continuous, there must be a moment <i>t*</i> when c(t*)
              exactly equals its average. On the chart the curve crosses the c̄ line {meanHits.length} times (yellow dots),
              for example at {hhmm(meanHits[0])}. The average is the height of the rectangle whose area equals the area
              under the curve. Note: this model switches atmospheric stability abruptly (for example at 19:00), so the
              curve can jump. A yellow dot that falls right on a jump is only approximate, because the "continuous"
              condition does not hold there.
            </p>
            {:else}
            <p class="explain">
              <b>Teorema nilai rata-rata integral:</b> kalau c(t) kontinu, pasti ada saat <i>t*</i> ketika c(t*) tepat
              sama dengan rata-ratanya. Di grafik kurva memotong garis c̄ {meanHits.length} kali (titik kuning), misalnya
              pukul {hhmm(meanHits[0])}. Rata-rata adalah tinggi persegi panjang yang luasnya sama dengan luas di bawah
              kurva. Catatan: model ini mengganti kestabilan udara secara mendadak (misalnya pukul 19.00), jadi kurvanya
              bisa melompat. Titik kuning yang jatuh tepat di lompatan hanyalah perkiraan, karena di situ syarat
              "kontinu" tidak terpenuhi.
            </p>
            {/if}
          {/if}
          {#if reportDt >= 3}
            {#if EN}
            <p class="warn">
              Reports every {reportDt} hours can miss a short peak. It is the same lesson as the trapezoids in the ship
              leak case: the sparser the samples, the rougher the integral.
            </p>
            {:else}
            <p class="warn">
              Laporan tiap {reportDt} jam bisa melewatkan puncak yang singkat. Pelajaran yang sama dengan trapesium di
              kasus bocoran kapal: makin jarang sampelnya, makin kasar integralnya.
            </p>
            {/if}
          {/if}

          <h4>{tr('Berapa yang benar-benar terhirup?', 'How much is actually inhaled?')}</h4>
          {#if EN}
          <p class="explain">
            We breathe more slowly while sleeping (±0.5 m³/h) than when active (±0.8 m³/h). Dose = concentration ×
            breathing rate, integrated over time:
          </p>
          {:else}
          <p class="explain">
            Kita bernapas lebih pelan saat tidur (±0,5 m³/jam) daripada saat beraktivitas (±0,8 m³/jam). Dosis =
            konsentrasi × laju napas, diintegralkan terhadap waktu:
          </p>
          {/if}
          <Formula
            tex={EN
              ? String.raw`D=\int_0^{24} c(t)\,B(t)\,dt\quad\left[\tfrac{\mu\text{g}}{\text{m}^3}\cdot\tfrac{\text{m}^3}{\text{h}}\cdot\text{h}=\mu\text{g}\right]`
              : String.raw`D=\int_0^{24} c(t)\,B(t)\,dt\quad\left[\tfrac{\mu\text{g}}{\text{m}^3}\cdot\tfrac{\text{m}^3}{\text{jam}}\cdot\text{jam}=\mu\text{g}\right]`}
          />
          <div class="calc">
            {#if EN}
            <div>Air inhaled in a day = ∫B dt = {fmt(airIn, 1)} m³</div>
            <div class="result">D = <b>{fmt(dose)} µg</b> of PM2.5 in a day</div>
            <div>Clean air at the WHO guideline: {fmt(WHO_24H * airIn)} µg, so {fmt(dose / (WHO_24H * airIn), 0)}× as much</div>
            <div>Equivalent to ±{fmt(cMean / UG_PER_CIGARETTE_DAY, 0)} cigarettes a day (Berkeley Earth estimate: 22 µg/m³ for 24 hours ≈ 1 cigarette)</div>
            {:else}
            <div>Udara terhirup sehari = ∫B dt = {fmt(airIn, 1)} m³</div>
            <div class="result">D = <b>{fmt(dose)} µg</b> PM2.5 dalam sehari</div>
            <div>Udara bersih standar WHO: {fmt(WHO_24H * airIn)} µg, jadi {fmt(dose / (WHO_24H * airIn), 0)}× lipat</div>
            <div>Setara ±{fmt(cMean / UG_PER_CIGARETTE_DAY, 0)} batang rokok sehari (perkiraan Berkeley Earth: 22 µg/m³ selama 24 jam ≈ 1 batang)</div>
            {/if}
          </div>
          {#if EN}
          <p class="insight">
            Notice when the peak happens: <b>at night and in the morning</b>, when people are asleep and children are
            heading to school, not at midday when the fire is biggest. Calm night air traps the smoke near the ground.
            The integral D weights those hours according to the breathing rate.
          </p>
          {:else}
          <p class="insight">
            Perhatikan kapan puncaknya: <b>malam dan pagi</b>, saat orang tidur dan anak berangkat sekolah, bukan siang
            ketika api paling besar. Udara malam yang tenang memerangkap asap dekat tanah. Integral D memberi bobot pada
            jam-jam itu sesuai laju napas.
          </p>
          {/if}

          <StepGuide>
            {#snippet ringkas()}
              {#if EN}
              <li><b>Record c(t)</b> in {receptor.name} every 10 minutes for 24 hours (orange curve).</li>
              <li><b>Area under the curve</b> = ∫ c dt, computed with trapezoids: {fmt(cMean * 24)} µg·h/m³.</li>
              <li><b>Average = area ÷ 24 hours</b> = {fmt(cMean)} µg/m³ ({ispuOf(cMean).name}).</li>
              <li><b>Compare</b> with Indonesia's 24-hour standard of {BAKU_MUTU_24H}: {fmt(cMean / BAKU_MUTU_24H, 1)} times higher.</li>
              <li><b>Dose = ∫ c × breathing rate dt</b> = {fmt(dose)} µg, equivalent to ±{fmt(cMean / UG_PER_CIGARETTE_DAY, 0)} cigarettes.</li>
              {:else}
              <li><b>Catat c(t)</b> di {receptor.name} tiap 10 menit selama 24 jam (kurva oranye).</li>
              <li><b>Luas di bawah kurva</b> = ∫ c dt, dihitung dengan trapesium: {fmt(cMean * 24)} µg·jam/m³.</li>
              <li><b>Rata-rata = luas ÷ 24 jam</b> = {fmt(cMean)} µg/m³ ({ispuOf(cMean).name}).</li>
              <li><b>Bandingkan</b> dengan baku mutu {BAKU_MUTU_24H}: {fmt(cMean / BAKU_MUTU_24H, 1)} kali lipat.</li>
              <li><b>Dosis = ∫ c × laju napas dt</b> = {fmt(dose)} µg, setara ±{fmt(cMean / UG_PER_CIGARETTE_DAY, 0)} batang rokok.</li>
              {/if}
            {/snippet}
            {#snippet detail()}
              {#if EN}
              <li>
                <b>Step 1 · Why not just take an ordinary average?</b>
                Averaging the numbers is only fair if they are evenly and closely spaced. The integral computes the average
                <i>with respect to time</i>: a peak lasting 3 hours gets 3 times the weight of a peak lasting 1 hour.
                <Formula tex={String.raw`\bar c=\frac{1}{24}\int_0^{24}c(t)\,dt`} />
              </li>
              <li>
                <b>Step 2 · One trapezoid as an example</b>
                Reports at 00:00 and {hhmm(ts.t[k1])}: c = {fmt(ts.c[0])} and {fmt(ts.c[k1])} µg/m³, width Δt = {reportDt} h:
                <span class="num-line">area = (c₀ + c₁) ÷ 2 × Δt = ({fmt(ts.c[0])} + {fmt(ts.c[k1])}) ÷ 2 × {reportDt} = {fmt(((ts.c[0] + ts.c[k1]) / 2) * reportDt)} µg·h/m³</span>
              </li>
              <li>
                <b>Step 3 · The trapezoid rule for the whole day</b>
                The edge of each trapezoid is used twice (by the trapezoid on its left and on its right), except the first and last:
                <Formula tex={String.raw`\int_0^{24}c\,dt\approx\Delta t\Big[\tfrac{c_0}{2}+c_1+\dots+c_{n-1}+\tfrac{c_n}{2}\Big]`} />
                <span class="num-line">
                  every 10 minutes ({ts.c.length - 1} trapezoids): {fmt(cMean * 24)} µg·h/m³<br />
                  every {reportDt} h ({reportIdx.length - 1} trapezoids): {fmt(cMeanReport * 24)} µg·h/m³
                </span>
              </li>
              <li>
                <b>Step 4 · Divide by 24 hours</b>
                <span class="num-line">c̄ = {fmt(cMean * 24)} ÷ 24 = {fmt(cMean)} µg/m³ → {ispuOf(cMean).name}</span>
                Units: µg·h/m³ ÷ h = µg/m³.
              </li>
              <li>
                <b>Step 5 · The mean value theorem</b>
                A rectangle c̄ tall and 24 hours wide has the same area as the area under the curve. If c(t) is
                continuous, the curve must cross the c̄ line at least once (yellow dot in Figure 12). Real air changes
                smoothly, but this model switches stability abruptly at certain hours, so the curve can jump. The theorem
                only holds for continuous functions, so always check the conditions.
              </li>
              <li>
                <b>Step 6 · Inhaled dose</b>
                First multiply c by the breathing rate B(t), then integrate. Example at {hhmm(ts.t[kNow])}:
                <span class="num-line">c × B = {fmt(ts.c[kNow])} µg/m³ × {fmt(ts.breath[kNow], 1)} m³/h = {fmt(ts.c[kNow] * ts.breath[kNow])} µg/h</span>
                Over the whole day: D = ∫ c B dt = <b>{fmt(dose)} µg</b>. The ▶ Play 24 hours button shows this dose
                building up hour by hour.
              </li>
              <li>
                <b>Step 7 · Convert to cigarettes</b>
                Berkeley Earth estimate: 22 µg/m³ for 24 hours ≈ 1 cigarette:
                <span class="num-line">{fmt(cMean)} ÷ {UG_PER_CIGARETTE_DAY} ≈ {fmt(cMean / UG_PER_CIGARETTE_DAY, 1)} cigarettes a day</span>
              </li>
              {:else}
              <li>
                <b>Langkah 1 · Kenapa tidak dirata-rata biasa saja?</b>
                Rata-rata angka-angka hanya adil kalau jaraknya sama dan rapat. Integral menghitung rata-rata <i>terhadap
                waktu</i>: puncak yang berlangsung 3 jam diberi bobot 3 kali puncak yang berlangsung 1 jam.
                <Formula tex={String.raw`\bar c=\frac{1}{24}\int_0^{24}c(t)\,dt`} />
              </li>
              <li>
                <b>Langkah 2 · Satu trapesium sebagai contoh</b>
                Laporan pukul 00.00 dan {hhmm(ts.t[k1])}: c = {fmt(ts.c[0])} dan {fmt(ts.c[k1])} µg/m³, lebar Δt = {reportDt} jam:
                <span class="num-line">luas = (c₀ + c₁) ÷ 2 × Δt = ({fmt(ts.c[0])} + {fmt(ts.c[k1])}) ÷ 2 × {reportDt} = {fmt(((ts.c[0] + ts.c[k1]) / 2) * reportDt)} µg·jam/m³</span>
              </li>
              <li>
                <b>Langkah 3 · Aturan trapesium untuk seluruh hari</b>
                Ujung tiap trapesium dipakai dua kali (oleh trapesium kiri dan kanan), kecuali ujung pertama dan terakhir:
                <Formula tex={String.raw`\int_0^{24}c\,dt\approx\Delta t\Big[\tfrac{c_0}{2}+c_1+\dots+c_{n-1}+\tfrac{c_n}{2}\Big]`} />
                <span class="num-line">
                  tiap 10 menit ({ts.c.length - 1} trapesium): {fmt(cMean * 24)} µg·jam/m³<br />
                  tiap {reportDt} jam ({reportIdx.length - 1} trapesium): {fmt(cMeanReport * 24)} µg·jam/m³
                </span>
              </li>
              <li>
                <b>Langkah 4 · Bagi dengan 24 jam</b>
                <span class="num-line">c̄ = {fmt(cMean * 24)} ÷ 24 = {fmt(cMean)} µg/m³ → {ispuOf(cMean).name}</span>
                Satuan: µg·jam/m³ ÷ jam = µg/m³.
              </li>
              <li>
                <b>Langkah 5 · Teorema nilai rata-rata</b>
                Persegi panjang setinggi c̄ dan selebar 24 jam punya luas yang sama dengan luas di bawah kurva. Kalau c(t)
                kontinu, kurvanya pasti memotong garis c̄ paling sedikit sekali (titik kuning di Gambar 12). Udara
                sungguhan berubah mulus, tapi model ini mengganti kestabilan secara mendadak pada jam tertentu, sehingga
                kurvanya bisa melompat. Teorema ini hanya berlaku untuk fungsi kontinu, jadi selalu cek syaratnya.
              </li>
              <li>
                <b>Langkah 6 · Dosis terhirup</b>
                Kalikan dulu c dengan laju napas B(t), baru diintegralkan. Contoh pukul {hhmm(ts.t[kNow])}:
                <span class="num-line">c × B = {fmt(ts.c[kNow])} µg/m³ × {fmt(ts.breath[kNow], 1)} m³/jam = {fmt(ts.c[kNow] * ts.breath[kNow])} µg/jam</span>
                Seharian: D = ∫ c B dt = <b>{fmt(dose)} µg</b>. Tombol ▶ Putar 24 jam menunjukkan dosis ini terkumpul jam
                demi jam.
              </li>
              <li>
                <b>Langkah 7 · Ubah ke batang rokok</b>
                Perkiraan Berkeley Earth: 22 µg/m³ selama 24 jam ≈ 1 batang:
                <span class="num-line">{fmt(cMean)} ÷ {UG_PER_CIGARETTE_DAY} ≈ {fmt(cMean / UG_PER_CIGARETTE_DAY, 1)} batang sehari</span>
              </li>
              {/if}
            {/snippet}
          </StepGuide>
        {/if}
      </section>
    </div>
  </aside>
</main>
