<script lang="ts">
  import { patchVolume, type Patch } from '../lib/data/patches';
  import type { Scenario } from '../lib/data/simulatedSpill';
  import type { Pt } from '../lib/geo/geometry';
  import type { Projection } from '../lib/geo/projection';
  import {
    addMoments,
    bearing,
    boomFlux,
    boomLeakFraction,
    centroids,
    classesArea,
    classesVolume,
    leakExact,
    leakRate,
    leakTrapezoid,
    massTon,
    patchMoments,
    transect,
    ZERO_MOMENTS,
  } from '../lib/integral/applications';
  import { THICKNESS_CLASSES } from '../lib/integral/bonn';
  import { fmt, fmtArea, fmtSig, m3ToDrum, m3ToLiter } from '../lib/integral/units';
  import type { Annotation } from '../lib/map/annotations';
  import Formula from './Formula.svelte';
  import StepGuide from './StepGuide.svelte';
  // `tr` sudah dipakai untuk transek boom, jadi fungsi terjemahan diberi alias `tl`.
  import { EN, tr as tl } from '../lib/i18n';

  let {
    scenario,
    proj,
    patches,
    onannotate,
  }: {
    scenario: Scenario;
    proj: Projection;
    patches: Patch[];
    onannotate: (list: Annotation[], key: string) => void;
  } = $props();

  type Sub = 'massa' | 'dispersan' | 'pusat' | 'bocoran' | 'boom';
  const SUBS: { id: Sub; label: string }[] = [
    { id: 'massa', label: tl('Massa', 'Mass') },
    { id: 'dispersan', label: tl('Dispersan', 'Dispersant') },
    { id: 'pusat', label: tl('Titik pusat', 'Centroid') },
    { id: 'bocoran', label: tl('Total bocoran', 'Total leak') },
    { id: 'boom', label: 'Boom' },
  ];
  let sub = $state<Sub>('massa');

  /** Cakupan perhitungan: semua patch atau satu patch. */
  let scope = $state<string>('all');
  const scoped = $derived(scope === 'all' ? patches : patches.filter((p) => p.id === scope));
  const scopeName = $derived(scope === 'all' ? tl('semua patch', 'all patches') : scoped[0].name);

  const vNom = $derived(scoped.reduce((s, p) => s + patchVolume(p, 'nominal'), 0));
  const vMin = $derived(scoped.reduce((s, p) => s + patchVolume(p, 'min'), 0));
  const vMax = $derived(scoped.reduce((s, p) => s + patchVolume(p, 'max'), 0));
  const vAtSea = $derived(patches.reduce((s, p) => s + patchVolume(p), 0));

  const texNum = (v: number, digits = 0) => fmt(v, digits).replace(/\./g, '{.}').replace(/,/g, '{,}');

  /** Posisi kapal (sumber bocoran), meter UTM. */
  const src = $derived(proj.forward(scenario.source));
  const br = $derived((scenario.driftBearingDeg * Math.PI) / 180);
  const driftDir = $derived<Pt>([Math.sin(br), Math.cos(br)]);
  /** Arah melintang drift (ke kanan). */
  const crossDir = $derived<Pt>([Math.cos(br), -Math.sin(br)]);

  const toLonLat = (p: Pt) => proj.inverse(p);
  const fmtLL = (p: Pt) => {
    const [lon, lat] = toLonLat(p);
    return EN
      ? `${Math.abs(lat).toFixed(4)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon).toFixed(4)}° ${lon < 0 ? 'W' : 'E'}`
      : `${Math.abs(lat).toFixed(4)}° ${lat < 0 ? 'LS' : 'LU'}, ${Math.abs(lon).toFixed(4)}° ${lon < 0 ? 'BB' : 'BT'}`;
  };
  /** Nama arah mata angin; bearing() di lib selalu memberi nama Indonesia. */
  const WIND_EN = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  const dirName = (b: { deg: number; name: string }) => (EN ? WIND_EN[Math.round(b.deg / 45) % 8] : b.name);
  const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  // ================= 1. Massa =================
  const OILS = [
    { name: tl('Bensin', 'Gasoline'), rho: 0.74 },
    { name: tl('Solar', 'Diesel'), rho: 0.84 },
    { name: tl('Minyak mentah ringan', 'Light crude oil'), rho: 0.85 },
    { name: tl('Minyak mentah berat', 'Heavy crude oil'), rho: 0.93 },
    { name: tl('Bahan bakar kapal (MFO)', 'Marine fuel oil (MFO)'), rho: 0.98 },
  ];
  let rho = $state(0.85);

  // ================= 2. Dispersan =================
  let sprayIds = $state<number[]>([3, 4]);
  let dor = $state(20);
  const spraySet = $derived(new Set(sprayIds));
  const vSpray = $derived(classesVolume(scoped, spraySet));
  const aSpray = $derived(classesArea(scoped, spraySet));
  const dispersantM3 = $derived(vSpray / dor);
  const hMeanUm = $derived(aSpray > 0 ? (vSpray / aSpray) * 1e6 : 0);
  function toggleSpray(id: number) {
    sprayIds = sprayIds.includes(id) ? sprayIds.filter((k) => k !== id) : [...sprayIds, id].sort();
  }

  // ================= 3. Titik pusat =================
  const momentsById = new Map<string, ReturnType<typeof patchMoments>>();
  const moments = $derived.by(() => {
    if (sub !== 'pusat') return ZERO_MOMENTS;
    let m = ZERO_MOMENTS;
    for (const p of scoped) {
      if (!momentsById.has(p.id)) momentsById.set(p.id, patchMoments(p, 25));
      m = addMoments(m, momentsById.get(p.id)!);
    }
    return m;
  });
  const cent = $derived(moments.m0 > 0 ? centroids(moments) : null);
  const toCenter = $derived(cent ? { d: dist(src, cent.weighted), b: bearing(src, cent.weighted) } : null);

  // ================= 4. Total bocoran =================
  let q0 = $state(80); // m³/jam
  let tau = $state(8); // jam
  let T = $state(24); // jam
  const DTS = [0.5, 1, 2, 3, 6];
  let dtIdx = $state(1);
  const dt = $derived(DTS[dtIdx]);
  const leakEx = $derived(leakExact(T, q0, tau));
  const leakNum = $derived(leakTrapezoid(T, q0, tau, dt));
  const leakErr = $derived((leakNum - leakEx) / leakEx);
  const lost = $derived(leakEx > 0 ? 1 - vAtSea / leakEx : 0);

  // grafik Q(t)
  const LW = 400,
    LH = 170,
    LP = { l: 40, r: 8, t: 22, b: 24 };
  const lx = (t: number) => LP.l + (t / T) * (LW - LP.l - LP.r);
  const ly = (q: number) => LH - LP.b - (q / q0) * (LH - LP.t - LP.b) * 0.95;
  const leakCurve = $derived.by(() => {
    let d = '';
    for (let i = 0; i <= 120; i++) {
      const t = (i / 120) * T;
      d += `${i ? 'L' : 'M'}${lx(t).toFixed(1)},${ly(leakRate(t, q0, tau)).toFixed(1)}`;
    }
    return d;
  });
  const leakTraps = $derived.by(() => {
    const out: string[] = [];
    for (let t = 0; t < T - 1e-9; t += dt) {
      const t1 = Math.min(T, t + dt);
      out.push(
        `M${lx(t)},${ly(0)}L${lx(t)},${ly(leakRate(t, q0, tau))}L${lx(t1)},${ly(leakRate(t1, q0, tau))}L${lx(t1)},${ly(0)}Z`,
      );
    }
    return out;
  });

  // ================= 5. Boom =================
  const HALF = 2000; // panjang garis hitung di tiap sisi sumbu drift, m
  let boomAlong = $state(1.5); // km dari kapal
  let boomShift = $state(0); // km, geser melintang
  let boomLen = $state(0.6); // km
  let current = $state(0.3); // m/s
  const boomCenterPt = $derived<Pt>([src[0] + driftDir[0] * boomAlong * 1000, src[1] + driftDir[1] * boomAlong * 1000]);
  const tr = $derived(sub === 'boom' ? transect(patches, boomCenterPt, crossDir, HALF, 10) : null);
  const flux = $derived(tr ? boomFlux(tr, boomShift * 1000, (boomLen * 1000) / 2, current) : null);
  const leakFrac = $derived(boomLeakFraction(current));
  const perHourL = (m3s: number) => m3ToLiter(m3s * 3600);

  // grafik h(s)
  const BW = 400,
    BH = 160,
    BP = { l: 34, r: 8, t: 22, b: 24 };
  const bx = (s: number) => BP.l + ((s + HALF) / (2 * HALF)) * (BW - BP.l - BP.r);
  const by = (um: number) => BH - BP.b - (um / 220) * (BH - BP.t - BP.b);
  const boomPaths = $derived.by(() => {
    if (!tr) return { inside: '', outside: '' };
    let inside = '',
      outside = '';
    const c = boomShift * 1000,
      half = (boomLen * 1000) / 2;
    for (let k = 0; k < tr.s.length; k++) {
      const um = tr.h[k] * 1e6;
      if (um <= 0) continue;
      const x0 = bx(tr.s[k] - tr.ds / 2),
        x1 = bx(tr.s[k] + tr.ds / 2);
      const seg = `M${x0.toFixed(1)},${by(0)}V${by(um).toFixed(1)}H${x1.toFixed(1)}V${by(0)}Z`;
      if (Math.abs(tr.s[k] - c) <= half) inside += seg;
      else outside += seg;
    }
    return { inside, outside };
  });

  // ================= Angka untuk penjelasan langkah demi langkah =================
  const sprayRows = $derived(
    THICKNESS_CLASSES.filter((c) => sprayIds.includes(c.id)).map((c) => ({
      c,
      v: classesVolume(scoped, new Set([c.id])),
      a: classesArea(scoped, new Set([c.id])),
    })),
  );
  /** Tiga laporan pertama (t = 0, Δt, 2Δt) untuk contoh trapesium. */
  const leakSamples = $derived([0, dt, 2 * dt].filter((t) => t <= T + 1e-9).map((t) => ({ t, q: leakRate(t, q0, tau) })));

  // ================= Anotasi peta =================
  $effect(() => {
    const list: Annotation[] = [];
    let key: string = sub;
    if (sub === 'pusat' && cent) {
      key = `pusat:${scope}`;
      list.push({ kind: 'line', pts: [src, cent.weighted], color: '#f2c94c', weight: 2, dash: '6 6' });
      list.push({ kind: 'point', at: cent.geometric, color: '#ffffff', label: tl('Pusat bentuk', 'Shape centroid'), hollow: true });
      list.push({ kind: 'point', at: cent.weighted, color: '#f2c94c', label: tl('Pusat massa minyak', 'Oil center of mass') });
    } else if (sub === 'boom') {
      const p = (s: number): Pt => [boomCenterPt[0] + crossDir[0] * s, boomCenterPt[1] + crossDir[1] * s];
      const c = boomShift * 1000,
        half = (boomLen * 1000) / 2;
      list.push({
        kind: 'line',
        pts: [p(-HALF), p(HALF)],
        color: '#8fb8d0',
        weight: 1.5,
        dash: '4 6',
        label: tl(`Garis hitung fluks (${(2 * HALF) / 1000} km)`, `Flux counting line (${(2 * HALF) / 1000} km)`),
      });
      list.push({ kind: 'line', pts: [p(c - half), p(c + half)], color: '#ff8c42', weight: 5, label: 'Boom' });
    }
    onannotate(list, key);
  });
</script>

<section>
  {#if EN}
    <p class="muted">
      The oil volume from the "Volume on the map" tab is only the first step. In the field, response teams use
      integrals for the follow-up questions below. All numbers come from the simulated scenario.
    </p>
  {:else}
  <p class="muted">
    Volume minyak dari tab "Volume di peta" baru langkah pertama. Di lapangan, tim penanggulangan memakai integral untuk
    pertanyaan lanjutan berikut. Semua angka berasal dari skenario simulasi.
  </p>
  {/if}

  <div class="pills" role="tablist" aria-label={tl('Penerapan integral', 'Applications of integrals')}>
    {#each SUBS as s (s.id)}
      <button role="tab" aria-selected={sub === s.id} class:on={sub === s.id} onclick={() => (sub = s.id)}>
        {s.label}
      </button>
    {/each}
  </div>

  {#if sub === 'massa' || sub === 'dispersan' || sub === 'pusat'}
    <label class="row">
      {tl('Hitung untuk', 'Calculate for')}
      <select bind:value={scope}>
        <option value="all">{tl('Semua patch', 'All patches')}</option>
        {#each patches as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
      </select>
    </label>
  {/if}

  <!-- ===================== MASSA ===================== -->
  {#if sub === 'massa'}
    <h3>{tl('Massa minyak (ton)', 'Oil mass (tonnes)')}</h3>
    {#if EN}
      <p>
        Official reports and insurance claims use <b>tonnes</b>, not liters. Mass = density × volume. The density ρ
        (read "rho") is the mass of 1 liter of oil.
      </p>
    {:else}
    <p>
      Laporan resmi dan klaim asuransi memakai <b>ton</b>, bukan liter. Massa = massa jenis × volume. Massa jenis ρ
      (dibaca "rho") adalah berat 1 liter minyak.
    </p>
    {/if}
    <Formula tex={String.raw`M=\iint_R \rho\,h(x,y)\,dA=\rho\iint_R h(x,y)\,dA=\rho\,V`} />
    {#if EN}
      <p class="explain">
        ρ is the same at every point, so you can <b>pull it out of the integral</b> (constant multiple rule). You don't
        need a new integral: just take the volume you already have and multiply by ρ.
      </p>
    {:else}
    <p class="explain">
      ρ sama di semua titik, jadi boleh <b>dikeluarkan dari integral</b> (aturan konstanta). Kita tidak perlu
      menghitung integral baru, cukup pakai volume yang sudah ada lalu kalikan ρ.
    </p>
    {/if}

    <div class="chips">
      {#each OILS as o (o.name)}
        <button class:on={rho === o.rho} onclick={() => (rho = o.rho)}>{o.name} · {fmt(o.rho, 2)}</button>
      {/each}
    </div>
    <label>
      {tl('Massa jenis ρ', 'Density ρ')}: <b>{fmt(rho, 2)} kg/L</b>
      <input type="range" min="0.7" max="1" step="0.01" bind:value={rho} />
    </label>

    <div class="calc">
      <div>V ({scopeName}) = {fmt(vNom, 1)} m³ = {fmt(m3ToLiter(vNom))} L</div>
      {#if EN}
        <div>1 kg/L = 1,000 kg/m³ = 1 t/m³, so M = {fmt(rho, 2)} × {fmt(vNom, 1)}</div>
        <div class="result">M = <b>{fmt(massTon(vNom, rho), 1)} t</b></div>
      {:else}
      <div>1 kg/L = 1.000 kg/m³ = 1 ton/m³, jadi M = {fmt(rho, 2)} × {fmt(vNom, 1)}</div>
      <div class="result">M = <b>{fmt(massTon(vNom, rho), 1)} ton</b></div>
      {/if}
    </div>
    <table>
      <tbody>
        <tr><td>{tl('Rentang dari tebal (min–maks)', 'Range from thickness (min–max)')}</td><td class="num">{fmt(massTon(vMin, rho), 1)} – {Number.isFinite(vMax) ? fmt(massTon(vMax, rho), 1) : tl('tanpa batas', 'unbounded')} {tl('ton', 't')}</td></tr>
        <tr><td>{tl('Rentang dari jenis minyak (ρ 0,74–0,98)', 'Range from oil type (ρ 0.74–0.98)')}</td><td class="num">{fmt(massTon(vNom, 0.74), 1)} – {fmt(massTon(vNom, 0.98), 1)} {tl('ton', 't')}</td></tr>
      </tbody>
    </table>
    {#if EN}
      <p class="insight">
        <b>Lesson:</b> guessing the wrong oil type only shifts the result by about ±15 %, but guessing the wrong
        thickness can be off by a factor of 10. So for a more accurate result, improve the thickness measurement, not ρ.
      </p>
    {:else}
    <p class="insight">
      <b>Pelajaran:</b> salah menebak jenis minyak hanya menggeser hasil sekitar ±15 %, tapi salah menebak tebal bisa
      10 kali lipat. Jadi untuk hasil yang lebih teliti, yang perlu diperbaiki adalah pengukuran tebal, bukan ρ.
    </p>
    {/if}

    <StepGuide>
      {#snippet ringkas()}
        {#if EN}
          <li><b>Take the volume</b> from the Volume on the map tab: V = {fmt(vNom, 1)} m³ ({scopeName}).</li>
          <li><b>ρ is the same everywhere,</b> so it comes out of the integral: ∬ ρh dA = ρ ∬ h dA = ρV.</li>
          <li><b>Match the units:</b> 1 kg/L = 1 t/m³.</li>
          <li><b>Multiply:</b> {fmt(rho, 2)} × {fmt(vNom, 1)} = {fmt(massTon(vNom, rho), 1)} t.</li>
          <li><b>Write down the range,</b> because the oil thickness is only estimated from its color.</li>
        {:else}
        <li><b>Ambil volume</b> dari tab Volume di peta: V = {fmt(vNom, 1)} m³ ({scopeName}).</li>
        <li><b>ρ sama di mana-mana,</b> jadi keluar dari integral: ∬ ρh dA = ρ ∬ h dA = ρV.</li>
        <li><b>Samakan satuan:</b> 1 kg/L = 1 ton/m³.</li>
        <li><b>Kalikan:</b> {fmt(rho, 2)} × {fmt(vNom, 1)} = {fmt(massTon(vNom, rho), 1)} ton.</li>
        <li><b>Tulis rentangnya,</b> karena tebal minyak hanya ditaksir dari warna.</li>
        {/if}
      {/snippet}
      {#snippet detail()}
        {#if EN}
          <li>
            <b>Step 1 · Mass of one cell</b>
            A small cell of area ΔA with thickness h holds h·ΔA (m³) of oil, and its mass is ρ·h·ΔA. Add up all the
            cells:
            <Formula tex={String.raw`M\approx\sum_i \rho\,h_i\,\Delta A`} />
          </li>
          <li>
            <b>Step 2 · Constant multiple rule</b>
            ρ is the same in every term, so you can factor it out of the sum (distributive property). The same holds
            for the integral:
            <Formula tex={String.raw`\sum_i \rho\,h_i\,\Delta A=\rho\sum_i h_i\,\Delta A\;\Longrightarrow\;\iint_R\rho\,h\,dA=\rho\iint_R h\,dA=\rho V`} />
          </li>
          <li>
            <b>Step 3 · Match the units</b>
            <span class="num-line">1 kg/L = 1 kg ÷ 0.001 m³ = 1,000 kg/m³ = 1 t/m³</span>
            So ρ in kg/L can be multiplied directly by V in m³, and the result is in tonnes.
          </li>
          <li>
            <b>Step 4 · Plug in the numbers</b>
            <Formula tex={String.raw`M=${texNum(rho, 2)}\ \tfrac{\text{t}}{\text{m}^3}\times${texNum(vNom, 1)}\ \text{m}^3=${texNum(massTon(vNom, rho), 1)}\ \text{t}`} />
          </li>
          <li>
            <b>Step 5 · Which matters more?</b>
            <span class="num-line">
              ρ 0.74 → 0.98: result changes by {fmt((0.98 / 0.74 - 1) * 100, 0)} %<br />
              thickness min → max: result changes {Number.isFinite(vMax) && vMin > 0 ? `by a factor of ${fmt(vMax / vMin, 0)}` : 'without bound'}
            </span>
            Since M = ρV, the relative error of M is roughly the relative error of ρ plus the relative error of V. The
            error in V is much larger.
          </li>
        {:else}
        <li>
          <b>Langkah 1 · Massa satu sel</b>
          Satu sel kecil seluas ΔA dengan tebal h berisi minyak sebanyak h·ΔA (m³), dan massanya ρ·h·ΔA. Jumlahkan
          semua sel:
          <Formula tex={String.raw`M\approx\sum_i \rho\,h_i\,\Delta A`} />
        </li>
        <li>
          <b>Langkah 2 · Aturan konstanta</b>
          ρ sama di setiap suku, jadi bisa difaktorkan keluar dari penjumlahan (sifat distributif). Hal yang sama
          berlaku untuk integralnya:
          <Formula tex={String.raw`\sum_i \rho\,h_i\,\Delta A=\rho\sum_i h_i\,\Delta A\;\Longrightarrow\;\iint_R\rho\,h\,dA=\rho\iint_R h\,dA=\rho V`} />
        </li>
        <li>
          <b>Langkah 3 · Samakan satuan</b>
          <span class="num-line">1 kg/L = 1 kg ÷ 0,001 m³ = 1.000 kg/m³ = 1 ton/m³</span>
          Jadi ρ dalam kg/L bisa langsung dikalikan dengan V dalam m³, dan hasilnya dalam ton.
        </li>
        <li>
          <b>Langkah 4 · Masukkan angka</b>
          <Formula tex={String.raw`M=${texNum(rho, 2)}\ \tfrac{\text{ton}}{\text{m}^3}\times${texNum(vNom, 1)}\ \text{m}^3=${texNum(massTon(vNom, rho), 1)}\ \text{ton}`} />
        </li>
        <li>
          <b>Langkah 5 · Mana yang lebih berpengaruh?</b>
          <span class="num-line">
            ρ 0,74 → 0,98: hasil berubah {fmt((0.98 / 0.74 - 1) * 100, 0)} %<br />
            tebal min → maks: hasil berubah {Number.isFinite(vMax) && vMin > 0 ? `${fmt(vMax / vMin, 0)} kali lipat` : 'tanpa batas'}
          </span>
          Karena M = ρV, galat relatif M kira-kira sama dengan galat relatif ρ ditambah galat relatif V. Galat V jauh
          lebih besar.
        </li>
        {/if}
      {/snippet}
    </StepGuide>
  {/if}

  <!-- ===================== DISPERSAN ===================== -->
  {#if sub === 'dispersan'}
    <h3>{tl('Kebutuhan dispersan', 'How much dispersant is needed')}</h3>
    {#if EN}
      <p>
        Dispersant is a liquid sprayed from aircraft or vessels so the oil breaks up into small droplets and mixes into
        the water column. The dose uses a dispersant-to-oil ratio (DOR), usually 1:20.
      </p>
      <p>
        <b>Sheen is too thin</b>: the spray just falls into the water. So only the classes that are thick enough get
        sprayed, and the integral only needs to be computed over that region:
      </p>
    {:else}
    <p>
      Dispersan adalah cairan yang disemprotkan dari pesawat atau kapal supaya minyak pecah menjadi butiran kecil dan
      larut ke kolom air. Takarannya memakai rasio dispersan : minyak (DOR), umumnya 1:20.
    </p>
    <p>
      Lapisan <b>kilau terlalu tipis</b>: semprotan malah jatuh ke air. Jadi yang disemprot hanya kelas yang cukup
      tebal, dan integralnya cukup dihitung di wilayah itu saja:
    </p>
    {/if}
    <Formula
      tex={EN
        ? String.raw`D=\frac{1}{\text{DOR}}\iint_{R_{\text{spray}}} h\,dA`
        : String.raw`D=\frac{1}{\text{DOR}}\iint_{R_{\text{semprot}}} h\,dA`}
    />

    <div class="chips">
      {#each THICKNESS_CLASSES as c (c.id)}
        <button class:on={sprayIds.includes(c.id)} onclick={() => toggleSpray(c.id)}>
          <span class="swatch" style:background={c.color}></span>{c.name.split(' (')[0]}
        </button>
      {/each}
    </div>
    {#if sprayIds.includes(1)}
      <p class="warn">
        {tl(
          'Kilau ikut disemprot: di lapangan ini pemborosan, karena lapisannya terlalu tipis.',
          'Sheen is being sprayed too: in the field this is wasteful, because the layer is too thin.',
        )}
      </p>
    {/if}
    <label>
      {tl('Rasio dispersan : minyak', 'Dispersant : oil ratio')} = <b>1 : {dor}</b>
      <input type="range" min="10" max="50" step="1" bind:value={dor} />
    </label>

    <div class="calc">
      <div>{tl('Luas yang disemprot', 'Area sprayed')} = {fmtArea(aSpray)}</div>
      <div>{tl('Volume minyak di wilayah itu', 'Oil volume in that region')} = ∬ h dA = {fmt(vSpray, 1)} m³ = {fmt(m3ToLiter(vSpray))} L</div>
      {#if EN}
        <div class="result">
          Dispersant = {fmt(m3ToLiter(vSpray))} ÷ {dor} = <b>{fmt(m3ToLiter(dispersantM3))} L</b> ≈
          <b>{fmt(Math.ceil(m3ToDrum(dispersantM3)))} drums</b> of 200 L
        </div>
      {:else}
      <div class="result">
        Dispersan = {fmt(m3ToLiter(vSpray))} ÷ {dor} = <b>{fmt(m3ToLiter(dispersantM3))} L</b> ≈
        <b>{fmt(Math.ceil(m3ToDrum(dispersantM3)))} drum</b> 200 L
      </div>
      {/if}
    </div>

    <h4>{tl('Bonus: tebal rata-rata = integral ÷ luas', 'Bonus: average thickness = integral ÷ area')}</h4>
    <Formula
      tex={EN
        ? String.raw`\bar h=\frac{1}{A}\iint_{R_{\text{spray}}} h\,dA=\frac{${texNum(vSpray, 1)}\ \text{m}^3}{${texNum(aSpray)}\ \text{m}^2}=${texNum(hMeanUm, 1)}\ \mu\text{m}`
        : String.raw`\bar h=\frac{1}{A}\iint_{R_{\text{semprot}}} h\,dA=\frac{${texNum(vSpray, 1)}\ \text{m}^3}{${texNum(aSpray)}\ \text{m}^2}=${texNum(hMeanUm, 1)}\ \mu\text{m}`}
    />
    {#if EN}
      <p class="explain">
        This is the general <b>average value</b> formula with an integral: add everything up, then divide by the area.
        It's like averaging your report-card grades, except that what you add up is continuous. The average dose in
        this region is about {fmt(aSpray > 0 ? m3ToLiter(dispersantM3) / (aSpray / 1e4) : 0, 1)} L of dispersant per
        hectare.
      </p>
    {:else}
    <p class="explain">
      Ini rumus umum <b>nilai rata-rata</b> dengan integral: jumlahkan semuanya, lalu bagi dengan luasnya. Sama
      seperti rata-rata nilai rapor, hanya saja yang dijumlahkan kontinu. Dosis rata-rata di wilayah ini sekitar
      {fmt(aSpray > 0 ? m3ToLiter(dispersantM3) / (aSpray / 1e4) : 0, 1)} L dispersan per hektar.
    </p>
    {/if}

    <StepGuide>
      {#snippet ringkas()}
        {#if EN}
          <li><b>Pick the spray region:</b> only the classes that are thick enough ({sprayRows.map((r) => r.c.name.split(' (')[0]).join(', ') || 'none yet'}).</li>
          <li><b>Compute the oil volume in that region:</b> ∬ h dA = {fmt(vSpray, 1)} m³.</li>
          <li><b>Divide by the ratio:</b> {fmt(m3ToLiter(vSpray))} L ÷ {dor} = {fmt(m3ToLiter(dispersantM3))} L of dispersant.</li>
          <li><b>Round up</b> to 200 L drums: {fmt(Math.ceil(m3ToDrum(dispersantM3)))} drums.</li>
          <li><b>Bonus:</b> average thickness = volume ÷ area = {fmt(hMeanUm, 1)} µm.</li>
        {:else}
        <li><b>Pilih wilayah semprot:</b> hanya kelas yang cukup tebal ({sprayRows.map((r) => r.c.name.split(' (')[0]).join(', ') || 'belum ada'}).</li>
        <li><b>Hitung volume minyak di wilayah itu:</b> ∬ h dA = {fmt(vSpray, 1)} m³.</li>
        <li><b>Bagi dengan rasio:</b> {fmt(m3ToLiter(vSpray))} L ÷ {dor} = {fmt(m3ToLiter(dispersantM3))} L dispersan.</li>
        <li><b>Bulatkan ke atas</b> ke drum 200 L: {fmt(Math.ceil(m3ToDrum(dispersantM3)))} drum.</li>
        <li><b>Bonus:</b> tebal rata-rata = volume ÷ luas = {fmt(hMeanUm, 1)} µm.</li>
        {/if}
      {/snippet}
      {#snippet detail()}
        <li>
          {#if EN}
            <b>Step 1 · Region of integration</b>
            The spray region is the union of several classes that don't overlap. The integral over the union = the sum
            of the integrals over each part (additivity):
          {:else}
          <b>Langkah 1 · Daerah integrasi</b>
          Wilayah semprot adalah gabungan beberapa kelas yang tidak saling tumpang tindih. Integral atas gabungan =
          jumlah integral tiap bagian (sifat aditif):
          {/if}
          <Formula tex={String.raw`\iint_{R_1\cup R_2} h\,dA=\iint_{R_1} h\,dA+\iint_{R_2} h\,dA`} />
        </li>
        <li>
          {#if EN}
            <b>Step 2 · Compute each class</b>
            Inside one class the thickness is treated as uniform (a representative thickness), so the integral is just
            area × thickness:
          {:else}
          <b>Langkah 2 · Hitung tiap kelas</b>
          Di dalam satu kelas tebalnya dianggap rata (tebal wakil), jadi integralnya cukup luas × tebal:
          {/if}
          <span class="num-line">
            {#each sprayRows as r (r.c.id)}
              {r.c.name.split(' (')[0]}: {fmtArea(r.a)} × {fmt(r.c.nominalUm, 2)} µm = {fmt(r.v, 1)} m³<br />
            {:else}
              {tl('Belum ada kelas yang dipilih.', 'No class selected yet.')}
            {/each}
          </span>
        </li>
        <li>
          <b>{tl('Langkah 3 · Jumlahkan', 'Step 3 · Add them up')}</b>
          <span class="num-line">∬ h dA = {fmt(vSpray, 1)} m³ = {fmt(m3ToLiter(vSpray))} L</span>
        </li>
        <li>
          {#if EN}
            <b>Step 4 · The constant 1/DOR</b>
            A ratio of 1 : {dor} means 1 L of dispersant for every {dor} L of oil. This constant can go outside the
            integral:
          {:else}
          <b>Langkah 4 · Konstanta 1/DOR</b>
          Rasio 1 : {dor} artinya 1 L dispersan untuk {dor} L minyak. Konstanta ini boleh ditaruh di luar integral:
          {/if}
          <Formula tex={String.raw`D=\frac{1}{${dor}}\iint_{R} h\,dA=\frac{${texNum(m3ToLiter(vSpray))}\ \text{L}}{${dor}}=${texNum(m3ToLiter(dispersantM3))}\ \text{L}`} />
        </li>
        {#if EN}
          <li>
            <b>Step 5 · Round up</b>
            {fmt(m3ToLiter(dispersantM3))} ÷ 200 = {fmt(m3ToDrum(dispersantM3), 2)}, so get {fmt(Math.ceil(m3ToDrum(dispersantM3)))} drums ready.
            Round up, not down: running out of dispersant in the middle of the sea costs more than one drum left over.
          </li>
        {:else}
        <li>
          <b>Langkah 5 · Bulatkan ke atas</b>
          {fmt(m3ToLiter(dispersantM3))} ÷ 200 = {fmt(m3ToDrum(dispersantM3), 2)}, jadi siapkan {fmt(Math.ceil(m3ToDrum(dispersantM3)))} drum.
          Bulatkan ke atas, bukan ke bawah: kekurangan dispersan di tengah laut lebih mahal daripada sisa satu drum.
        </li>
        {/if}
        <li>
          <b>{tl('Langkah 6 · Nilai rata-rata', 'Step 6 · Average value')}</b>
          <Formula tex={String.raw`\bar h=\frac{1}{A}\iint_R h\,dA=${texNum(hMeanUm, 1)}\ \mu\text{m}`} />
          {#if EN}
            This number always lies between the thinnest and the thickest oil in that region. It's a quick way to check
            your calculation.
          {:else}
          Angka ini selalu berada di antara tebal paling tipis dan paling tebal di wilayah itu. Ini cara cepat untuk
          mengecek hitunganmu.
          {/if}
        </li>
      {/snippet}
    </StepGuide>
  {/if}

  <!-- ===================== TITIK PUSAT ===================== -->
  {#if sub === 'pusat' && cent && toCenter}
    <h3>{tl('Titik pusat slick', 'Centroid of the slick')}</h3>
    {#if EN}
      <p>
        A skimmer vessel should be sent to where most of the oil is, not to the middle of the picture. That point is
        the <b>center of mass</b>: the average position, weighted by oil thickness.
      </p>
    {:else}
    <p>
      Kapal penyedot (skimmer) sebaiknya diarahkan ke tempat minyaknya paling banyak, bukan ke tengah gambar. Titik itu
      adalah <b>pusat massa</b>: rata-rata posisi, dengan bobot tebal minyak.
    </p>
    {/if}
    <Formula
      tex={String.raw`\bar x=\frac{\iint_R x\,h\,dA}{\iint_R h\,dA},\qquad \bar y=\frac{\iint_R y\,h\,dA}{\iint_R h\,dA}`}
    />
    {#if EN}
      <p class="explain">
        Think of a seesaw. The heavier child has to sit closer to the pivot to balance it. Here the "weight" of each
        cell is its oil volume (h·dA), and the "distance" is its position (x). The numerator is called the
        <b>moment</b>. Thick parts pull the centroid toward them.
      </p>
      <p class="explain">
        On the computer: <Formula display={false} tex={String.raw`\bar x\approx\sum x_i h_i\,\Delta A\big/\sum h_i\,\Delta A`} />,
        with 25 m cells. ΔA is the same for every cell, so it actually cancels out.
      </p>
    {:else}
    <p class="explain">
      Bayangkan jungkat-jungkit. Anak yang lebih berat harus duduk lebih dekat ke poros supaya seimbang. Di sini
      "berat" tiap sel adalah volume minyaknya (h·dA), dan "jarak" adalah posisinya (x). Pembilang disebut
      <b>momen</b>. Bagian yang tebal menarik titik pusat ke arahnya.
    </p>
    <p class="explain">
      Di komputer: <Formula display={false} tex={String.raw`\bar x\approx\sum x_i h_i\,\Delta A\big/\sum h_i\,\Delta A`} />,
      dengan sel 25 m. ΔA sama untuk semua sel, jadi sebenarnya ia saling coret.
    </p>
    {/if}

    <table>
      <tbody>
        <tr>
          <td><span class="dot" style:background="#f2c94c"></span>{tl('Pusat massa minyak', 'Oil center of mass')}</td>
          <td class="num">{fmtLL(cent.weighted)}</td>
        </tr>
        <tr>
          <td><span class="dot hollow"></span>{tl('Pusat bentuk (tanpa bobot tebal)', 'Shape centroid (not weighted by thickness)')}</td>
          <td class="num">{fmtLL(cent.geometric)}</td>
        </tr>
        <tr><td>{tl('Jarak kedua titik', 'Distance between the two points')}</td><td class="num">{fmt(dist(cent.weighted, cent.geometric) / 1000, 2)} km</td></tr>
        <tr>
          <td>{tl('Dari kapal ke pusat massa', 'From the tanker to the center of mass')}</td>
          <td class="num">{fmt(toCenter.d / 1000, 2)} km {tl('ke arah', 'to the')} {dirName(toCenter.b)} ({fmt(toCenter.b.deg)}°)</td>
        </tr>
      </tbody>
    </table>
    {#if EN}
      <p class="insight">
        <b>Look at the map:</b> the yellow dot (center of mass) is closer to the tanker than the white dot (shape
        centroid), because the thickest oil is near the leak source. If the skimmer were sent to the middle of the
        picture, it would mostly suck up thin sheen.
      </p>
    {:else}
    <p class="insight">
      <b>Lihat peta:</b> titik kuning (pusat massa) lebih dekat ke kapal daripada titik putih (pusat bentuk), karena
      minyak paling tebal ada di dekat sumber bocoran. Kalau skimmer dikirim ke tengah gambar, ia akan banyak menyedot
      kilau yang tipis.
    </p>
    {/if}

    <StepGuide>
      {#snippet ringkas()}
        {#if EN}
          <li><b>Weight of each cell</b> = its oil volume, h·ΔA. Total weight = V = {fmt(moments.m0, 1)} m³.</li>
          <li><b>Moment</b> = position × weight, summed up: ∬ x h dA and ∬ y h dA.</li>
          <li><b>Divide the moments by the total weight</b> → x̄ and ȳ (yellow dot).</li>
          <li><b>Compare</b> with the unweighted shape centroid (white dot): they are {fmt(dist(cent.weighted, cent.geometric) / 1000, 2)} km apart.</li>
          <li><b>Send the skimmer</b> {fmt(toCenter.d / 1000, 2)} km {dirName(toCenter.b)} of the tanker.</li>
        {:else}
        <li><b>Bobot tiap sel</b> = volume minyaknya, h·ΔA. Total bobot = V = {fmt(moments.m0, 1)} m³.</li>
        <li><b>Momen</b> = posisi × bobot, dijumlahkan: ∬ x h dA dan ∬ y h dA.</li>
        <li><b>Bagi momen dengan total bobot</b> → x̄ dan ȳ (titik kuning).</li>
        <li><b>Bandingkan</b> dengan pusat bentuk tanpa bobot (titik putih): selisihnya {fmt(dist(cent.weighted, cent.geometric) / 1000, 2)} km.</li>
        <li><b>Arahkan skimmer</b> {fmt(toCenter.d / 1000, 2)} km ke {toCenter.b.name} dari kapal.</li>
        {/if}
      {/snippet}
      {#snippet detail()}
        <li>
          {#if EN}
            <b>Step 1 · A tiny weighted average</b>
            Two cells: cell A at x = 0 m holds 3 m³, cell B at x = 100 m holds 1 m³. The center is not in the middle
            (50 m):
          {:else}
          <b>Langkah 1 · Rata-rata berbobot versi kecil</b>
          Dua sel: sel A di x = 0 m berisi 3 m³, sel B di x = 100 m berisi 1 m³. Pusatnya bukan di tengah (50 m):
          {/if}
          <Formula tex={String.raw`\bar x=\frac{0\cdot 3+100\cdot 1}{3+1}=25\ \text{m}`} />
          {tl('Titik pusat tertarik ke sel yang lebih berat.', 'The centroid is pulled toward the heavier cell.')}
        </li>
        <li>
          {#if EN}
            <b>Step 2 · From sum to integral</b>
            With thousands of cells of weight h<sub>i</sub>·ΔA:
          {:else}
          <b>Langkah 2 · Dari jumlah ke integral</b>
          Dengan ribuan sel berbobot h<sub>i</sub>·ΔA:
          {/if}
          <Formula tex={String.raw`\bar x=\frac{\sum x_i\,h_i\,\Delta A}{\sum h_i\,\Delta A}\;\xrightarrow{\Delta A\to0}\;\frac{\iint_R x\,h\,dA}{\iint_R h\,dA}`} />
          {tl('ΔA ada di pembilang dan penyebut, jadi saling coret.', 'ΔA appears in both the numerator and the denominator, so it cancels out.')}
        </li>
        <li>
          <b>{tl('Langkah 3 · Hitung tiga integral', 'Step 3 · Compute three integrals')}</b>
          {tl('Dengan sel 25 m (koordinat UTM, meter):', 'With 25 m cells (UTM coordinates, meters):')}
          <span class="num-line">
            ∬ h dA = {fmt(moments.m0, 1)} m³<br />
            ∬ x h dA = {fmtSig(moments.mx, 6)} m⁴<br />
            ∬ y h dA = {fmtSig(moments.my, 6)} m⁴
          </span>
        </li>
        <li>
          <b>{tl('Langkah 4 · Bagi', 'Step 4 · Divide')}</b>
          <span class="num-line">
            x̄ = {fmtSig(moments.mx, 6)} ÷ {fmt(moments.m0, 1)} = {fmt(cent.weighted[0])} m<br />
            ȳ = {fmtSig(moments.my, 6)} ÷ {fmt(moments.m0, 1)} = {fmt(cent.weighted[1])} m
          </span>
          {tl('Diubah ke lintang-bujur', 'Converted to latitude-longitude')}: {fmtLL(cent.weighted)}.
        </li>
        <li>
          {#if EN}
            <b>Step 5 · Shape centroid for comparison</b>
            Replace the weight h with 1, so only the shape counts:
          {:else}
          <b>Langkah 5 · Pusat bentuk sebagai pembanding</b>
          Ganti bobot h dengan 1, sehingga yang dihitung hanya bentuknya:
          {/if}
          <Formula
            tex={EN
              ? String.raw`\bar x_{\text{shape}}=\frac{\iint_R x\,dA}{\iint_R dA}`
              : String.raw`\bar x_{\text{bentuk}}=\frac{\iint_R x\,dA}{\iint_R dA}`}
          />
          {#if EN}
            The {fmt(dist(cent.weighted, cent.geometric))} m gap between the two points shows how uneven the oil thickness is.
          {:else}
          Selisih kedua titik {fmt(dist(cent.weighted, cent.geometric))} m menunjukkan seberapa tidak rata tebal minyaknya.
          {/if}
        </li>
        <li>
          <b>{tl('Langkah 6 · Jarak dan arah dari kapal', 'Step 6 · Distance and direction from the tanker')}</b>
          {#if EN}
            <span class="num-line">distance = √(Δx² + Δy²) = {fmt(toCenter.d)} m, bearing {fmt(toCenter.b.deg)}° ({dirName(toCenter.b)})</span>
          {:else}
          <span class="num-line">jarak = √(Δx² + Δy²) = {fmt(toCenter.d)} m, arah {fmt(toCenter.b.deg)}° ({toCenter.b.name})</span>
          {/if}
        </li>
      {/snippet}
    </StepGuide>
  {/if}

  <!-- ===================== TOTAL BOCORAN ===================== -->
  {#if sub === 'bocoran'}
    <h3>{tl('Total minyak yang bocor dari kapal', 'Total oil leaked from the tanker')}</h3>
    {#if EN}
      <p>
        If the leak rate were constant, total = rate × time. But the leak rate from a tank <b>keeps slowing down</b>:
        the less oil is left, the lower the pressure. So you need an integral again, this time with respect to
        <b>time</b>, not area.
      </p>
    {:else}
    <p>
      Kalau laju bocornya tetap, total = laju × waktu. Tapi laju bocor dari tangki <b>makin pelan</b>: makin sedikit
      isinya, makin kecil tekanannya. Maka kita butuh integral lagi, kali ini terhadap <b>waktu</b>, bukan luas.
    </p>
    {/if}
    <Formula
      tex={EN
        ? String.raw`V_{\text{leak}}=\int_0^T Q(t)\,dt,\qquad Q(t)=Q_0\,e^{-t/\tau}`
        : String.raw`V_{\text{bocor}}=\int_0^T Q(t)\,dt,\qquad Q(t)=Q_0\,e^{-t/\tau}`}
    />

    <label>
      {#if EN}
        Initial rate Q₀: <b>{q0} m³/h</b> ({fmt(m3ToLiter(q0) / 60)} L per minute)
      {:else}
      Laju awal Q₀: <b>{q0} m³/jam</b> ({fmt(m3ToLiter(q0) / 60)} L per menit)
      {/if}
      <input type="range" min="10" max="200" step="5" bind:value={q0} />
    </label>
    <label>
      {#if EN}
        Time constant τ: <b>{tau} h</b> (after τ hours, the rate is down to 37 %)
      {:else}
      Konstanta waktu τ: <b>{tau} jam</b> (setelah τ jam, laju tinggal 37 %)
      {/if}
      <input type="range" min="2" max="48" step="1" bind:value={tau} />
    </label>
    <label>
      {tl('Lama kebocoran T', 'Leak duration T')}: <b>{T} {tl('jam', 'h')}</b>
      <input type="range" min="1" max="72" step="1" bind:value={T} />
    </label>

    <svg viewBox="0 0 {LW} {LH}" class="chart" role="img" aria-label={tl('Gambar 5', 'Figure 5')}>
      {#each leakTraps as d, i (i)}<path {d} class="trap" />{/each}
      <path d={leakCurve} class="curve" />
      <line x1={LP.l} x2={LW - LP.r} y1={ly(0)} y2={ly(0)} class="axis" />
      <line x1={LP.l} x2={LP.l} y1={LP.t} y2={ly(0)} class="axis" />
      <text x={LP.l - 4} y={ly(q0) + 4} class="tick" text-anchor="end">{q0}</text>
      <text x={LP.l - 4} y={ly(0)} class="tick" text-anchor="end">0</text>
      <text x={LP.l} y={LH - 6} class="tick">{tl('0 jam', '0 h')}</text>
      <text x={LW - LP.r} y={LH - 6} class="tick" text-anchor="end">{T} {tl('jam', 'h')}</text>
      <text x={4} y={12} class="tick">{tl('m³/jam', 'm³/h')}</text>
    </svg>
    {#if EN}
      <p class="caption">
        <b class="fig">Figure 5 · Leak rate Q(t).</b> Orange curve = the actual rate. The area under it = the total
        leaked. Blue trapezoids = the estimate from reports every {fmt(dt, 1)} h.
      </p>
    {:else}
    <p class="caption">
      <b class="fig">Gambar 5 · Laju bocor Q(t).</b> Kurva oranye = laju sebenarnya. Luas di bawahnya = total yang
      bocor. Trapesium biru = perkiraan dari laporan tiap {fmt(dt, 1)} jam.
    </p>
    {/if}
    <label>
      {tl('Laporan laju bocor tiap', 'Leak rate reported every')}: <b>{fmt(dt, 1)} {tl('jam', 'h')}</b>
      <input type="range" min="0" max={DTS.length - 1} step="1" bind:value={dtIdx} />
    </label>

    <h4>{tl('Cara hitung eksak', 'Exact calculation')}</h4>
    {#if EN}
      <p class="explain">
        The antiderivative of <Formula display={false} tex={String.raw`e^{-t/\tau}`} /> is
        <Formula display={false} tex={String.raw`-\tau\,e^{-t/\tau}`} /> (differentiate it and you get the original back). So:
      </p>
    {:else}
    <p class="explain">
      Antiturunan dari <Formula display={false} tex={String.raw`e^{-t/\tau}`} /> adalah
      <Formula display={false} tex={String.raw`-\tau\,e^{-t/\tau}`} /> (coba turunkan, hasilnya kembali). Jadi:
    </p>
    {/if}
    <Formula
      tex={String.raw`\int_0^T Q_0 e^{-t/\tau}dt=Q_0\tau\left(1-e^{-T/\tau}\right)=${q0}\times${tau}\times\left(1-e^{-${T}/${tau}}\right)=${texNum(leakEx, 1)}\ \text{m}^3`}
    />

    <table>
      <tbody>
        <tr><td>{tl('Eksak (rumus di atas)', 'Exact (formula above)')}</td><td class="num">{fmt(m3ToLiter(leakEx))} L</td></tr>
        <tr>
          <td>{tl(`Trapesium dari laporan tiap ${fmt(dt, 1)} jam`, `Trapezoids from reports every ${fmt(dt, 1)} h`)}</td>
          <td class="num">{fmt(m3ToLiter(leakNum))} L ({leakErr >= 0 ? '+' : ''}{fmt(leakErr * 100, 2)} %)</td>
        </tr>
        <tr><td>{tl('Kalau dibiarkan selamanya (T → ∞)', 'If left leaking forever (T → ∞)')}</td><td class="num">Q₀τ = {fmt(m3ToLiter(q0 * tau))} L</td></tr>
        <tr><td>{tl('Terlihat di laut sekarang (tab Volume di peta)', 'Visible at sea now (Volume on the map tab)')}</td><td class="num">{fmt(m3ToLiter(vAtSea))} L</td></tr>
      </tbody>
    </table>
    {#if lost > 0}
      {#if EN}
        <p class="insight">
          <b>The remaining {fmt(lost * 100, 0)} %</b> of the leaked oil is no longer visible on the surface: it has
          evaporated, dissolved, or sunk. Comparing two integrals (over time and over area) gives you this important
          number. Evaporation of 20–40 % within a day is normal for light crude oil.
        </p>
      {:else}
      <p class="insight">
        <b>Selisihnya {fmt(lost * 100, 0)} %</b> dari minyak yang bocor tidak terlihat lagi di permukaan: menguap,
        larut, atau tenggelam. Membandingkan dua integral (terhadap waktu dan terhadap luas) memberi angka penting ini.
        Penguapan 20–40 % dalam sehari wajar untuk minyak mentah ringan.
      </p>
      {/if}
    {:else}
      {#if EN}
        <p class="warn">
          The total leak is smaller than the oil visible at sea. The leak model is too small: increase Q₀, τ, or T.
        </p>
      {:else}
      <p class="warn">
        Total bocoran lebih kecil daripada minyak yang terlihat di laut. Model bocornya kurang besar: naikkan Q₀, τ,
        atau T.
      </p>
      {/if}
    {/if}
    {#if EN}
      <p class="explain">
        The "forever" row is an <b>improper integral</b>: its upper limit is infinite, but the result is still an
        ordinary number, because the leak rate shrinks fast enough. A tank only holds so much.
      </p>
    {:else}
    <p class="explain">
      Baris "selamanya" adalah <b>integral tak wajar</b>: batas atasnya tak hingga, tapi hasilnya tetap angka biasa,
      karena laju bocornya mengecil cukup cepat. Isi tangki memang terbatas.
    </p>
    {/if}

    <StepGuide>
      {#snippet ringkas()}
        {#if EN}
          <li><b>The leak slows down:</b> Q(t) = Q₀e<sup>−t/τ</sup>, with Q₀ = {q0} m³/h and τ = {tau} h.</li>
          <li><b>Total = area under the curve Q(t)</b> from 0 to {T} h (Figure 5).</li>
          <li><b>Find the antiderivative:</b> −Q₀τe<sup>−t/τ</sup>.</li>
          <li><b>Plug in the limits:</b> Q₀τ(1 − e<sup>−T/τ</sup>) = {fmt(leakEx, 1)} m³ = {fmt(m3ToLiter(leakEx))} L.</li>
          <li><b>From reports every {fmt(dt, 1)} h</b> (trapezoidal rule): {fmt(m3ToLiter(leakNum))} L, error {fmt(Math.abs(leakErr) * 100, 2)} %.</li>
          <li><b>Compare with the oil at sea:</b> {lost > 0 ? `${fmt(lost * 100, 0)} % is already lost` : 'the leak model is too small'}.</li>
        {:else}
        <li><b>Laju bocor melambat:</b> Q(t) = Q₀e<sup>−t/τ</sup>, dengan Q₀ = {q0} m³/jam dan τ = {tau} jam.</li>
        <li><b>Total = luas di bawah kurva Q(t)</b> dari 0 sampai {T} jam (Gambar 5).</li>
        <li><b>Cari antiturunan:</b> −Q₀τe<sup>−t/τ</sup>.</li>
        <li><b>Masukkan batas:</b> Q₀τ(1 − e<sup>−T/τ</sup>) = {fmt(leakEx, 1)} m³ = {fmt(m3ToLiter(leakEx))} L.</li>
        <li><b>Dari laporan tiap {fmt(dt, 1)} jam</b> (trapesium): {fmt(m3ToLiter(leakNum))} L, galat {fmt(Math.abs(leakErr) * 100, 2)} %.</li>
        <li><b>Bandingkan dengan minyak di laut:</b> {lost > 0 ? `${fmt(lost * 100, 0)} % sudah hilang` : 'model bocornya terlalu kecil'}.</li>
        {/if}
      {/snippet}
      {#snippet detail()}
        <li>
          {#if EN}
            <b>Step 1 · Why integrate over time?</b>
            In a very short time dt the rate is almost constant, so the amount leaked = Q(t)·dt. Add up all the time slices:
          {:else}
          <b>Langkah 1 · Kenapa integral terhadap waktu?</b>
          Dalam waktu sangat singkat dt, laju hampir tetap, jadi yang bocor = Q(t)·dt. Jumlahkan semua potongan waktu:
          {/if}
          <Formula
            tex={EN
              ? String.raw`V=\int_0^T Q(t)\,dt\qquad\left[\tfrac{\text{m}^3}{\text{h}}\cdot\text{h}=\text{m}^3\right]`
              : String.raw`V=\int_0^T Q(t)\,dt\qquad\left[\tfrac{\text{m}^3}{\text{jam}}\cdot\text{jam}=\text{m}^3\right]`}
          />
        </li>
        <li>
          {#if EN}
            <b>Step 2 · Antiderivative</b>
            Find F(t) whose derivative is Q(t). Try F(t) = −Q₀τe<sup>−t/τ</sup>:
          {:else}
          <b>Langkah 2 · Antiturunan</b>
          Cari F(t) yang turunannya Q(t). Coba F(t) = −Q₀τe<sup>−t/τ</sup>:
          {/if}
          <Formula tex={String.raw`F'(t)=-Q_0\tau\cdot\Big(-\tfrac1\tau\Big)e^{-t/\tau}=Q_0e^{-t/\tau}=Q(t)\ \checkmark`} />
        </li>
        <li>
          <b>{tl('Langkah 3 · Teorema dasar kalkulus', 'Step 3 · Fundamental theorem of calculus')}</b>
          <Formula tex={String.raw`\int_0^T Q\,dt=F(T)-F(0)=-Q_0\tau e^{-T/\tau}+Q_0\tau=Q_0\tau\big(1-e^{-T/\tau}\big)`} />
        </li>
        <li>
          <b>{tl('Langkah 4 · Masukkan angka', 'Step 4 · Plug in the numbers')}</b>
          <span class="num-line">
            T/τ = {T}/{tau} = {fmt(T / tau, 2)} → e<sup>−{fmt(T / tau, 2)}</sup> = {fmt(Math.exp(-T / tau), 4)}<br />
            V = {q0} × {tau} × (1 − {fmt(Math.exp(-T / tau), 4)}) = {fmt(leakEx, 1)} m³ = {fmt(m3ToLiter(leakEx))} L
          </span>
        </li>
        {#if EN}
          <li>
            <b>Step 5 · If you only have reports every {fmt(dt, 1)} h</b>
            Join the reported points with straight lines, then add up the areas of the trapezoids. The first reports:
            <span class="num-line">
              {#each leakSamples as p (p.t)}t = {fmt(p.t, 1)} h: Q = {fmt(p.q, 1)} m³/h<br />{/each}
              {#if leakSamples.length > 1}
                first trapezoid = ({fmt(leakSamples[0].q, 1)} + {fmt(leakSamples[1].q, 1)}) ÷ 2 × {fmt(dt, 1)} = {fmt(((leakSamples[0].q + leakSamples[1].q) / 2) * dt, 1)} m³
              {/if}
            </span>
            Adding all the trapezoids: {fmt(leakNum, 1)} m³. The curve is concave up, so the straight lines always sit
            slightly above it and the trapezoids slightly <b>overestimate</b> the result.
          </li>
        {:else}
        <li>
          <b>Langkah 5 · Kalau hanya ada laporan tiap {fmt(dt, 1)} jam</b>
          Hubungkan titik-titik laporan dengan garis lurus, lalu jumlahkan luas trapesiumnya. Laporan pertama:
          <span class="num-line">
            {#each leakSamples as p (p.t)}t = {fmt(p.t, 1)} jam: Q = {fmt(p.q, 1)} m³/jam<br />{/each}
            {#if leakSamples.length > 1}
              trapesium pertama = ({fmt(leakSamples[0].q, 1)} + {fmt(leakSamples[1].q, 1)}) ÷ 2 × {fmt(dt, 1)} = {fmt(((leakSamples[0].q + leakSamples[1].q) / 2) * dt, 1)} m³
            {/if}
          </span>
          Semua trapesium dijumlahkan: {fmt(leakNum, 1)} m³. Kurvanya cekung ke atas, jadi garis lurus selalu sedikit di
          atasnya dan trapesium sedikit <b>melebihkan</b> hasil.
        </li>
        {/if}
        <li>
          <b>{tl('Langkah 6 · Integral tak wajar (T → ∞)', 'Step 6 · Improper integral (T → ∞)')}</b>
          <Formula tex={String.raw`\int_0^\infty Q\,dt=\lim_{T\to\infty}Q_0\tau\big(1-e^{-T/\tau}\big)=Q_0\tau=${texNum(q0 * tau)}\ \text{m}^3`} />
          {#if EN}
            After {T} h, {fmt((leakEx / (q0 * tau)) * 100, 1)} % of everything that will ever leak has already come out.
          {:else}
          Setelah {T} jam, {fmt((leakEx / (q0 * tau)) * 100, 1)} % dari semua yang akan bocor sudah keluar.
          {/if}
        </li>
        <li>
          <b>{tl('Langkah 7 · Bandingkan dua integral', 'Step 7 · Compare the two integrals')}</b>
          {#if EN}
            <span class="num-line">leaked (∫ Q dt) = {fmt(leakEx, 1)} m³ · at sea (∬ h dA) = {fmt(vAtSea, 1)} m³</span>
            {#if lost > 0}The difference, {fmt(lost * 100, 0)} %, is oil that evaporated, dissolved, or sank.{:else}There is more oil at sea than has leaked, so the leak parameters need to be increased.{/if}
          {:else}
          <span class="num-line">bocor (∫ Q dt) = {fmt(leakEx, 1)} m³ · di laut (∬ h dA) = {fmt(vAtSea, 1)} m³</span>
          {#if lost > 0}Selisihnya, {fmt(lost * 100, 0)} %, adalah minyak yang menguap, larut, atau tenggelam.{:else}Minyak di laut lebih banyak daripada yang bocor, jadi parameter bocornya perlu dinaikkan.{/if}
          {/if}
        </li>
      {/snippet}
    </StepGuide>
  {/if}

  <!-- ===================== BOOM ===================== -->
  {#if sub === 'boom' && flux && tr}
    <h3>{tl('Minyak yang lolos lewat boom', 'Oil that gets past the boom')}</h3>
    {#if EN}
      <p>
        A boom is a long floating barrier used to contain oil. To find out how much oil <b>flows across</b> a line each
        second (called the <b>flux</b>), you add up along that line:
      </p>
    {:else}
    <p>
      Boom adalah pelampung panjang untuk membendung minyak. Untuk tahu seberapa banyak minyak yang <b>mengalir
        melewati</b> sebuah garis tiap detik (disebut <b>fluks</b>), kita jumlahkan sepanjang garis itu:
    </p>
    {/if}
    <Formula tex={String.raw`F=\int_a^b h(s)\,u\,ds\qquad\left[\text{m}\cdot\tfrac{\text{m}}{\text{s}}\cdot\text{m}=\tfrac{\text{m}^3}{\text{s}}\right]`} />
    {#if EN}
      <p class="explain">
        It's like counting people passing through a station gate: gate width × crowd density × walking speed. Here
        <i>h</i> is the oil thickness at point <i>s</i> on the line, and <i>u</i> is the speed of the current crossing
        the line. This is a <b>line integral</b>: you add up along a line, not over an area.
      </p>
    {:else}
    <p class="explain">
      Mirip menghitung orang yang lewat pintu stasiun: lebar pintu × kepadatan orang × kecepatan jalan. Di sini
      <i>h</i> adalah tebal minyak di titik <i>s</i> pada garis, dan <i>u</i> kecepatan arus yang menembus garis.
      Ini <b>integral garis</b>: kita menjumlah sepanjang garis, bukan di atas luasan.
    </p>
    {/if}

    <label>
      {#if EN}
        Boom distance from the tanker: <b>{fmt(boomAlong, 1)} km</b> along the drift
      {:else}
      Jarak boom dari kapal: <b>{fmt(boomAlong, 1)} km</b> searah drift
      {/if}
      <input type="range" min="0.5" max="16" step="0.1" bind:value={boomAlong} />
    </label>
    <label>
      {tl('Geser boom melintang', 'Shift the boom sideways')}: <b>{boomShift >= 0 ? '+' : ''}{fmt(boomShift, 1)} km</b>
      <input type="range" min="-1.8" max="1.8" step="0.1" bind:value={boomShift} />
    </label>
    <label>
      {tl('Panjang boom', 'Boom length')}: <b>{fmt(boomLen, 1)} km</b>
      <input type="range" min="0.2" max="5" step="0.1" bind:value={boomLen} />
    </label>
    <label>
      {tl('Kecepatan arus u', 'Current speed u')}: <b>{fmt(current, 2)} m/s</b> ({fmt(current * 1.944, 1)} {tl('knot', 'knots')})
      <input type="range" min="0.05" max="1" step="0.01" bind:value={current} />
    </label>

    <svg viewBox="0 0 {BW} {BH}" class="chart" role="img" aria-label={tl('Gambar 6', 'Figure 6')}>
      {#each [0, 100, 200] as t (t)}
        <line x1={BP.l} x2={BW - BP.r} y1={by(t)} y2={by(t)} class="gridline" />
        <text x={BP.l - 4} y={by(t) + 3} class="tick" text-anchor="end">{t}</text>
      {/each}
      <rect
        x={bx(boomShift * 1000 - (boomLen * 1000) / 2)}
        width={bx(boomShift * 1000 + (boomLen * 1000) / 2) - bx(boomShift * 1000 - (boomLen * 1000) / 2)}
        y={BP.t}
        height={by(0) - BP.t}
        class="boomzone"
      />
      <path d={boomPaths.outside} class="out" />
      <path d={boomPaths.inside} class="in" />
      <line x1={BP.l} x2={BW - BP.r} y1={by(0)} y2={by(0)} class="axis" />
      <text x={BP.l} y={BH - 6} class="tick">−{HALF / 1000} km ({tl('kiri', 'left')})</text>
      <text x={bx(0)} y={BH - 6} class="tick" text-anchor="middle">{tl('sumbu drift', 'drift axis')}</text>
      <text x={BW - BP.r} y={BH - 6} class="tick" text-anchor="end">+{HALF / 1000} km ({tl('kanan', 'right')})</text>
      <text x={4} y={12} class="tick">µm</text>
    </svg>
    {#if EN}
      <p class="caption">
        <b class="fig">Figure 6 · Oil thickness h(s) along the counting line.</b> The counting line is the dashed blue
        line on the map, perpendicular to the drift direction. Orange = the part that hits the boom, blue = the part
        that passes outside the ends of the boom. Area of the whole graph = ∫h ds = {fmtSig(flux.section, 3)} m².
      </p>
    {:else}
    <p class="caption">
      <b class="fig">Gambar 6 · Tebal minyak h(s) sepanjang garis hitung.</b> Garis hitung adalah garis putus-putus
      biru di peta, tegak lurus arah drift. Oranye = bagian yang menabrak boom, biru = bagian yang lewat di luar ujung
      boom. Luas seluruh grafik = ∫h ds = {fmtSig(flux.section, 3)} m².
    </p>
    {/if}

    <h4>{tl('Integralnya dipecah menjadi tiga bagian', 'Split the integral into three parts')}</h4>
    <Formula
      tex={EN
        ? String.raw`\int_a^b h\,u\,ds=\underbrace{\int_{\text{left}}}_{\text{around the end}}+\underbrace{\int_{\text{boom}}}_{\text{hits the boom}}+\underbrace{\int_{\text{right}}}_{\text{around the end}}`
        : String.raw`\int_a^b h\,u\,ds=\underbrace{\int_{\text{kiri}}}_{\text{lewat ujung}}+\underbrace{\int_{\text{boom}}}_{\text{menabrak boom}}+\underbrace{\int_{\text{kanan}}}_{\text{lewat ujung}}`}
    />
    <table>
      <tbody>
        <tr><td>{tl('Total fluks yang melewati garis', 'Total flux across the line')}</td><td class="num">{fmt(perHourL(flux.toBoom + flux.aroundEnds))} {tl('L/jam', 'L/h')}</td></tr>
        <tr><td>{tl('Lewat di luar ujung boom', 'Passes around the ends of the boom')}</td><td class="num">{fmt(perHourL(flux.aroundEnds))} {tl('L/jam', 'L/h')}</td></tr>
        <tr><td>{tl('Menabrak boom', 'Hits the boom')}</td><td class="num">{fmt(perHourL(flux.toBoom))} {tl('L/jam', 'L/h')}</td></tr>
        <tr>
          <td>{tl(`· lolos di bawah boom (${fmt(leakFrac * 100, 0)} %)`, `· escapes under the boom (${fmt(leakFrac * 100, 0)} %)`)}</td>
          <td class="num" class:bad={flux.underBoom > 0}>{fmt(perHourL(flux.underBoom))} {tl('L/jam', 'L/h')}</td>
        </tr>
        <tr class="hl"><td>{tl('· tertahan', '· held back')}</td><td class="num">{fmt(perHourL(flux.held))} {tl('L/jam', 'L/h')}</td></tr>
      </tbody>
    </table>
    {#if flux.toBoom + flux.aroundEnds > 0}
      {#if EN}
        <p class="insight">
          The boom holds back <b>{fmt((flux.held / (flux.toBoom + flux.aroundEnds)) * 100, 0)} %</b> of the oil passing by.
          {#if current > 0.35}
            A current above about 0.35 m/s (0.7 knots) drags oil under the boom. In the field, booms are set at an
            angle to the current so the speed crossing them is lower.
          {:else if flux.aroundEnds > flux.toBoom}
            Most of the oil passes around the ends of the boom. Try shifting or lengthening the boom toward the thick
            part in Figure 6.
          {:else}
            The current is slow enough, so the boom works well. Try raising the current above 0.35 m/s.
          {/if}
        </p>
      {:else}
      <p class="insight">
        Boom menahan <b>{fmt((flux.held / (flux.toBoom + flux.aroundEnds)) * 100, 0)} %</b> minyak yang lewat.
        {#if current > 0.35}
          Arus di atas ±0,35 m/s (0,7 knot) membuat minyak terseret ke bawah boom. Di lapangan, boom dipasang
          miring terhadap arus supaya kecepatan yang menembusnya lebih kecil.
        {:else if flux.aroundEnds > flux.toBoom}
          Sebagian besar minyak lewat di luar ujung boom. Coba geser atau perpanjang boom ke bagian yang tebal di
          Gambar 6.
        {:else}
          Arus cukup pelan, jadi boom bekerja baik. Coba naikkan arus di atas 0,35 m/s.
        {/if}
      </p>
      {/if}
    {:else}
      <p class="warn">
        {tl(
          'Garis ini tidak memotong minyak. Geser jarak boom dari kapal.',
          "This line doesn't cross any oil. Change the boom's distance from the tanker.",
        )}
      </p>
    {/if}
    {#if EN}
      <p class="muted small">
        The boom leakage model here is simple: 0 % escapes below 0.35 m/s, rising linearly to 100 % at 0.7 m/s. The
        current is assumed to be perpendicular to the line and the same all along it.
      </p>
    {:else}
    <p class="muted small">
      Model kebocoran boom di sini sederhana: 0 % lolos di bawah 0,35 m/s, naik lurus sampai 100 % pada 0,7 m/s.
      Arus dianggap tegak lurus garis dan sama di sepanjang garis.
    </p>
    {/if}

    <StepGuide>
      {#snippet ringkas()}
        {#if EN}
          <li><b>Draw a counting line</b> {(2 * HALF) / 1000} km across the drift direction, {fmt(boomAlong, 1)} km from the tanker.</li>
          <li><b>Read the thickness h(s)</b> along the line (Figure 6).</li>
          <li><b>Cross-section area</b> = ∫ h ds = {fmtSig(flux.section, 3)} m².</li>
          <li><b>Flux = cross-section × current</b> = {fmtSig(flux.section, 3)} × {fmt(current, 2)} = {fmtSig(flux.section * current, 3)} m³/s = {fmt(perHourL(flux.section * current))} L/h.</li>
          <li><b>Split into three parts:</b> around the left end, around the right end, and hitting the boom.</li>
          <li><b>Of the oil that hits it,</b> {fmt(leakFrac * 100, 0)} % escapes under the boom. The rest is held back: {fmt(perHourL(flux.held))} L/h.</li>
        {:else}
        <li><b>Tarik garis hitung</b> {(2 * HALF) / 1000} km melintang arah drift, {fmt(boomAlong, 1)} km dari kapal.</li>
        <li><b>Baca tebal h(s)</b> di sepanjang garis (Gambar 6).</li>
        <li><b>Luas penampang</b> = ∫ h ds = {fmtSig(flux.section, 3)} m².</li>
        <li><b>Fluks = penampang × arus</b> = {fmtSig(flux.section, 3)} × {fmt(current, 2)} = {fmtSig(flux.section * current, 3)} m³/s = {fmt(perHourL(flux.section * current))} L/jam.</li>
        <li><b>Pecah jadi tiga bagian:</b> lewat ujung kiri, lewat ujung kanan, dan menabrak boom.</li>
        <li><b>Dari yang menabrak,</b> {fmt(leakFrac * 100, 0)} % lolos di bawah boom. Sisanya tertahan: {fmt(perHourL(flux.held))} L/jam.</li>
        {/if}
      {/snippet}
      {#snippet detail()}
        <li>
          {#if EN}
            <b>Step 1 · What is flux?</b>
            Take a piece of the line of length ds. In 1 second the current moves the oil a distance u, so the oil passing
            that piece forms a small box: thickness h × length ds × shift u.
          {:else}
          <b>Langkah 1 · Apa itu fluks?</b>
          Ambil potongan garis sepanjang ds. Dalam 1 detik arus menggeser minyak sejauh u, jadi minyak yang lewat potongan
          itu berbentuk balok kecil: tebal h × panjang ds × geser u.
          {/if}
          <Formula tex={String.raw`dF=h\,u\,ds\qquad\left[\text{m}\cdot\tfrac{\text{m}}{\text{s}}\cdot\text{m}=\tfrac{\text{m}^3}{\text{s}}\right]`} />
        </li>
        <li>
          {#if EN}
            <b>Step 2 · Riemann sum along the line</b>
            The {(2 * HALF) / 1000} km line is split into {tr.s.length} pieces, Δs = {fmt(tr.ds)} m:
          {:else}
          <b>Langkah 2 · Jumlah Riemann sepanjang garis</b>
          Garis {(2 * HALF) / 1000} km dibagi menjadi {tr.s.length} potongan, Δs = {fmt(tr.ds)} m:
          {/if}
          <Formula tex={String.raw`\int_a^b h\,ds\approx\sum_{k=1}^{${tr.s.length}} h(s_k)\,\Delta s=${texNum(flux.section, 2)}\ \text{m}^2`} />
        </li>
        <li>
          <b>{tl('Langkah 3 · Konstanta u keluar dari integral', 'Step 3 · The constant u comes out of the integral')}</b>
          {tl('Arus dianggap sama di seluruh garis:', 'The current is assumed to be the same along the whole line:')}
          <Formula tex={String.raw`F=\int_a^b h\,u\,ds=u\int_a^b h\,ds=${texNum(current, 2)}\times${texNum(flux.section, 2)}=${texNum(flux.section * current, 3)}\ \tfrac{\text{m}^3}{\text{s}}`} />
        </li>
        <li>
          {#if EN}
            <b>Step 4 · Convert to liters per hour</b>
            <span class="num-line">1 m³/s = 1,000 L × 3,600 s/h = 3,600,000 L/h → {fmt(perHourL(flux.section * current))} L/h</span>
          {:else}
          <b>Langkah 4 · Ubah ke liter per jam</b>
          <span class="num-line">1 m³/s = 1.000 L × 3.600 s/jam = 3.600.000 L/jam → {fmt(perHourL(flux.section * current))} L/jam</span>
          {/if}
        </li>
        {#if EN}
          <li>
            <b>Step 5 · Split the integral at the ends of the boom</b>
            The boom covers s from {fmt(boomShift * 1000 - boomLen * 500)} m to {fmt(boomShift * 1000 + boomLen * 500)} m.
            An integration interval can be split at any point (additivity):
            <span class="num-line">
              hits the boom: {fmt(perHourL(flux.toBoom))} L/h<br />
              passes around the ends: {fmt(perHourL(flux.aroundEnds))} L/h<br />
              total: {fmt(perHourL(flux.toBoom + flux.aroundEnds))} L/h ✓
            </span>
          </li>
          <li>
            <b>Step 6 · The part that escapes under the boom</b>
            At a current of {fmt(current, 2)} m/s, {fmt(leakFrac * 100, 0)} % of the oil that hits the boom is dragged under it:
            <span class="num-line">held back = {fmt(perHourL(flux.toBoom))} × (1 − {fmt(leakFrac, 2)}) = {fmt(perHourL(flux.held))} L/h</span>
          </li>
        {:else}
        <li>
          <b>Langkah 5 · Pecah integral di ujung boom</b>
          Boom menutup s dari {fmt(boomShift * 1000 - boomLen * 500)} m sampai {fmt(boomShift * 1000 + boomLen * 500)} m.
          Selang integral boleh dipecah di titik mana pun (sifat aditif):
          <span class="num-line">
            menabrak boom: {fmt(perHourL(flux.toBoom))} L/jam<br />
            lewat di luar ujung: {fmt(perHourL(flux.aroundEnds))} L/jam<br />
            jumlah: {fmt(perHourL(flux.toBoom + flux.aroundEnds))} L/jam ✓
          </span>
        </li>
        <li>
          <b>Langkah 6 · Bagian yang lolos di bawah boom</b>
          Pada arus {fmt(current, 2)} m/s, {fmt(leakFrac * 100, 0)} % dari yang menabrak terseret ke bawah boom:
          <span class="num-line">tertahan = {fmt(perHourL(flux.toBoom))} × (1 − {fmt(leakFrac, 2)}) = {fmt(perHourL(flux.held))} L/jam</span>
        </li>
        {/if}
      {/snippet}
    </StepGuide>
  {/if}
</section>

<style>
  section {
    display: flex;
    flex-direction: column;
    gap: 10px;
    line-height: 1.55;
  }
  h3 {
    margin: 4px 0 0;
    font-size: 15px;
  }
  h4 {
    margin: 4px 0 0;
    font-size: 13.5px;
  }
  p {
    margin: 0;
  }
  .muted {
    color: var(--muted);
  }
  .small {
    font-size: 12px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  select {
    background: var(--panel-2);
    color: var(--text);
    border: 1px solid var(--line);
    border-radius: 6px;
    min-height: 36px;
    padding: 0 10px;
    font: inherit;
    cursor: pointer;
  }
  label input[type='range'] {
    width: 100%;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .chips button {
    min-height: 36px;
    padding: 0 12px;
    font-size: 13px;
  }
  .chips button.on {
    border-color: var(--accent);
    color: var(--accent);
  }
  .calc {
    background: var(--panel-2);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 8px 12px;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }
  .calc .result {
    margin-top: 4px;
    font-size: 15px;
    color: var(--accent);
  }
  .explain {
    font-size: 13.5px;
  }
  .insight {
    background: color-mix(in srgb, var(--accent) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--accent) 35%, transparent);
    border-radius: 8px;
    padding: 8px 12px;
    font-size: 13.5px;
  }
  .warn {
    color: var(--danger);
    font-size: 13px;
  }
  .bad {
    color: var(--danger);
  }
  tr.hl td {
    color: var(--accent);
    font-weight: 600;
  }
  .swatch {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 2px;
    margin-right: 6px;
    vertical-align: -1px;
  }
  .dot {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    margin-right: 6px;
    vertical-align: -1px;
  }
  .dot.hollow {
    border: 2px solid #fff;
    width: 6px;
    height: 6px;
  }
  .chart {
    width: 100%;
    height: auto;
    background: #0b1a24;
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  .chart .curve {
    fill: none;
    stroke: #f2994a;
    stroke-width: 2.2;
  }
  .chart .trap {
    fill: #4a90b8;
    fill-opacity: 0.55;
    stroke: #4a90b8;
    stroke-width: 0.8;
  }
  .chart .axis {
    stroke: #8b9aa6;
  }
  .chart .gridline {
    stroke: #2e4350;
  }
  .chart .tick {
    fill: #8b9aa6;
    font-size: 10px;
  }
  .chart .in {
    fill: #ff8c42;
  }
  .chart .out {
    fill: #4a90b8;
  }
  .chart .boomzone {
    fill: #ff8c42;
    fill-opacity: 0.08;
  }
  .caption {
    font-size: 12.5px;
    color: var(--muted);
    line-height: 1.45;
    margin-top: -4px;
  }
  .fig {
    color: var(--text);
  }
</style>
