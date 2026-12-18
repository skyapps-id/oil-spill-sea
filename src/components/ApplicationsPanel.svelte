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
    { id: 'massa', label: 'Massa' },
    { id: 'dispersan', label: 'Dispersan' },
    { id: 'pusat', label: 'Titik pusat' },
    { id: 'bocoran', label: 'Total bocoran' },
    { id: 'boom', label: 'Boom' },
  ];
  let sub = $state<Sub>('massa');

  /** Cakupan perhitungan: semua patch atau satu patch. */
  let scope = $state<string>('all');
  const scoped = $derived(scope === 'all' ? patches : patches.filter((p) => p.id === scope));
  const scopeName = $derived(scope === 'all' ? 'semua patch' : scoped[0].name);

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
    return `${Math.abs(lat).toFixed(4)}° ${lat < 0 ? 'LS' : 'LU'}, ${Math.abs(lon).toFixed(4)}° ${lon < 0 ? 'BB' : 'BT'}`;
  };
  const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  // ================= 1. Massa =================
  const OILS = [
    { name: 'Bensin', rho: 0.74 },
    { name: 'Solar', rho: 0.84 },
    { name: 'Minyak mentah ringan', rho: 0.85 },
    { name: 'Minyak mentah berat', rho: 0.93 },
    { name: 'Bahan bakar kapal (MFO)', rho: 0.98 },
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
      list.push({ kind: 'point', at: cent.geometric, color: '#ffffff', label: 'Pusat bentuk', hollow: true });
      list.push({ kind: 'point', at: cent.weighted, color: '#f2c94c', label: 'Pusat massa minyak' });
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
        label: `Garis hitung fluks (${(2 * HALF) / 1000} km)`,
      });
      list.push({ kind: 'line', pts: [p(c - half), p(c + half)], color: '#ff8c42', weight: 5, label: 'Boom' });
    }
    onannotate(list, key);
  });
</script>

<section>
  <p class="muted">
    Volume minyak dari tab "Volume di peta" baru langkah pertama. Di lapangan, tim penanggulangan memakai integral untuk
    pertanyaan lanjutan berikut. Semua angka berasal dari skenario simulasi.
  </p>

  <div class="pills" role="tablist" aria-label="Penerapan integral">
    {#each SUBS as s (s.id)}
      <button role="tab" aria-selected={sub === s.id} class:on={sub === s.id} onclick={() => (sub = s.id)}>
        {s.label}
      </button>
    {/each}
  </div>

  {#if sub === 'massa' || sub === 'dispersan' || sub === 'pusat'}
    <label class="row">
      Hitung untuk
      <select bind:value={scope}>
        <option value="all">Semua patch</option>
        {#each patches as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
      </select>
    </label>
  {/if}

  <!-- ===================== MASSA ===================== -->
  {#if sub === 'massa'}
    <h3>Massa minyak (ton)</h3>
    <p>
      Laporan resmi dan klaim asuransi memakai <b>ton</b>, bukan liter. Massa = massa jenis × volume. Massa jenis ρ
      (dibaca "rho") adalah berat 1 liter minyak.
    </p>
    <Formula tex={String.raw`M=\iint_R \rho\,h(x,y)\,dA=\rho\iint_R h(x,y)\,dA=\rho\,V`} />
    <p class="explain">
      ρ sama di semua titik, jadi boleh <b>dikeluarkan dari integral</b> (aturan konstanta). Kita tidak perlu
      menghitung integral baru, cukup pakai volume yang sudah ada lalu kalikan ρ.
    </p>

    <div class="chips">
      {#each OILS as o (o.name)}
        <button class:on={rho === o.rho} onclick={() => (rho = o.rho)}>{o.name} · {fmt(o.rho, 2)}</button>
      {/each}
    </div>
    <label>
      Massa jenis ρ: <b>{fmt(rho, 2)} kg/L</b>
      <input type="range" min="0.7" max="1" step="0.01" bind:value={rho} />
    </label>

    <div class="calc">
      <div>V ({scopeName}) = {fmt(vNom, 1)} m³ = {fmt(m3ToLiter(vNom))} L</div>
      <div>1 kg/L = 1.000 kg/m³ = 1 ton/m³, jadi M = {fmt(rho, 2)} × {fmt(vNom, 1)}</div>
      <div class="result">M = <b>{fmt(massTon(vNom, rho), 1)} ton</b></div>
    </div>
    <table>
      <tbody>
        <tr><td>Rentang dari tebal (min–maks)</td><td class="num">{fmt(massTon(vMin, rho), 1)} – {Number.isFinite(vMax) ? fmt(massTon(vMax, rho), 1) : 'tanpa batas'} ton</td></tr>
        <tr><td>Rentang dari jenis minyak (ρ 0,74–0,98)</td><td class="num">{fmt(massTon(vNom, 0.74), 1)} – {fmt(massTon(vNom, 0.98), 1)} ton</td></tr>
      </tbody>
    </table>
    <p class="insight">
      <b>Pelajaran:</b> salah menebak jenis minyak hanya menggeser hasil sekitar ±15 %, tapi salah menebak tebal bisa
      10 kali lipat. Jadi untuk hasil yang lebih teliti, yang perlu diperbaiki adalah pengukuran tebal, bukan ρ.
    </p>

    <StepGuide>
      {#snippet ringkas()}
        <li><b>Ambil volume</b> dari tab Volume di peta: V = {fmt(vNom, 1)} m³ ({scopeName}).</li>
        <li><b>ρ sama di mana-mana,</b> jadi keluar dari integral: ∬ ρh dA = ρ ∬ h dA = ρV.</li>
        <li><b>Samakan satuan:</b> 1 kg/L = 1 ton/m³.</li>
        <li><b>Kalikan:</b> {fmt(rho, 2)} × {fmt(vNom, 1)} = {fmt(massTon(vNom, rho), 1)} ton.</li>
        <li><b>Tulis rentangnya,</b> karena tebal minyak hanya ditaksir dari warna.</li>
      {/snippet}
      {#snippet detail()}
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
      {/snippet}
    </StepGuide>
  {/if}

  <!-- ===================== DISPERSAN ===================== -->
  {#if sub === 'dispersan'}
    <h3>Kebutuhan dispersan</h3>
    <p>
      Dispersan adalah cairan yang disemprotkan dari pesawat atau kapal supaya minyak pecah menjadi butiran kecil dan
      larut ke kolom air. Takarannya memakai rasio dispersan : minyak (DOR), umumnya 1:20.
    </p>
    <p>
      Lapisan <b>kilau terlalu tipis</b>: semprotan malah jatuh ke air. Jadi yang disemprot hanya kelas yang cukup
      tebal, dan integralnya cukup dihitung di wilayah itu saja:
    </p>
    <Formula tex={String.raw`D=\frac{1}{\text{DOR}}\iint_{R_{\text{semprot}}} h\,dA`} />

    <div class="chips">
      {#each THICKNESS_CLASSES as c (c.id)}
        <button class:on={sprayIds.includes(c.id)} onclick={() => toggleSpray(c.id)}>
          <span class="swatch" style:background={c.color}></span>{c.name.split(' (')[0]}
        </button>
      {/each}
    </div>
    {#if sprayIds.includes(1)}
      <p class="warn">Kilau ikut disemprot: di lapangan ini pemborosan, karena lapisannya terlalu tipis.</p>
    {/if}
    <label>
      Rasio dispersan : minyak = <b>1 : {dor}</b>
      <input type="range" min="10" max="50" step="1" bind:value={dor} />
    </label>

    <div class="calc">
      <div>Luas yang disemprot = {fmtArea(aSpray)}</div>
      <div>Volume minyak di wilayah itu = ∬ h dA = {fmt(vSpray, 1)} m³ = {fmt(m3ToLiter(vSpray))} L</div>
      <div class="result">
        Dispersan = {fmt(m3ToLiter(vSpray))} ÷ {dor} = <b>{fmt(m3ToLiter(dispersantM3))} L</b> ≈
        <b>{fmt(Math.ceil(m3ToDrum(dispersantM3)))} drum</b> 200 L
      </div>
    </div>

    <h4>Bonus: tebal rata-rata = integral ÷ luas</h4>
    <Formula
      tex={String.raw`\bar h=\frac{1}{A}\iint_{R_{\text{semprot}}} h\,dA=\frac{${texNum(vSpray, 1)}\ \text{m}^3}{${texNum(aSpray)}\ \text{m}^2}=${texNum(hMeanUm, 1)}\ \mu\text{m}`}
    />
    <p class="explain">
      Ini rumus umum <b>nilai rata-rata</b> dengan integral: jumlahkan semuanya, lalu bagi dengan luasnya. Sama
      seperti rata-rata nilai rapor, hanya saja yang dijumlahkan kontinu. Dosis rata-rata di wilayah ini sekitar
      {fmt(aSpray > 0 ? m3ToLiter(dispersantM3) / (aSpray / 1e4) : 0, 1)} L dispersan per hektar.
    </p>

    <StepGuide>
      {#snippet ringkas()}
        <li><b>Pilih wilayah semprot:</b> hanya kelas yang cukup tebal ({sprayRows.map((r) => r.c.name.split(' (')[0]).join(', ') || 'belum ada'}).</li>
        <li><b>Hitung volume minyak di wilayah itu:</b> ∬ h dA = {fmt(vSpray, 1)} m³.</li>
        <li><b>Bagi dengan rasio:</b> {fmt(m3ToLiter(vSpray))} L ÷ {dor} = {fmt(m3ToLiter(dispersantM3))} L dispersan.</li>
        <li><b>Bulatkan ke atas</b> ke drum 200 L: {fmt(Math.ceil(m3ToDrum(dispersantM3)))} drum.</li>
        <li><b>Bonus:</b> tebal rata-rata = volume ÷ luas = {fmt(hMeanUm, 1)} µm.</li>
      {/snippet}
      {#snippet detail()}
        <li>
          <b>Langkah 1 · Daerah integrasi</b>
          Wilayah semprot adalah gabungan beberapa kelas yang tidak saling tumpang tindih. Integral atas gabungan =
          jumlah integral tiap bagian (sifat aditif):
          <Formula tex={String.raw`\iint_{R_1\cup R_2} h\,dA=\iint_{R_1} h\,dA+\iint_{R_2} h\,dA`} />
        </li>
        <li>
          <b>Langkah 2 · Hitung tiap kelas</b>
          Di dalam satu kelas tebalnya dianggap rata (tebal wakil), jadi integralnya cukup luas × tebal:
          <span class="num-line">
            {#each sprayRows as r (r.c.id)}
              {r.c.name.split(' (')[0]}: {fmtArea(r.a)} × {fmt(r.c.nominalUm, 2)} µm = {fmt(r.v, 1)} m³<br />
            {:else}
              Belum ada kelas yang dipilih.
            {/each}
          </span>
        </li>
        <li>
          <b>Langkah 3 · Jumlahkan</b>
          <span class="num-line">∬ h dA = {fmt(vSpray, 1)} m³ = {fmt(m3ToLiter(vSpray))} L</span>
        </li>
        <li>
          <b>Langkah 4 · Konstanta 1/DOR</b>
          Rasio 1 : {dor} artinya 1 L dispersan untuk {dor} L minyak. Konstanta ini boleh ditaruh di luar integral:
          <Formula tex={String.raw`D=\frac{1}{${dor}}\iint_{R} h\,dA=\frac{${texNum(m3ToLiter(vSpray))}\ \text{L}}{${dor}}=${texNum(m3ToLiter(dispersantM3))}\ \text{L}`} />
        </li>
        <li>
          <b>Langkah 5 · Bulatkan ke atas</b>
          {fmt(m3ToLiter(dispersantM3))} ÷ 200 = {fmt(m3ToDrum(dispersantM3), 2)}, jadi siapkan {fmt(Math.ceil(m3ToDrum(dispersantM3)))} drum.
          Bulatkan ke atas, bukan ke bawah: kekurangan dispersan di tengah laut lebih mahal daripada sisa satu drum.
        </li>
        <li>
          <b>Langkah 6 · Nilai rata-rata</b>
          <Formula tex={String.raw`\bar h=\frac{1}{A}\iint_R h\,dA=${texNum(hMeanUm, 1)}\ \mu\text{m}`} />
          Angka ini selalu berada di antara tebal paling tipis dan paling tebal di wilayah itu. Ini cara cepat untuk
          mengecek hitunganmu.
        </li>
      {/snippet}
    </StepGuide>
  {/if}

  <!-- ===================== TITIK PUSAT ===================== -->
  {#if sub === 'pusat' && cent && toCenter}
    <h3>Titik pusat slick</h3>
    <p>
      Kapal penyedot (skimmer) sebaiknya diarahkan ke tempat minyaknya paling banyak, bukan ke tengah gambar. Titik itu
      adalah <b>pusat massa</b>: rata-rata posisi, dengan bobot tebal minyak.
    </p>
    <Formula
      tex={String.raw`\bar x=\frac{\iint_R x\,h\,dA}{\iint_R h\,dA},\qquad \bar y=\frac{\iint_R y\,h\,dA}{\iint_R h\,dA}`}
    />
    <p class="explain">
      Bayangkan jungkat-jungkit. Anak yang lebih berat harus duduk lebih dekat ke poros supaya seimbang. Di sini
      "berat" tiap sel adalah volume minyaknya (h·dA), dan "jarak" adalah posisinya (x). Pembilang disebut
      <b>momen</b>. Bagian yang tebal menarik titik pusat ke arahnya.
    </p>
    <p class="explain">
      Di komputer: <Formula display={false} tex={String.raw`\bar x\approx\sum x_i h_i\,\Delta A\big/\sum h_i\,\Delta A`} />,
      dengan sel 25 m. ΔA sama untuk semua sel, jadi sebenarnya ia saling coret.
    </p>

    <table>
      <tbody>
        <tr>
          <td><span class="dot" style:background="#f2c94c"></span>Pusat massa minyak</td>
          <td class="num">{fmtLL(cent.weighted)}</td>
        </tr>
        <tr>
          <td><span class="dot hollow"></span>Pusat bentuk (tanpa bobot tebal)</td>
          <td class="num">{fmtLL(cent.geometric)}</td>
        </tr>
        <tr><td>Jarak kedua titik</td><td class="num">{fmt(dist(cent.weighted, cent.geometric) / 1000, 2)} km</td></tr>
        <tr>
          <td>Dari kapal ke pusat massa</td>
          <td class="num">{fmt(toCenter.d / 1000, 2)} km ke arah {toCenter.b.name} ({fmt(toCenter.b.deg)}°)</td>
        </tr>
      </tbody>
    </table>
    <p class="insight">
      <b>Lihat peta:</b> titik kuning (pusat massa) lebih dekat ke kapal daripada titik putih (pusat bentuk), karena
      minyak paling tebal ada di dekat sumber bocoran. Kalau skimmer dikirim ke tengah gambar, ia akan banyak menyedot
      kilau yang tipis.
    </p>

    <StepGuide>
      {#snippet ringkas()}
        <li><b>Bobot tiap sel</b> = volume minyaknya, h·ΔA. Total bobot = V = {fmt(moments.m0, 1)} m³.</li>
        <li><b>Momen</b> = posisi × bobot, dijumlahkan: ∬ x h dA dan ∬ y h dA.</li>
        <li><b>Bagi momen dengan total bobot</b> → x̄ dan ȳ (titik kuning).</li>
        <li><b>Bandingkan</b> dengan pusat bentuk tanpa bobot (titik putih): selisihnya {fmt(dist(cent.weighted, cent.geometric) / 1000, 2)} km.</li>
        <li><b>Arahkan skimmer</b> {fmt(toCenter.d / 1000, 2)} km ke {toCenter.b.name} dari kapal.</li>
      {/snippet}
      {#snippet detail()}
        <li>
          <b>Langkah 1 · Rata-rata berbobot versi kecil</b>
          Dua sel: sel A di x = 0 m berisi 3 m³, sel B di x = 100 m berisi 1 m³. Pusatnya bukan di tengah (50 m):
          <Formula tex={String.raw`\bar x=\frac{0\cdot 3+100\cdot 1}{3+1}=25\ \text{m}`} />
          Titik pusat tertarik ke sel yang lebih berat.
        </li>
        <li>
          <b>Langkah 2 · Dari jumlah ke integral</b>
          Dengan ribuan sel berbobot h<sub>i</sub>·ΔA:
          <Formula tex={String.raw`\bar x=\frac{\sum x_i\,h_i\,\Delta A}{\sum h_i\,\Delta A}\;\xrightarrow{\Delta A\to0}\;\frac{\iint_R x\,h\,dA}{\iint_R h\,dA}`} />
          ΔA ada di pembilang dan penyebut, jadi saling coret.
        </li>
        <li>
          <b>Langkah 3 · Hitung tiga integral</b>
          Dengan sel 25 m (koordinat UTM, meter):
          <span class="num-line">
            ∬ h dA = {fmt(moments.m0, 1)} m³<br />
            ∬ x h dA = {fmtSig(moments.mx, 6)} m⁴<br />
            ∬ y h dA = {fmtSig(moments.my, 6)} m⁴
          </span>
        </li>
        <li>
          <b>Langkah 4 · Bagi</b>
          <span class="num-line">
            x̄ = {fmtSig(moments.mx, 6)} ÷ {fmt(moments.m0, 1)} = {fmt(cent.weighted[0])} m<br />
            ȳ = {fmtSig(moments.my, 6)} ÷ {fmt(moments.m0, 1)} = {fmt(cent.weighted[1])} m
          </span>
          Diubah ke lintang-bujur: {fmtLL(cent.weighted)}.
        </li>
        <li>
          <b>Langkah 5 · Pusat bentuk sebagai pembanding</b>
          Ganti bobot h dengan 1, sehingga yang dihitung hanya bentuknya:
          <Formula tex={String.raw`\bar x_{\text{bentuk}}=\frac{\iint_R x\,dA}{\iint_R dA}`} />
          Selisih kedua titik {fmt(dist(cent.weighted, cent.geometric))} m menunjukkan seberapa tidak rata tebal minyaknya.
        </li>
        <li>
          <b>Langkah 6 · Jarak dan arah dari kapal</b>
          <span class="num-line">jarak = √(Δx² + Δy²) = {fmt(toCenter.d)} m, arah {fmt(toCenter.b.deg)}° ({toCenter.b.name})</span>
        </li>
      {/snippet}
    </StepGuide>
  {/if}

  <!-- ===================== TOTAL BOCORAN ===================== -->
  {#if sub === 'bocoran'}
    <h3>Total minyak yang bocor dari kapal</h3>
    <p>
      Kalau laju bocornya tetap, total = laju × waktu. Tapi laju bocor dari tangki <b>makin pelan</b>: makin sedikit
      isinya, makin kecil tekanannya. Maka kita butuh integral lagi, kali ini terhadap <b>waktu</b>, bukan luas.
    </p>
    <Formula tex={String.raw`V_{\text{bocor}}=\int_0^T Q(t)\,dt,\qquad Q(t)=Q_0\,e^{-t/\tau}`} />

    <label>
      Laju awal Q₀: <b>{q0} m³/jam</b> ({fmt(m3ToLiter(q0) / 60)} L per menit)
      <input type="range" min="10" max="200" step="5" bind:value={q0} />
    </label>
    <label>
      Konstanta waktu τ: <b>{tau} jam</b> (setelah τ jam, laju tinggal 37 %)
      <input type="range" min="2" max="48" step="1" bind:value={tau} />
    </label>
    <label>
      Lama kebocoran T: <b>{T} jam</b>
      <input type="range" min="1" max="72" step="1" bind:value={T} />
    </label>

    <svg viewBox="0 0 {LW} {LH}" class="chart" role="img" aria-label="Gambar 5">
      {#each leakTraps as d, i (i)}<path {d} class="trap" />{/each}
      <path d={leakCurve} class="curve" />
      <line x1={LP.l} x2={LW - LP.r} y1={ly(0)} y2={ly(0)} class="axis" />
      <line x1={LP.l} x2={LP.l} y1={LP.t} y2={ly(0)} class="axis" />
      <text x={LP.l - 4} y={ly(q0) + 4} class="tick" text-anchor="end">{q0}</text>
      <text x={LP.l - 4} y={ly(0)} class="tick" text-anchor="end">0</text>
      <text x={LP.l} y={LH - 6} class="tick">0 jam</text>
      <text x={LW - LP.r} y={LH - 6} class="tick" text-anchor="end">{T} jam</text>
      <text x={4} y={12} class="tick">m³/jam</text>
    </svg>
    <p class="caption">
      <b class="fig">Gambar 5 · Laju bocor Q(t).</b> Kurva oranye = laju sebenarnya. Luas di bawahnya = total yang
      bocor. Trapesium biru = perkiraan dari laporan tiap {fmt(dt, 1)} jam.
    </p>
    <label>
      Laporan laju bocor tiap: <b>{fmt(dt, 1)} jam</b>
      <input type="range" min="0" max={DTS.length - 1} step="1" bind:value={dtIdx} />
    </label>

    <h4>Cara hitung eksak</h4>
    <p class="explain">
      Antiturunan dari <Formula display={false} tex={String.raw`e^{-t/\tau}`} /> adalah
      <Formula display={false} tex={String.raw`-\tau\,e^{-t/\tau}`} /> (coba turunkan, hasilnya kembali). Jadi:
    </p>
    <Formula
      tex={String.raw`\int_0^T Q_0 e^{-t/\tau}dt=Q_0\tau\left(1-e^{-T/\tau}\right)=${q0}\times${tau}\times\left(1-e^{-${T}/${tau}}\right)=${texNum(leakEx, 1)}\ \text{m}^3`}
    />

    <table>
      <tbody>
        <tr><td>Eksak (rumus di atas)</td><td class="num">{fmt(m3ToLiter(leakEx))} L</td></tr>
        <tr>
          <td>Trapesium dari laporan tiap {fmt(dt, 1)} jam</td>
          <td class="num">{fmt(m3ToLiter(leakNum))} L ({leakErr >= 0 ? '+' : ''}{fmt(leakErr * 100, 2)} %)</td>
        </tr>
        <tr><td>Kalau dibiarkan selamanya (T → ∞)</td><td class="num">Q₀τ = {fmt(m3ToLiter(q0 * tau))} L</td></tr>
        <tr><td>Terlihat di laut sekarang (tab Volume di peta)</td><td class="num">{fmt(m3ToLiter(vAtSea))} L</td></tr>
      </tbody>
    </table>
    {#if lost > 0}
      <p class="insight">
        <b>Selisihnya {fmt(lost * 100, 0)} %</b> dari minyak yang bocor tidak terlihat lagi di permukaan: menguap,
        larut, atau tenggelam. Membandingkan dua integral (terhadap waktu dan terhadap luas) memberi angka penting ini.
        Penguapan 20–40 % dalam sehari wajar untuk minyak mentah ringan.
      </p>
    {:else}
      <p class="warn">
        Total bocoran lebih kecil daripada minyak yang terlihat di laut. Model bocornya kurang besar: naikkan Q₀, τ,
        atau T.
      </p>
    {/if}
    <p class="explain">
      Baris "selamanya" adalah <b>integral tak wajar</b>: batas atasnya tak hingga, tapi hasilnya tetap angka biasa,
      karena laju bocornya mengecil cukup cepat. Isi tangki memang terbatas.
    </p>

    <StepGuide>
      {#snippet ringkas()}
        <li><b>Laju bocor melambat:</b> Q(t) = Q₀e<sup>−t/τ</sup>, dengan Q₀ = {q0} m³/jam dan τ = {tau} jam.</li>
        <li><b>Total = luas di bawah kurva Q(t)</b> dari 0 sampai {T} jam (Gambar 5).</li>
        <li><b>Cari antiturunan:</b> −Q₀τe<sup>−t/τ</sup>.</li>
        <li><b>Masukkan batas:</b> Q₀τ(1 − e<sup>−T/τ</sup>) = {fmt(leakEx, 1)} m³ = {fmt(m3ToLiter(leakEx))} L.</li>
        <li><b>Dari laporan tiap {fmt(dt, 1)} jam</b> (trapesium): {fmt(m3ToLiter(leakNum))} L, galat {fmt(Math.abs(leakErr) * 100, 2)} %.</li>
        <li><b>Bandingkan dengan minyak di laut:</b> {lost > 0 ? `${fmt(lost * 100, 0)} % sudah hilang` : 'model bocornya terlalu kecil'}.</li>
      {/snippet}
      {#snippet detail()}
        <li>
          <b>Langkah 1 · Kenapa integral terhadap waktu?</b>
          Dalam waktu sangat singkat dt, laju hampir tetap, jadi yang bocor = Q(t)·dt. Jumlahkan semua potongan waktu:
          <Formula tex={String.raw`V=\int_0^T Q(t)\,dt\qquad\left[\tfrac{\text{m}^3}{\text{jam}}\cdot\text{jam}=\text{m}^3\right]`} />
        </li>
        <li>
          <b>Langkah 2 · Antiturunan</b>
          Cari F(t) yang turunannya Q(t). Coba F(t) = −Q₀τe<sup>−t/τ</sup>:
          <Formula tex={String.raw`F'(t)=-Q_0\tau\cdot\Big(-\tfrac1\tau\Big)e^{-t/\tau}=Q_0e^{-t/\tau}=Q(t)\ \checkmark`} />
        </li>
        <li>
          <b>Langkah 3 · Teorema dasar kalkulus</b>
          <Formula tex={String.raw`\int_0^T Q\,dt=F(T)-F(0)=-Q_0\tau e^{-T/\tau}+Q_0\tau=Q_0\tau\big(1-e^{-T/\tau}\big)`} />
        </li>
        <li>
          <b>Langkah 4 · Masukkan angka</b>
          <span class="num-line">
            T/τ = {T}/{tau} = {fmt(T / tau, 2)} → e<sup>−{fmt(T / tau, 2)}</sup> = {fmt(Math.exp(-T / tau), 4)}<br />
            V = {q0} × {tau} × (1 − {fmt(Math.exp(-T / tau), 4)}) = {fmt(leakEx, 1)} m³ = {fmt(m3ToLiter(leakEx))} L
          </span>
        </li>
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
        <li>
          <b>Langkah 6 · Integral tak wajar (T → ∞)</b>
          <Formula tex={String.raw`\int_0^\infty Q\,dt=\lim_{T\to\infty}Q_0\tau\big(1-e^{-T/\tau}\big)=Q_0\tau=${texNum(q0 * tau)}\ \text{m}^3`} />
          Setelah {T} jam, {fmt((leakEx / (q0 * tau)) * 100, 1)} % dari semua yang akan bocor sudah keluar.
        </li>
        <li>
          <b>Langkah 7 · Bandingkan dua integral</b>
          <span class="num-line">bocor (∫ Q dt) = {fmt(leakEx, 1)} m³ · di laut (∬ h dA) = {fmt(vAtSea, 1)} m³</span>
          {#if lost > 0}Selisihnya, {fmt(lost * 100, 0)} %, adalah minyak yang menguap, larut, atau tenggelam.{:else}Minyak di laut lebih banyak daripada yang bocor, jadi parameter bocornya perlu dinaikkan.{/if}
        </li>
      {/snippet}
    </StepGuide>
  {/if}

  <!-- ===================== BOOM ===================== -->
  {#if sub === 'boom' && flux && tr}
    <h3>Minyak yang lolos lewat boom</h3>
    <p>
      Boom adalah pelampung panjang untuk membendung minyak. Untuk tahu seberapa banyak minyak yang <b>mengalir
        melewati</b> sebuah garis tiap detik (disebut <b>fluks</b>), kita jumlahkan sepanjang garis itu:
    </p>
    <Formula tex={String.raw`F=\int_a^b h(s)\,u\,ds\qquad\left[\text{m}\cdot\tfrac{\text{m}}{\text{s}}\cdot\text{m}=\tfrac{\text{m}^3}{\text{s}}\right]`} />
    <p class="explain">
      Mirip menghitung orang yang lewat pintu stasiun: lebar pintu × kepadatan orang × kecepatan jalan. Di sini
      <i>h</i> adalah tebal minyak di titik <i>s</i> pada garis, dan <i>u</i> kecepatan arus yang menembus garis.
      Ini <b>integral garis</b>: kita menjumlah sepanjang garis, bukan di atas luasan.
    </p>

    <label>
      Jarak boom dari kapal: <b>{fmt(boomAlong, 1)} km</b> searah drift
      <input type="range" min="0.5" max="16" step="0.1" bind:value={boomAlong} />
    </label>
    <label>
      Geser boom melintang: <b>{boomShift >= 0 ? '+' : ''}{fmt(boomShift, 1)} km</b>
      <input type="range" min="-1.8" max="1.8" step="0.1" bind:value={boomShift} />
    </label>
    <label>
      Panjang boom: <b>{fmt(boomLen, 1)} km</b>
      <input type="range" min="0.2" max="5" step="0.1" bind:value={boomLen} />
    </label>
    <label>
      Kecepatan arus u: <b>{fmt(current, 2)} m/s</b> ({fmt(current * 1.944, 1)} knot)
      <input type="range" min="0.05" max="1" step="0.01" bind:value={current} />
    </label>

    <svg viewBox="0 0 {BW} {BH}" class="chart" role="img" aria-label="Gambar 6">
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
      <text x={BP.l} y={BH - 6} class="tick">−{HALF / 1000} km (kiri)</text>
      <text x={bx(0)} y={BH - 6} class="tick" text-anchor="middle">sumbu drift</text>
      <text x={BW - BP.r} y={BH - 6} class="tick" text-anchor="end">+{HALF / 1000} km (kanan)</text>
      <text x={4} y={12} class="tick">µm</text>
    </svg>
    <p class="caption">
      <b class="fig">Gambar 6 · Tebal minyak h(s) sepanjang garis hitung.</b> Garis hitung adalah garis putus-putus
      biru di peta, tegak lurus arah drift. Oranye = bagian yang menabrak boom, biru = bagian yang lewat di luar ujung
      boom. Luas seluruh grafik = ∫h ds = {fmtSig(flux.section, 3)} m².
    </p>

    <h4>Integralnya dipecah menjadi tiga bagian</h4>
    <Formula
      tex={String.raw`\int_a^b h\,u\,ds=\underbrace{\int_{\text{kiri}}}_{\text{lewat ujung}}+\underbrace{\int_{\text{boom}}}_{\text{menabrak boom}}+\underbrace{\int_{\text{kanan}}}_{\text{lewat ujung}}`}
    />
    <table>
      <tbody>
        <tr><td>Total fluks yang melewati garis</td><td class="num">{fmt(perHourL(flux.toBoom + flux.aroundEnds))} L/jam</td></tr>
        <tr><td>Lewat di luar ujung boom</td><td class="num">{fmt(perHourL(flux.aroundEnds))} L/jam</td></tr>
        <tr><td>Menabrak boom</td><td class="num">{fmt(perHourL(flux.toBoom))} L/jam</td></tr>
        <tr>
          <td>· lolos di bawah boom ({fmt(leakFrac * 100, 0)} %)</td>
          <td class="num" class:bad={flux.underBoom > 0}>{fmt(perHourL(flux.underBoom))} L/jam</td>
        </tr>
        <tr class="hl"><td>· tertahan</td><td class="num">{fmt(perHourL(flux.held))} L/jam</td></tr>
      </tbody>
    </table>
    {#if flux.toBoom + flux.aroundEnds > 0}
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
    {:else}
      <p class="warn">Garis ini tidak memotong minyak. Geser jarak boom dari kapal.</p>
    {/if}
    <p class="muted small">
      Model kebocoran boom di sini sederhana: 0 % lolos di bawah 0,35 m/s, naik lurus sampai 100 % pada 0,7 m/s.
      Arus dianggap tegak lurus garis dan sama di sepanjang garis.
    </p>

    <StepGuide>
      {#snippet ringkas()}
        <li><b>Tarik garis hitung</b> {(2 * HALF) / 1000} km melintang arah drift, {fmt(boomAlong, 1)} km dari kapal.</li>
        <li><b>Baca tebal h(s)</b> di sepanjang garis (Gambar 6).</li>
        <li><b>Luas penampang</b> = ∫ h ds = {fmtSig(flux.section, 3)} m².</li>
        <li><b>Fluks = penampang × arus</b> = {fmtSig(flux.section, 3)} × {fmt(current, 2)} = {fmtSig(flux.section * current, 3)} m³/s = {fmt(perHourL(flux.section * current))} L/jam.</li>
        <li><b>Pecah jadi tiga bagian:</b> lewat ujung kiri, lewat ujung kanan, dan menabrak boom.</li>
        <li><b>Dari yang menabrak,</b> {fmt(leakFrac * 100, 0)} % lolos di bawah boom. Sisanya tertahan: {fmt(perHourL(flux.held))} L/jam.</li>
      {/snippet}
      {#snippet detail()}
        <li>
          <b>Langkah 1 · Apa itu fluks?</b>
          Ambil potongan garis sepanjang ds. Dalam 1 detik arus menggeser minyak sejauh u, jadi minyak yang lewat potongan
          itu berbentuk balok kecil: tebal h × panjang ds × geser u.
          <Formula tex={String.raw`dF=h\,u\,ds\qquad\left[\text{m}\cdot\tfrac{\text{m}}{\text{s}}\cdot\text{m}=\tfrac{\text{m}^3}{\text{s}}\right]`} />
        </li>
        <li>
          <b>Langkah 2 · Jumlah Riemann sepanjang garis</b>
          Garis {(2 * HALF) / 1000} km dibagi menjadi {tr.s.length} potongan, Δs = {fmt(tr.ds)} m:
          <Formula tex={String.raw`\int_a^b h\,ds\approx\sum_{k=1}^{${tr.s.length}} h(s_k)\,\Delta s=${texNum(flux.section, 2)}\ \text{m}^2`} />
        </li>
        <li>
          <b>Langkah 3 · Konstanta u keluar dari integral</b>
          Arus dianggap sama di seluruh garis:
          <Formula tex={String.raw`F=\int_a^b h\,u\,ds=u\int_a^b h\,ds=${texNum(current, 2)}\times${texNum(flux.section, 2)}=${texNum(flux.section * current, 3)}\ \tfrac{\text{m}^3}{\text{s}}`} />
        </li>
        <li>
          <b>Langkah 4 · Ubah ke liter per jam</b>
          <span class="num-line">1 m³/s = 1.000 L × 3.600 s/jam = 3.600.000 L/jam → {fmt(perHourL(flux.section * current))} L/jam</span>
        </li>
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
