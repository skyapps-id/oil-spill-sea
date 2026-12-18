<script lang="ts">
  import {
    breakdown,
    selectionArea,
    rasterizeSelection,
    selectionVolume,
    type Patch,
  } from '../lib/data/patches';
  import { columnSums, wetCells } from '../lib/integral/riemann2d';
  import { THICKNESS_CLASSES } from '../lib/integral/bonn';
  import { fmt, fmtArea, fmtSig, m3ToBarrel, m3ToDrum, m3ToLiter, umToM } from '../lib/integral/units';
  import Formula from './Formula.svelte';
  import AnimatedNumber from './AnimatedNumber.svelte';
  import BeginnerExplainer from './BeginnerExplainer.svelte';
  import { EN, tr } from '../lib/i18n';

  let {
    patch,
    classId = null,
    onclass,
    onsweep,
  }: {
    patch: Patch;
    /** null = seluruh patch, selain itu hanya wilayah satu kelas ketebalan. */
    classId?: number | null;
    onclass: (classId: number | null) => void;
    onsweep: (x: number | null) => void;
  } = $props();

  // 5 m dan 10 m untuk menunjukkan bahwa hasilnya berhenti berubah (konvergen)
  const CELL_SIZES = [5, 10, 25, 50, 100, 200, 400, 800, 1600];
  let cellIdx = $state(4);
  const cell = $derived(CELL_SIZES[cellIdx]);

  const selCls = $derived(patch.rings.find((r) => r.cls.id === classId)?.cls ?? null);
  const grid = $derived(rasterizeSelection(patch, classId, cell, 'nominal'));
  const S = $derived(columnSums(grid));
  const vGrid = $derived(S.reduce((a, b) => a + b, 0) * cell);
  const vExact = $derived(selectionVolume(patch, classId, 'nominal'));
  const vMin = $derived(selectionVolume(patch, classId, 'min'));
  const vMax = $derived(selectionVolume(patch, classId, 'max'));
  const area = $derived(selectionArea(patch, classId));
  const rows = $derived(breakdown(patch));
  /** Tebal contoh untuk penjelasan langkah 2, µm. */
  const sampleUm = $derived(selCls ? selCls.nominalUm : 200);
  /** Angka gaya Indonesia untuk TeX: titik ribuan dan koma desimal dibungkus kurawal. */
  const texNum = (v: number, digits: number) => fmt(v, digits).replace(/\./g, '{.}').replace(/,/g, '{,}');
  const relErr = $derived(vExact > 0 ? (vGrid - vExact) / vExact : 0);
  let explainTab = $state<'pemula' | 'ringkas'>('ringkas');

  // Animasi: done = jumlah kolom yang sudah disapu (0..nx).
  let done = $state<number>(Infinity);
  let playing = $state(false);
  const shown = $derived(Math.min(done, grid.nx));
  const vPartial = $derived.by(() => {
    let s = 0;
    for (let i = 0; i < shown; i++) s += S[i];
    return s * cell;
  });

  let raf = 0;
  function play() {
    cancelAnimationFrame(raf);
    done = 0;
    playing = true;
    const durationMs = 5000;
    const start = performance.now();
    const step = (t: number) => {
      const frac = Math.min(1, (t - start) / durationMs);
      done = Math.floor(frac * grid.nx);
      if (frac < 1) raf = requestAnimationFrame(step);
      else {
        done = Infinity;
        playing = false;
      }
    };
    raf = requestAnimationFrame(step);
  }
  function stop() {
    cancelAnimationFrame(raf);
    playing = false;
    done = Infinity;
  }

  // Ganti patch, kelas, atau ukuran sel → hentikan animasi.
  $effect(() => {
    void patch;
    void classId;
    void cell;
    stop();
  });

  $effect(() => {
    onsweep(playing ? grid.x0 + shown * cell : null);
  });
  $effect(() => () => {
    cancelAnimationFrame(raf);
    onsweep(null);
  });

  // ---- gambar ----
  let rasterCanvas: HTMLCanvasElement;
  let graphCanvas: HTMLCanvasElement;
  const colorByH = new Map(THICKNESS_CLASSES.map((c) => [umToM(c.nominalUm), hexToRgb(c.color)]));

  function hexToRgb(hex: string): [number, number, number] {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  // Grid dirender sekali menjadi gambar (1 piksel = 1 sel, utara di atas).
  // Tiap frame animasi cukup menempelkan gambar ini, jadi sel 5 m (±1 juta sel) tetap lancar.
  const cellImage = $derived.by(() => {
    const g = grid;
    const c = document.createElement('canvas');
    c.width = g.nx;
    c.height = g.ny;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(g.nx, g.ny);
    for (let i = 0; i < g.nx; i++) {
      for (let j = 0; j < g.ny; j++) {
        const v = g.h[i * g.ny + j];
        if (v <= 0) continue;
        const [r, gg, b] = colorByH.get(v) ?? [136, 136, 136];
        const o = ((g.ny - 1 - j) * g.nx + i) * 4;
        img.data[o] = r;
        img.data[o + 1] = gg;
        img.data[o + 2] = b;
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  });

  function setup(c: HTMLCanvasElement) {
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth,
      h = c.clientHeight;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }

  $effect(() => {
    const { ctx, w, h } = setup(rasterCanvas);
    const g = grid;
    const k = shown;
    const scale = Math.min((w - 8) / g.nx, (h - 8) / g.ny);
    const ox = (w - g.nx * scale) / 2,
      oy = (h - g.ny * scale) / 2;
    const img = cellImage;
    const W = g.nx * scale,
      H = g.ny * scale;
    // sel besar tetap kotak tegas; sel kecil boleh dihaluskan saat diperkecil
    ctx.imageSmoothingEnabled = scale < 1;
    // kolom yang belum disapu: redup
    ctx.globalAlpha = 0.25;
    ctx.drawImage(img, ox, oy, W, H);
    // kolom yang sudah disapu: penuh
    ctx.globalAlpha = 1;
    const kk = Math.min(k, g.nx);
    if (kk > 0) ctx.drawImage(img, 0, 0, kk, g.ny, ox, oy, kk * scale, H);
    if (scale >= 6) {
      ctx.strokeStyle = '#ffffff22';
      ctx.lineWidth = 1;
      for (let i = 0; i <= g.nx; i++) line(ctx, ox + i * scale, oy, ox + i * scale, oy + g.ny * scale);
      for (let j = 0; j <= g.ny; j++) line(ctx, ox, oy + j * scale, ox + g.nx * scale, oy + j * scale);
    }
    if (k < g.nx) {
      ctx.strokeStyle = '#f2c94c';
      ctx.lineWidth = 2;
      line(ctx, ox + k * scale, oy - 4, ox + k * scale, oy + g.ny * scale + 4);
    }
  });

  $effect(() => {
    const { ctx, w, h } = setup(graphCanvas);
    const s = S;
    const k = shown;
    const pad = { l: 44, r: 8, t: 10, b: 22 };
    const max = Math.max(...s, 1e-12);
    const bw = (w - pad.l - pad.r) / s.length;
    const ph = h - pad.t - pad.b;
    ctx.fillStyle = '#8b9aa6';
    ctx.font = '11px system-ui';
    ctx.fillText(`${fmtSig(max, 2)} m²`, 2, pad.t + 8);
    ctx.fillText('0', pad.l - 12, h - pad.b);
    ctx.fillText('x →', w - 28, h - 6);
    ctx.fillText('S(x)', 2, h / 2);
    ctx.strokeStyle = '#2e4350';
    line(ctx, pad.l, pad.t, pad.l, h - pad.b);
    line(ctx, pad.l, h - pad.b, w - pad.r, h - pad.b);
    for (let i = 0; i < Math.min(k, s.length); i++) {
      const bh = (s[i] / max) * ph;
      ctx.fillStyle = i === k - 1 && k < s.length ? '#f2c94c' : '#4a90b8';
      ctx.fillRect(pad.l + i * bw, h - pad.b - bh, Math.max(1, bw - (bw > 4 ? 1 : 0)), bh);
    }
  });

  function line(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
</script>

<section>
  <h2>{patch.name}{selCls ? ` · ${selCls.name}` : ''}</h2>

  <div class="classes" role="group" aria-label={tr('Pilih wilayah yang diintegralkan', 'Choose the region to integrate')}>
    <button class:on={classId === null} onclick={() => onclass(null)}>{tr('Semua kelas', 'All classes')}</button>
    {#each patch.rings as r (r.cls.id)}
      <button class:on={classId === r.cls.id} onclick={() => onclass(r.cls.id)} title={r.cls.name}>
        <span class="swatch" style:background={r.cls.color}></span>{r.cls.name.split(' (')[0]}
      </button>
    {/each}
  </div>

  <p class="muted">
    {#if EN}
      {selCls ? 'Area of this class' : 'Surface area'} {fmtArea(area)} · {fmt(wetCells(grid))} cells with oil
      {#if selCls}· thickness {fmt(selCls.nominalUm, 2)} µm{/if}
    {:else}
    Luas {selCls ? 'area kelas ini' : 'permukaan'} {fmtArea(area)} · {fmt(wetCells(grid))} sel berisi minyak
    {#if selCls}· tebal {fmt(selCls.nominalUm, 2)} µm{/if}
    {/if}
  </p>

  <div class="counter">
    <div class="big"><AnimatedNumber value={m3ToLiter(playing ? vPartial : vGrid)} format={(v) => fmt(v)} instant={playing} /> <small>{tr('liter', 'liters')}</small></div>
    <div class="muted">
      {playing
        ? tr(`kolom ${shown} dari ${grid.nx}`, `column ${shown} of ${grid.nx}`)
        : tr(`jumlah Riemann 2D, sel ${cell} m`, `2D Riemann sum, ${cell} m cells`)}
    </div>
  </div>

  <div class="controls">
    {#if playing}
      <button onclick={stop}>{tr('Berhenti', 'Stop')}</button>
    {:else}
      <button class="primary" onclick={play}>{tr('▶ Animasikan integral', '▶ Animate the integral')}</button>
    {/if}
  </div>

  <label>
    {#if EN}
      Cell size Δx = Δy: <b>{cell} m</b> ({grid.nx} × {grid.ny} cells)
    {:else}
    Ukuran sel Δx = Δy: <b>{cell} m</b> ({grid.nx} × {grid.ny} sel)
    {/if}
    <input type="range" min="0" max={CELL_SIZES.length - 1} step="1" bind:value={cellIdx} />
  </label>

  <canvas class="raster" bind:this={rasterCanvas} aria-label={tr('Gambar 1', 'Figure 1')}></canvas>
  <p class="caption">
    {#if EN}
      <b class="fig">Figure 1 · Cell map.</b> Top view of the selected area, divided into {cell} m × {cell} m cells. Cell color = thickness class at its
      center point. The yellow line sweeps from west to east, one column per step.
    {:else}
    <b class="fig">Gambar 1 · Peta sel.</b> Tampak atas area yang dipilih, dibagi menjadi sel {cell} m × {cell} m. Warna sel = kelas ketebalan di titik
    tengahnya. Garis kuning menyapu dari barat ke timur, satu kolom per langkah.
    {/if}
  </p>
  <canvas class="graph" bind:this={graphCanvas} aria-label={tr('Gambar 2', 'Figure 2')}></canvas>
  <p class="caption">
    {#if EN}
      <b class="fig">Figure 2 · S(x) chart.</b> Each bar is <b>S(x)</b>: the oil's cross-sectional area in one column (thickness × width), in m². The area under
      this chart, Σ S(xᵢ)·Δx, is the volume.
    {:else}
    <b class="fig">Gambar 2 · Grafik S(x).</b> Tiap batang adalah <b>S(x)</b>: luas penampang minyak di satu kolom (tebal × lebar), dalam m². Luas di bawah
    grafik ini, yaitu Σ S(xᵢ)·Δx, adalah volumenya.
    {/if}
  </p>

  {#if playing && shown > 0}
    {@const i = shown - 1}
    <div class="live">
      {#if EN}
      <b>Column {shown} of {grid.nx}</b>
      <div>S(x<sub>{shown}</sub>) = sum of (thickness × {cell} m) in this column = <b>{fmtSig(S[i], 3)} m²</b></div>
      <div>
        Column contribution = S × Δx = {fmtSig(S[i], 3)} × {cell} = <b>{fmtSig(S[i] * cell, 3)} m³</b>
        = {fmt(m3ToLiter(S[i] * cell))} L
      </div>
      <div>Running total = <b>{fmt(m3ToLiter(vPartial))} L</b></div>
      {:else}
      <b>Kolom {shown} dari {grid.nx}</b>
      <div>S(x<sub>{shown}</sub>) = jumlah (tebal × {cell} m) di kolom ini = <b>{fmtSig(S[i], 3)} m²</b></div>
      <div>
        Sumbangan kolom = S × Δx = {fmtSig(S[i], 3)} × {cell} = <b>{fmtSig(S[i] * cell, 3)} m³</b>
        = {fmt(m3ToLiter(S[i] * cell))} L
      </div>
      <div>Total sementara = <b>{fmt(m3ToLiter(vPartial))} L</b></div>
      {/if}
    </div>
  {/if}

  <table>
    <tbody>
      <tr><td>{tr('Jumlah Riemann Σ S(xᵢ)·Δx', 'Riemann sum Σ S(xᵢ)·Δx')}</td><td class="num">{fmt(vGrid, 1)} m³</td></tr>
      <tr><td>{tr('Acuan dari luas poligon', 'Reference from polygon areas')}</td><td class="num">{fmt(vExact, 1)} m³</td></tr>
      <tr>
        <td>{tr('Rentang (min–maks)', 'Range (min–max)')}</td>
        <td class="num">
          {fmt(m3ToLiter(vMin))} – {Number.isFinite(vMax) ? fmt(m3ToLiter(vMax)) : tr('tanpa batas', 'no limit')} L
        </td>
      </tr>
      <tr>
        <td>{tr('Galat relatif', 'Relative error')}</td>
        <td class="num" class:bad={Math.abs(relErr) > 0.05}>{relErr >= 0 ? '+' : ''}{fmt(relErr * 100, 2)} %</td>
      </tr>
      <tr>
        <td>{tr('Setara', 'Equivalent to')}</td>
        <td class="num">{fmt(m3ToBarrel(vExact), 1)} {tr('barel', 'barrels')} · {fmt(m3ToDrum(vExact), 1)} {tr('drum', 'drums')}</td>
      </tr>
    </tbody>
  </table>

  <h3>{tr('Rentang volume per kelas', 'Volume range per class')} · {patch.name}</h3>
  <table>
    <thead>
      <tr>
        <th>{tr('Kelas', 'Class')}</th><th class="num">{tr('Luas', 'Area')}</th><th class="num">Min (L)</th><th class="num">{tr('Maks (L)', 'Max (L)')}</th>
      </tr>
    </thead>
    <tbody>
      {#each rows as r (r.cls.id)}
        <tr class="pick" class:sel={classId === r.cls.id} onclick={() => onclass(r.cls.id)}>
          <td><span class="swatch" style:background={r.cls.color}></span>{r.cls.name}</td>
          <td class="num">{fmtArea(r.exclusiveArea)}</td>
          <td class="num">{fmt(m3ToLiter(r.volumeMin))}</td>
          <td class="num">{Number.isFinite(r.volumeMax) ? fmt(m3ToLiter(r.volumeMax)) : tr('tanpa batas', 'no limit')}</td>
        </tr>
      {/each}
      <tr class="total pick" class:sel={classId === null} onclick={() => onclass(null)}>
        <td>Total</td>
        <td class="num">{fmtArea(patch.area)}</td>
        <td class="num">{fmt(m3ToLiter(vMin))}</td>
        <td class="num">{Number.isFinite(vMax) ? fmt(m3ToLiter(vMax)) : tr('tanpa batas', 'no limit')}</td>
      </tr>
    </tbody>
  </table>
  <p class="muted small">
    {#if EN}
      A single Bonn Agreement class can span a factor of 10, so the single numbers above use a representative thickness.
      The continuous true color class has no upper limit.
    {:else}
    Satu kelas Bonn Agreement bisa berbeda 10 kali lipat, jadi angka tunggal di atas memakai ketebalan wakil.
    Kelas warna asli kontinu tidak punya batas atas.
    {/if}
  </p>

  <h3>{tr('Penjelasan langkah demi langkah', 'Step-by-step explanation')}</h3>
  <div class="pills" role="tablist" aria-label={tr('Gaya penjelasan', 'Explanation style')}>
    <button role="tab" aria-selected={explainTab === 'ringkas'} class:on={explainTab === 'ringkas'} onclick={() => (explainTab = 'ringkas')}>
      {tr('Ringkas', 'Short')}
    </button>
    <button role="tab" aria-selected={explainTab === 'pemula'} class:on={explainTab === 'pemula'} onclick={() => (explainTab = 'pemula')}>
      {tr('Detail (rumus)', 'Detailed (formulas)')}
    </button>
  </div>
  {#if explainTab === 'pemula'}
    <BeginnerExplainer
      {patch}
      {classId}
      {cell}
      {area}
      {vGrid}
      {vExact}
      {vMin}
      {vMax}
      {selCls}
      {sampleUm}
      wet={wetCells(grid)}
    />
  {:else}
  <ol class="steps">
    <li>
      {#if EN}
      <b>Why do you need an integral?</b> If the thickness were the same everywhere, volume would just be area × thickness. But the oil is thick
      near the ship and gets thinner toward the edges, so the thickness <i>h</i> changes from point to point. The integral adds up
      "small area × thickness there" over the whole region:
      <Formula tex={String.raw`V=\iint_R h(x,y)\,dA`} />
      {:else}
      <b>Kenapa butuh integral?</b> Kalau tebalnya sama di mana-mana, volume cukup luas × tebal. Tapi minyak tebal
      di dekat kapal dan makin tipis ke ujung, jadi tebal <i>h</i> berubah dari titik ke titik. Integral menjumlahkan
      "luas kecil × tebal di situ" untuk seluruh area:
      <Formula tex={String.raw`V=\iint_R h(x,y)\,dA`} />
      {/if}
    </li>
    <li>
      {#if EN}
      <b>Split the area into cells.</b> The area is cut into {fmt(grid.nx * grid.ny)} cells of size
      Δx = Δy = {cell} m. In each cell, the thickness is taken to be the thickness at the cell's center. The volume of one cell
      = h × Δx × Δy. Example: a {selCls ? selCls.name.toLowerCase() : 'continuous true color class'} cell that is
      {fmt(sampleUm, 2)} µm thick holds
      <Formula display={false} tex={String.raw`${texNum(sampleUm * 1e-6 * cell * cell, 3)}\ \text{m}^3`} />
      = {fmt(m3ToLiter(sampleUm * 1e-6 * cell * cell), 1)} L.
      {:else}
      <b>Bagi area jadi sel.</b> Area dipotong menjadi {fmt(grid.nx * grid.ny)} sel berukuran
      Δx = Δy = {cell} m. Di tiap sel, tebalnya dianggap sama dengan tebal di titik tengah sel. Volume satu sel
      = h × Δx × Δy. Contoh: sel {selCls ? selCls.name.toLowerCase() : 'kelas warna asli kontinu'} setebal
      {fmt(sampleUm, 2)} µm menyimpan
      <Formula display={false} tex={String.raw`${texNum(sampleUm * 1e-6 * cell * cell, 3)}\ \text{m}^3`} />
      = {fmt(m3ToLiter(sampleUm * 1e-6 * cell * cell), 1)} L.
      {/if}
    </li>
    <li>
      {#if EN}
      <b>Sum column by column (Fubini).</b> Instead of adding the cells one by one, first add up one column in the
      north-south direction. The result is the cross-sectional area S(x), drawn as a bar in <b>Figure 2</b>:
      <Formula tex={String.raw`S(x_i)=\sum_j h(x_i,y_j)\,\Delta y\;\approx\;\int_{y_a(x)}^{y_b(x)} h\,dy`} />
      {:else}
      <b>Jumlahkan per kolom (Fubini).</b> Daripada menjumlah sel satu per satu, jumlahkan dulu satu kolom ke arah
      utara-selatan. Hasilnya luas penampang S(x), yang digambar sebagai batang di <b>Gambar 2</b>:
      <Formula tex={String.raw`S(x_i)=\sum_j h(x_i,y_j)\,\Delta y\;\approx\;\int_{y_a(x)}^{y_b(x)} h\,dy`} />
      {/if}
    </li>
    <li>
      {#if EN}
      <b>Add up all the columns.</b> Multiply each S by the column width Δx and add them up. This is what the
      animation does (the yellow line in <b>Figure 1</b>):
      <Formula
        tex={String.raw`V\approx\sum_{i=1}^{${grid.nx}} S(x_i)\,\Delta x=${texNum(vGrid, 1)}\ \text{m}^3`}
      />
      {:else}
      <b>Jumlahkan semua kolom.</b> Kalikan tiap S dengan lebar kolom Δx lalu jumlahkan. Inilah yang dilakukan
      animasi (garis kuning di <b>Gambar 1</b>):
      <Formula
        tex={String.raw`V\approx\sum_{i=1}^{${grid.nx}} S(x_i)\,\Delta x=${texNum(vGrid, 1)}\ \text{m}^3`}
      />
      {/if}
    </li>
    <li>
      {#if EN}
      <b>Convert to liters.</b> 1 m³ = 1,000 L, so {fmt(vGrid, 1)} m³ = <b>{fmt(m3ToLiter(vGrid))} L</b>, equivalent to
      {fmt(m3ToBarrel(vGrid), 1)} barrels or {fmt(m3ToDrum(vGrid), 1)} 200 L drums.
      {:else}
      <b>Ubah ke liter.</b> 1 m³ = 1.000 L, jadi {fmt(vGrid, 1)} m³ = <b>{fmt(m3ToLiter(vGrid))} L</b>, setara
      {fmt(m3ToBarrel(vGrid), 1)} barel atau {fmt(m3ToDrum(vGrid), 1)} drum 200 L.
      {/if}
    </li>
    <li>
      {#if EN}
      <b>Why is there a {fmt(Math.abs(relErr) * 100, 2)} % error?</b> Cells at the edge of the oil are counted either fully or not at
      all, depending on their center point. The reference value is computed directly from the polygon area of each class:
      <Formula
        tex={selCls
          ? String.raw`V_{\text{ref}}=A\cdot h=${texNum(area, 0)}\ \text{m}^2\times ${texNum(selCls.nominalUm, 2)}\times10^{-6}\ \text{m}=${texNum(vExact, 1)}\ \text{m}^3`
          : String.raw`V_{\text{ref}}=\sum_k \big(A_k-A_{k+1}\big)\,h_k=${texNum(vExact, 1)}\ \text{m}^3`}
      />
      Try sliding the cell size to 25 m, 10 m, then 5 m: the error shrinks because the edge cells get narrower. That is the limit idea behind
      the integral, Δx → 0.
      {:else}
      <b>Kenapa ada galat {fmt(Math.abs(relErr) * 100, 2)} %?</b> Sel di tepi minyak dihitung penuh atau tidak sama
      sekali, tergantung titik tengahnya. Nilai acuan dihitung langsung dari luas poligon tiap kelas:
      <Formula
        tex={selCls
          ? String.raw`V_{\text{acuan}}=A\cdot h=${texNum(area, 0)}\ \text{m}^2\times ${texNum(selCls.nominalUm, 2)}\times10^{-6}\ \text{m}=${texNum(vExact, 1)}\ \text{m}^3`
          : String.raw`V_{\text{acuan}}=\sum_k \big(A_k-A_{k+1}\big)\,h_k=${texNum(vExact, 1)}\ \text{m}^3`}
      />
      Coba geser ukuran sel ke 25 m, 10 m, lalu 5 m: galatnya mengecil karena sel di tepi makin sempit. Itulah ide limit di balik
      integral, Δx → 0.
      {/if}
    </li>
    <li>
      {#if EN}
      <b>Why is there a min–max range?</b> The oil thickness is not measured directly; it is estimated from its color (Bonn
      Agreement). A single class can span a factor of 10, for example metallic 5–50 µm. So an honest calculation
      gives a range, not a single number.
      {:else}
      <b>Kenapa ada rentang min–maks?</b> Tebal minyak tidak diukur langsung, tapi ditebak dari warnanya (Bonn
      Agreement). Satu kelas bisa berbeda 10 kali lipat, misalnya metalik 5–50 µm. Jadi hitungan yang jujur
      memberi rentang, bukan satu angka.
      {/if}
    </li>
  </ol>
  {/if}
</section>

<style>
  section {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  h2 {
    margin: 0;
    font-size: 18px;
  }
  h3 {
    margin: 6px 0 0;
    font-size: 14px;
  }
  p {
    margin: 0;
  }
  .small {
    font-size: 12px;
  }
  .counter {
    background: var(--panel-2);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 10px 12px;
  }
  .big {
    font-size: 28px;
    font-weight: 700;
    color: var(--accent);
    font-variant-numeric: tabular-nums;
  }
  .big small {
    font-size: 14px;
    color: var(--muted);
    font-weight: 400;
  }
  canvas {
    width: 100%;
    background: #0b1a24;
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  .raster {
    height: 300px;
    /* biru laut, supaya sel hitam pekat tetap terlihat */
    background: #2a5670;
  }
  .graph {
    height: 150px;
  }
  .bad {
    color: var(--danger);
  }
  .caption {
    font-size: 12.5px;
    color: var(--muted);
    line-height: 1.45;
    margin-top: -4px;
  }
  .live {
    background: #f2c94c14;
    border: 1px solid #f2c94c55;
    border-radius: 8px;
    padding: 8px 12px;
    font-size: 13px;
    line-height: 1.6;
    font-variant-numeric: tabular-nums;
  }
  .fig {
    color: var(--text, #e6edf3);
  }
  .steps {
    margin: 0;
    padding-left: 20px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    line-height: 1.55;
  }
  .steps li::marker {
    color: var(--accent);
    font-weight: 700;
  }
  .total td {
    font-weight: 600;
  }
  .classes {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .classes button {
    padding: 4px 10px;
    font-size: 13px;
  }
  .classes button.on {
    border-color: var(--accent);
    color: var(--accent);
  }
  tr.pick {
    cursor: pointer;
  }
  tr.sel td {
    color: var(--accent);
  }
</style>
