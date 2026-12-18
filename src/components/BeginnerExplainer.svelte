<script lang="ts">
  import { rasterizeSelection, type Patch } from '../lib/data/patches';
  import type { ThicknessClass } from '../lib/integral/bonn';
  import { gridVolume, wetCells } from '../lib/integral/riemann2d';
  import { fmt, fmtArea, fmtSig, m3ToLiter } from '../lib/integral/units';
  import Formula from './Formula.svelte';
  import { EN, tr } from '../lib/i18n';

  let {
    patch,
    classId,
    cell,
    area,
    vGrid,
    vExact,
    vMin,
    vMax,
    selCls,
    sampleUm,
    wet,
  }: {
    patch: Patch;
    classId: number | null;
    cell: number;
    area: number;
    vGrid: number;
    vExact: number;
    vMin: number;
    vMax: number;
    selCls: ThicknessClass | null;
    sampleUm: number;
    wet: number;
  } = $props();

  // ---------- Langkah 3: kalau dipukul rata ----------
  const vIfThickest = $derived(area * 200e-6);
  const vIfThinnest = $derived(area * 2.5e-6);

  // ---------- Langkah 4: demo 1D, kurva tebal dipotong-potong ----------
  /** Tebal (µm) di sepanjang garis 2 km yang memotong slick. */
  const LEN = 2000;
  const profile = (x: number) => {
    const t = x / LEN;
    return 190 * Math.exp(-(((t - 0.32) / 0.17) ** 2)) + 70 * Math.exp(-(((t - 0.72) / 0.1) ** 2)) + 4;
  };
  const exact1d = (() => {
    const n = 20000;
    let s = 0;
    for (let i = 0; i < n; i++) s += profile(((i + 0.5) * LEN) / n);
    return s * 1e-6 * (LEN / n); // m²
  })();
  let pieces = $state(4);
  const dx = $derived(LEN / pieces);
  const bars = $derived(
    Array.from({ length: pieces }, (_, i) => {
      const xm = (i + 0.5) * dx;
      return { x0: i * dx, h: profile(xm) };
    }),
  );
  /** Kotak paling tinggi, dipakai sebagai contoh hitungan satu kotak. */
  const sampleBar = $derived(bars.reduce((m, b, i) => (b.h > bars[m].h ? i : m), 0));
  const approx1d = $derived(bars.reduce((s, b) => s + b.h * 1e-6 * dx, 0));
  const err1d = $derived((approx1d - exact1d) / exact1d);

  // koordinat SVG
  const SW = 400,
    SH = 170,
    PL = 34,
    PB = 22,
    PT = 8;
  const HMAX = 220;
  const sx = (x: number) => PL + (x / LEN) * (SW - PL - 6);
  const sy = (h: number) => SH - PB - (h / HMAX) * (SH - PB - PT);
  const curvePath = (() => {
    let d = '';
    for (let i = 0; i <= 200; i++) {
      const x = (i / 200) * LEN;
      d += `${i ? 'L' : 'M'}${sx(x).toFixed(1)},${sy(profile(x)).toFixed(1)}`;
    }
    return d;
  })();

  // ---------- Langkah 5: satu sel ----------
  const cellArea = $derived(cell * cell);
  const cellVol = $derived(cellArea * sampleUm * 1e-6);

  // ---------- Langkah 7: makin kecil sel, makin dekat ----------
  const TRY_CELLS = [800, 400, 100, 25, 10];
  const tries = $derived(
    TRY_CELLS.map((c) => {
      const g = rasterizeSelection(patch, classId, c, 'nominal');
      const v = gridVolume(g);
      return { c, n: wetCells(g), v, err: vExact > 0 ? (v - vExact) / vExact : 0 };
    }),
  );

  const glasses = (m3: number) => m3ToLiter(m3) * 4; // gelas 250 mL
</script>

<div class="intro">
  {#if EN}
  <p>
    A complete explanation from scratch: every formula is built up slowly from ordinary <b>multiplication</b> and
    <b>addition</b>. The numbers below change with the area and cell size you have selected.
  </p>
  <p class="road">
    <b>The plan:</b> steps 1–3 the problem · steps 4–7 how to compute it · step 8 what the integral symbol means ·
    steps 10–11 how to use integrals for other problems, plus practice.
  </p>
  {:else}
  <p>
    Penjelasan lengkap dari nol: tiap rumus dibangun pelan-pelan dari <b>perkalian</b> dan <b>penjumlahan</b>
    biasa. Angka-angka di bawah ikut berubah sesuai area dan ukuran sel yang sedang dipilih.
  </p>
  <p class="road">
    <b>Alurnya:</b> langkah 1–3 masalahnya · langkah 4–7 cara menghitungnya · langkah 8 arti simbol integral ·
    langkah 10–11 cara memakai integral untuk soal lain, plus latihan.
  </p>
  {/if}
</div>

<ol class="lesson">
  <li>
    {#if EN}
    <h4>The question: how many liters of oil were spilled?</h4>
    <p>
      From a plane or satellite we can see the <b>area</b> of oil on the sea surface. For the area selected now, it
      covers {fmtArea(area)}. But what the response team needs is the <b>volume</b>: how much oil is actually there, so
      they know how many skimmer vessels, floating barriers (booms), or how much dispersant to send.
    </p>
    <p>
      The oil layer at sea is very thin, much thinner than a human hair (about 70 µm). The unit µm (micrometer) means
      one thousandth of a millimeter. The thickest layer in this simulation is only 200 µm, and the rainbow "sheen"
      layer is only about 2.5 µm.
    </p>
    {:else}
    <h4>Pertanyaannya: berapa liter minyak yang tumpah?</h4>
    <p>
      Dari pesawat atau satelit kita bisa melihat <b>luas</b> minyak di permukaan laut. Untuk area yang dipilih
      sekarang luasnya {fmtArea(area)}. Tapi yang dibutuhkan tim penanggulangan adalah <b>volume</b>: berapa banyak
      isinya, supaya tahu berapa kapal penyedot, pelampung penghalang (boom), atau dispersan yang harus dikirim.
    </p>
    <p>
      Lapisan minyak di laut sangat tipis, jauh lebih tipis dari sehelai rambut (sekitar 70 µm). Satuan µm
      (mikrometer) artinya seperseribu milimeter. Lapisan tertebal di simulasi ini hanya 200 µm, dan lapisan
      "kilau" pelangi hanya sekitar 2,5 µm.
    </p>
    {/if}
  </li>

  <li>
    {#if EN}
    <h4>If the thickness is even, just multiply</h4>
    <p>
      Imagine painting a 5 m × 4 m floor with paint 0.1 mm thick. Amount of paint = area × thickness. To make the units
      match, first convert everything to meters:
    </p>
    <Formula tex={String.raw`20\ \text{m}^2 \times 0.0001\ \text{m} = 0.002\ \text{m}^3 = 2\ \text{liters}`} />
    <div class="calc units">
      <b>Unit cheat sheet</b> (used all the way to the end):
      <div>1 mm = 0.001 m &nbsp;·&nbsp; 1 µm = 0.000001 m (six zeros after the decimal point)</div>
      <div>m² × m = m³ &nbsp;·&nbsp; 1 m³ = 1,000 liters</div>
      <div>Most common mistake: forgetting to convert µm to meters, which makes the result a million times too big.</div>
    </div>
    {:else}
    <h4>Kalau tebalnya rata, cukup dikali</h4>
    <p>
      Bayangkan mengecat lantai 5 m × 4 m dengan cat setebal 0,1 mm. Banyaknya cat = luas × tebal. Supaya satuannya
      cocok, ubah semua ke meter dulu:
    </p>
    <Formula tex={String.raw`20\ \text{m}^2 \times 0{,}0001\ \text{m} = 0{,}002\ \text{m}^3 = 2\ \text{liter}`} />
    <div class="calc units">
      <b>Contekan satuan</b> (dipakai terus sampai akhir):
      <div>1 mm = 0,001 m &nbsp;·&nbsp; 1 µm = 0,000001 m (enam angka nol di belakang koma)</div>
      <div>m² × m = m³ &nbsp;·&nbsp; 1 m³ = 1.000 liter</div>
      <div>Kesalahan paling sering: lupa mengubah µm ke meter, hasilnya jadi sejuta kali terlalu besar.</div>
    </div>
    {/if}
  </li>

  <li>
    {#if EN}
    <h4>The problem: oil thickness is not even</h4>
    <p>
      Oil is like jam spread in a hurry: thick in one place, thin in another. Near the ship the layer is thick and dark;
      the farther away, the thinner it gets, until only a sheen is left. If you use a single thickness value for the
      whole area, the result is way off:
    </p>
    <table>
      <tbody>
        <tr>
          <td>Assumed thick everywhere (200 µm)</td>
          <td class="num">{fmt(m3ToLiter(vIfThickest))} L</td>
        </tr>
        <tr>
          <td>Assumed thin everywhere (2.5 µm)</td>
          <td class="num">{fmt(m3ToLiter(vIfThinnest))} L</td>
        </tr>
        <tr class="hl">
          <td>Result that accounts for the thickness at each place</td>
          <td class="num">{fmt(m3ToLiter(vExact))} L</td>
        </tr>
      </tbody>
    </table>
    <p>The difference can be tens of times. So you need a method that accounts for the thickness at <i>every</i> place.</p>
    {:else}
    <h4>Masalahnya: tebal minyak tidak rata</h4>
    <p>
      Minyak itu seperti selai yang dioles terburu-buru: tebal di satu tempat, tipis di tempat lain. Dekat kapal
      lapisannya tebal dan gelap, makin jauh makin tipis sampai tinggal kilau. Kalau kita pakai satu angka tebal untuk
      seluruh area, hasilnya meleset jauh:
    </p>
    <table>
      <tbody>
        <tr>
          <td>Dianggap tebal semua (200 µm)</td>
          <td class="num">{fmt(m3ToLiter(vIfThickest))} L</td>
        </tr>
        <tr>
          <td>Dianggap tipis semua (2,5 µm)</td>
          <td class="num">{fmt(m3ToLiter(vIfThinnest))} L</td>
        </tr>
        <tr class="hl">
          <td>Hasil yang memperhitungkan tebal di tiap tempat</td>
          <td class="num">{fmt(m3ToLiter(vExact))} L</td>
        </tr>
      </tbody>
    </table>
    <p>Selisihnya bisa puluhan kali lipat. Jadi kita butuh cara yang memperhitungkan tebal di <i>setiap</i> tempat.</p>
    {/if}
  </li>

  <li>
    {#if EN}
    <h4>The trick: cut it into small pieces</h4>
    <p>
      In a small enough piece, the thickness barely changes, so you can treat it as even. For each piece, use the easy
      "area × thickness" formula from before, then add up all the results.
    </p>
    <p>
      To make it easy to see, start with just one direction. Imagine cutting straight through the oil layer like
      slicing a cake, then looking at it from the side. What you see is the <b>cross-section</b>: the shape of a layer
      whose thickness goes up and down. That is the orange curve in <b>Figure 3</b>, along a 2 km line. What we want to
      know is the <b>area of that cross-section</b>, that is, the area under the curve.
    </p>
    <p>
      The area under a winding curve can't be calculated with the ordinary rectangle formula. But the area of a
      rectangle can. So we cover the curve with blue rectangles. The height of each rectangle = the oil thickness at the
      midpoint of that rectangle.
    </p>
    {:else}
    <h4>Triknya: potong kecil-kecil</h4>
    <p>
      Di potongan yang cukup kecil, tebalnya hampir tidak berubah, jadi boleh dianggap rata. Untuk tiap potongan kita
      pakai rumus "luas × tebal" yang sudah gampang tadi, lalu semua hasilnya dijumlahkan.
    </p>
    <p>
      Supaya mudah dilihat, mulai dari satu arah dulu. Bayangkan lapisan minyak dipotong lurus seperti memotong kue,
      lalu kita lihat dari samping. Yang terlihat adalah <b>penampang</b>: bentuk lapisan yang tebalnya naik-turun.
      Itulah kurva oranye di <b>Gambar 3</b>, sepanjang garis 2 km. Yang ingin kita tahu adalah <b>luas penampang
      itu</b>, yaitu luas di bawah kurva.
    </p>
    <p>
      Luas di bawah kurva yang meliuk tidak bisa dihitung dengan rumus persegi panjang biasa. Tapi luas kotak bisa.
      Jadi kita tutup kurvanya dengan kotak-kotak biru. Tinggi tiap kotak = tebal minyak di titik tengah kotak itu.
    </p>
    {/if}
    <svg
      aria-describedby="fig3cap"
      viewBox="0 0 {SW} {SH}"
      class="demo"
      role="img"
      aria-label={tr('Kurva tebal minyak dan kotak pendekatannya', 'Oil thickness curve and its approximating rectangles')}
    >
      {#each [0, 100, 200] as t (t)}
        <line x1={PL} x2={SW - 6} y1={sy(t)} y2={sy(t)} class="gridline" />
        <text x={PL - 4} y={sy(t) + 3} class="tick" text-anchor="end">{t}</text>
      {/each}
      {#each bars as b, i (i)}
        <rect
          x={sx(b.x0)}
          y={sy(b.h)}
          width={Math.max(0.5, sx(b.x0 + dx) - sx(b.x0) - (pieces <= 40 ? 1 : 0))}
          height={sy(0) - sy(b.h)}
          class="bar"
        />
      {/each}
      <path d={curvePath} class="curve" />
      <line x1={PL} x2={SW - 6} y1={sy(0)} y2={sy(0)} class="axis" />
      <text x={PL} y={SH - 6} class="tick">0 m</text>
      <text x={SW - 6} y={SH - 6} class="tick" text-anchor="end">{tr('2.000 m', '2,000 m')}</text>
      <text x={4} y={PT + 4} class="tick">µm</text>
    </svg>
    <p class="caption" id="fig3cap">
      {#if EN}
      <b class="fig">Figure 3 · Thickness curve and approximating rectangles.</b> Horizontal axis: distance along the
      line (m). Vertical axis: oil thickness (µm).
      {:else}
      <b class="fig">Gambar 3 · Kurva tebal dan kotak pendekatan.</b> Sumbu datar: jarak sepanjang garis (m). Sumbu
      tegak: tebal minyak (µm).
      {/if}
    </p>
    <label class="slider">
      {#if EN}
      <span>Number of pieces: <b>{pieces}</b> (each piece {fmt(dx)} m)</span>
      {:else}
      <span>Jumlah potongan: <b>{pieces}</b> (tiap potongan {fmt(dx)} m)</span>
      {/if}
      <input type="range" min="1" max="80" step="1" bind:value={pieces} />
    </label>
    <div class="readout">
      {#if EN}
      <div class="muted">
        Example, tallest rectangle (no. {sampleBar + 1}): thickness {fmt(bars[sampleBar].h, 1)} µm ×
        width {fmt(dx)} m = {fmtSig(bars[sampleBar].h * 1e-6, 3)} m × {fmt(dx)} m =
        <b>{fmtSig(bars[sampleBar].h * 1e-6 * dx, 3)} m²</b>
      </div>
      <div>Sum of all rectangles: <b>{fmtSig(approx1d, 4)} m²</b></div>
      <div>True area under the curve: <b>{fmtSig(exact1d, 4)} m²</b></div>
      <div>
        Off by: <b class:bad={Math.abs(err1d) > 0.05} class:good={Math.abs(err1d) <= 0.01}
          >{err1d >= 0 ? '+' : ''}{fmt(err1d * 100, 2)} %</b
        >
      </div>
      {:else}
      <div class="muted">
        Contoh kotak paling tinggi (ke-{sampleBar + 1}): tebal {fmt(bars[sampleBar].h, 1)} µm ×
        lebar {fmt(dx)} m = {fmtSig(bars[sampleBar].h * 1e-6, 3)} m × {fmt(dx)} m =
        <b>{fmtSig(bars[sampleBar].h * 1e-6 * dx, 3)} m²</b>
      </div>
      <div>Jumlah semua kotak: <b>{fmtSig(approx1d, 4)} m²</b></div>
      <div>Luas sebenarnya di bawah kurva: <b>{fmtSig(exact1d, 4)} m²</b></div>
      <div>
        Meleset: <b class:bad={Math.abs(err1d) > 0.05} class:good={Math.abs(err1d) <= 0.01}
          >{err1d >= 0 ? '+' : ''}{fmt(err1d * 100, 2)} %</b
        >
      </div>
      {/if}
    </div>
    {#if EN}
    <p class="note">
      The number is small (about 0.1 m²) because the oil is very thin: the cross-section is like a ribbon 2 km long but
      less than a fifth of a millimeter thick.
    </p>
    <div class="task">
      <b>Try it yourself:</b> slide to 1 piece, then 5, 20, and 80. Note the "Off by" number each time. With 1 piece you
      pretend the thickness is even (back to the step 2 method), and the result is way off. The more pieces, the better
      the rectangles follow the curve and the smaller the error. <b>This is the most important idea behind integrals.</b>
    </div>
    {:else}
    <p class="note">
      Angkanya kecil (sekitar 0,1 m²) karena minyaknya sangat tipis: penampangnya seperti pita sepanjang 2 km tapi
      tebalnya kurang dari seperlima milimeter.
    </p>
    <div class="task">
      <b>Coba sendiri:</b> geser ke 1 potongan, lalu 5, 20, dan 80. Catat angka "Meleset" tiap kali. Dengan 1 potongan
      kita pura-pura tebalnya rata (kembali ke cara langkah 2), dan hasilnya meleset jauh. Makin banyak potongan, kotak
      makin pas mengikuti kurva dan melesetnya makin kecil. <b>Inilah ide paling penting dalam integral.</b>
    </div>
    {/if}
  </li>

  <li>
    {#if EN}
    <h4>On the map, the pieces are squares like tiles</h4>
    <p>
      Oil at sea spreads in two directions: east-west and north-south. So the pieces aren't strips but squares, like
      floor tiles. Those are the "cells" in <b>Figure 1</b>. Right now the cell size is {cell} m × {cell} m, and
      <b>{fmt(wet)}</b> cells contain oil.
    </p>
    <p>Calculation for one cell with a thickness of {fmt(sampleUm, 2)} µm:</p>
    <div class="calc">
      <div>Cell area = {fmt(cell)} m × {fmt(cell)} m = <b>{fmt(cellArea)} m²</b></div>
      <div>Thickness = {fmt(sampleUm, 2)} µm = <b>{fmtSig(sampleUm * 1e-6, 3)} m</b></div>
      <div>
        Volume = {fmt(cellArea)} × {fmtSig(sampleUm * 1e-6, 3)} = <b>{fmtSig(cellVol, 3)} m³</b> =
        <b>{fmtSig(m3ToLiter(cellVol), 3)} liters</b>
        {#if glasses(cellVol) >= 1}(about {fmt(glasses(cellVol))} glasses){/if}
      </div>
    </div>
    <p>Do the same for every cell, each with its own thickness, then add them all up.</p>
    {:else}
    <h4>Di peta, potongannya berupa kotak seperti ubin</h4>
    <p>
      Minyak di laut punya dua arah: timur-barat dan utara-selatan. Jadi potongannya bukan batang, melainkan kotak
      seperti ubin lantai. Itulah "sel" di <b>Gambar 1</b>. Sekarang ukuran selnya {cell} m × {cell} m, dan ada
      <b>{fmt(wet)}</b> sel yang berisi minyak.
    </p>
    <p>Hitungan untuk satu sel yang tebalnya {fmt(sampleUm, 2)} µm:</p>
    <div class="calc">
      <div>Luas sel = {fmt(cell)} m × {fmt(cell)} m = <b>{fmt(cellArea)} m²</b></div>
      <div>Tebal = {fmt(sampleUm, 2)} µm = <b>{fmtSig(sampleUm * 1e-6, 3)} m</b></div>
      <div>
        Volume = {fmt(cellArea)} × {fmtSig(sampleUm * 1e-6, 3)} = <b>{fmtSig(cellVol, 3)} m³</b> =
        <b>{fmtSig(m3ToLiter(cellVol), 3)} liter</b>
        {#if glasses(cellVol) >= 1}(kira-kira {fmt(glasses(cellVol))} gelas){/if}
      </div>
    </div>
    <p>Lakukan hal yang sama untuk setiap sel, masing-masing dengan tebalnya sendiri, lalu jumlahkan.</p>
    {/if}
  </li>

  <li>
    {#if EN}
    <h4>Adding up thousands of cells: column by column</h4>
    <p>
      Adding up {fmt(wet)} numbers one by one is exhausting. It works like counting the seats in a movie theater: first
      count one column of seats from front to back, write it down, then move on to the next column. At the end, add up
      the totals of all the columns.
    </p>
    <p>
      That is what the <b>▶ Animate the integral</b> button does. The yellow line in <b>Figure 1</b> moves from west to east.
      Each bar in <b>Figure 2</b> is the content of one column. The big counter at the top is the sum of all the columns
      passed so far.
    </p>
    {:else}
    <h4>Menjumlahkan ribuan sel: kolom demi kolom</h4>
    <p>
      Menjumlahkan {fmt(wet)} angka satu per satu itu melelahkan. Caranya sama seperti menghitung kursi di gedung
      bioskop: hitung dulu satu kolom kursi dari depan ke belakang, catat, lalu pindah ke kolom berikutnya. Di akhir,
      jumlahkan catatan semua kolom.
    </p>
    <p>
      Itulah yang dilakukan tombol <b>▶ Animasikan integral</b>. Garis kuning di <b>Gambar 1</b> berjalan dari barat ke timur. Setiap
      batang di <b>Gambar 2</b> adalah isi satu kolom. Penghitung besar di atas adalah jumlah semua kolom yang sudah
      dilewati.
    </p>
    {/if}
  </li>

  <li>
    {#if EN}
    <h4>The smaller the cells, the more accurate</h4>
    <p>
      Cells at the edge of the oil are often only half filled, but they are counted as either full or empty. When the
      cells are made smaller, this edge error shrinks. Here are the results for the area currently selected:
    </p>
    {:else}
    <h4>Makin kecil selnya, makin teliti</h4>
    <p>
      Sel di tepi minyak sering hanya setengah terisi, tapi dihitung penuh atau kosong. Kalau sel diperkecil,
      kesalahan di tepi ini menyusut. Ini hasil hitungan untuk area yang sedang dipilih:
    </p>
    {/if}
    <table>
      <thead>
        <tr>
          <th>{tr('Ukuran sel', 'Cell size')}</th><th class="num">{tr('Sel berminyak', 'Oiled cells')}</th><th
            class="num">{tr('Hasil', 'Result')}</th
          ><th class="num">{tr('Meleset', 'Off by')}</th>
        </tr>
      </thead>
      <tbody>
        {#each tries as t (t.c)}
          <tr class:hl={t.c === cell}>
            <td>{fmt(t.c)} m</td>
            <td class="num">{fmt(t.n)}</td>
            <td class="num">{fmt(m3ToLiter(t.v))} L</td>
            <td class="num" class:bad={Math.abs(t.err) > 0.05}>{t.err >= 0 ? '+' : ''}{fmt(t.err * 100, 2)} %</td>
          </tr>
        {/each}
        <tr class="total">
          <td colspan="2">{tr('Nilai acuan', 'Reference value')}</td>
          <td class="num">{fmt(m3ToLiter(vExact))} L</td>
          <td></td>
        </tr>
      </tbody>
    </table>
    {#if EN}
    <p class="note">
      A <b>+</b> sign means the count is too high, <b>−</b> means it is too low. Large cells sometimes happen to look
      good because cells that overcount and cells that undercount cancel each other out. That's why what matters is the
      <i>pattern</i> as the cells keep getting smaller, not any single row.
    </p>
    <p>
      Look at the pattern: at first the result jumps around, then it gradually settles down and stops at one number. In
      math we say the result <b>converges</b>. The number where it stops is the value of the integral.
    </p>
    {:else}
    <p class="note">
      Tanda <b>+</b> artinya hitungan kelebihan, <b>−</b> artinya kekurangan. Sel besar kadang kebetulan tampak
      bagus karena sel yang kelebihan dan yang kekurangan saling menutupi. Karena itu yang dilihat adalah
      <i>polanya</i> saat sel terus diperkecil, bukan satu baris saja.
    </p>
    <p>
      Lihat polanya: mula-mula hasilnya melompat-lompat, lalu makin lama makin tenang dan berhenti di satu angka.
      Dalam matematika ini disebut <b>konvergen</b>. Angka tempat ia berhenti itulah nilai integralnya.
    </p>
    {/if}
  </li>

  <li>
    {#if EN}
    <h4>So, what is an integral?</h4>
    <p>
      <b>An integral is the sum of "small area × thickness" when the pieces are made as small as possible, approaching
        zero.</b> Its symbol is written like this:
    </p>
    <Formula tex={String.raw`V=\iint_R h(x,y)\,dA`} />
    <dl class="parts">
      <dt><Formula display={false} tex={String.raw`\iint`} /></dt>
      <dd>
        A stretched-out letter S, from the word <i>sum</i>. There are two because we add in two directions: east-west
        and north-south.
      </dd>
      <dt><Formula display={false} tex="R" /></dt>
      <dd>The region being summed, that is, the oil area selected on the map.</dd>
      <dt><Formula display={false} tex="h(x,y)" /></dt>
      <dd>The oil thickness at point (x, y). Its value is different from place to place.</dd>
      <dt><Formula display={false} tex="dA" /></dt>
      <dd>The area of one very, very small square. In this app we use {cell} m × {cell} m squares as an approximation.</dd>
    </dl>
    <p>Read it as: "add up thickness × small square area over the whole region R". The version we compute on a computer:</p>
    <p class="note">
      Watch out for two similar letters: <b>Δ</b> (delta) is for a piece that still has a real size, for example
      Δx = {cell} m. The letter <b>d</b> is for a piece imagined to be so small it is almost zero. A tiny square has
      sides dx and dy, so its area is dA = dx × dy.
    </p>
    <Formula
      tex={String.raw`V\approx\sum_{\text{all cells}} h_{\text{cell}}\times\underbrace{${cell}\times${cell}}_{\text{cell area}}`}
    />
    <p>
      There is only one difference: the integral uses infinitely small squares, while the computer uses squares that
      are small enough. The current result is {fmt(m3ToLiter(vGrid))} L, and the reference value is
      {fmt(m3ToLiter(vExact))} L. Written as a single mathematical sentence:
    </p>
    <Formula
      tex={String.raw`\iint_R h\,dA \;=\; \lim_{\Delta x,\,\Delta y\,\to\,0}\ \sum h_{\text{cell}}\,\Delta x\,\Delta y`}
    />
    <p class="note">
      "lim … → 0" is read as "the value approached as Δx and Δy are made smaller and smaller, toward zero". That is the
      table in step 7.
    </p>
    {:else}
    <h4>Jadi, apa itu integral?</h4>
    <p>
      <b>Integral adalah hasil penjumlahan "luas kecil × tebal" ketika potongannya dibuat sekecil mungkin, mendekati
        nol.</b> Simbolnya ditulis seperti ini:
    </p>
    <Formula tex={String.raw`V=\iint_R h(x,y)\,dA`} />
    <dl class="parts">
      <dt><Formula display={false} tex={String.raw`\iint`} /></dt>
      <dd>
        Huruf S yang ditarik panjang, dari kata <i>sum</i> (jumlah). Ada dua karena kita menjumlah ke dua arah:
        timur-barat dan utara-selatan.
      </dd>
      <dt><Formula display={false} tex="R" /></dt>
      <dd>Wilayah yang dijumlahkan, yaitu area minyak yang dipilih di peta.</dd>
      <dt><Formula display={false} tex="h(x,y)" /></dt>
      <dd>Tebal minyak di titik (x, y). Nilainya berbeda di tiap tempat.</dd>
      <dt><Formula display={false} tex="dA" /></dt>
      <dd>Luas satu kotak yang sangat-sangat kecil. Di aplikasi ini kita pakai kotak {cell} m × {cell} m sebagai pendekatan.</dd>
    </dl>
    <p>Dibaca: "jumlahkan tebal × luas kotak kecil di seluruh wilayah R". Versi yang kita hitung di komputer:</p>
    <p class="note">
      Perhatikan dua huruf yang mirip: <b>Δ</b> (delta) untuk potongan yang masih punya ukuran nyata, misalnya
      Δx = {cell} m. Huruf <b>d</b> untuk potongan yang dibayangkan sangat kecil sampai hampir nol. Kotak kecil punya
      sisi dx dan dy, jadi luasnya dA = dx × dy.
    </p>
    <Formula
      tex={String.raw`V\approx\sum_{\text{semua sel}} h_{\text{sel}}\times\underbrace{${cell}\times${cell}}_{\text{luas sel}}`}
    />
    <p>
      Bedanya hanya satu: integral memakai kotak yang tak terhingga kecilnya, komputer memakai kotak yang cukup kecil.
      Hasil sekarang {fmt(m3ToLiter(vGrid))} L, sedangkan nilai acuannya {fmt(m3ToLiter(vExact))} L. Ditulis
      sebagai satu kalimat matematika:
    </p>
    <Formula
      tex={String.raw`\iint_R h\,dA \;=\; \lim_{\Delta x,\,\Delta y\,\to\,0}\ \sum h_{\text{sel}}\,\Delta x\,\Delta y`}
    />
    <p class="note">
      "lim … → 0" dibaca "nilai yang didekati ketika Δx dan Δy dibuat makin kecil menuju nol". Itulah tabel di
      langkah 7.
    </p>
    {/if}
  </li>

  <li>
    {#if EN}
    <h4>Why is the answer a range, not a single number?</h4>
    <p>
      Oil thickness isn't measured with a ruler; it's estimated from the oil's color using the Bonn Agreement guide. It's
      like guessing someone's age from their face: "somewhere in their 30s" is more honest than "exactly 34". A metallic
      color, for example, can mean anything from 5 to 50 µm, a tenfold difference.
    </p>
    <p>
      That's why we calculate twice: once with the smallest thickness for each color, and once with the largest. For
      this area the result is <b>{fmt(m3ToLiter(vMin))} to {Number.isFinite(vMax) ? `${fmt(m3ToLiter(vMax))} liters` : 'unlimited'}</b>{#if !Number.isFinite(vMax)}, because the dark, solid oil color has no upper thickness limit{/if}.
    </p>
    {:else}
    <h4>Kenapa jawabannya rentang, bukan satu angka?</h4>
    <p>
      Tebal minyak tidak diukur pakai penggaris, tapi ditebak dari warnanya menurut panduan Bonn Agreement. Mirip
      menebak umur orang dari wajahnya: "sekitar 30-an" lebih jujur daripada "tepat 34". Warna metalik misalnya bisa
      berarti 5 sampai 50 µm, beda 10 kali lipat.
    </p>
    <p>
      Karena itu kita menghitung dua kali: sekali dengan tebal terkecil tiap warna, sekali dengan tebal terbesar. Untuk
      area ini hasilnya <b>{fmt(m3ToLiter(vMin))} sampai {Number.isFinite(vMax) ? `${fmt(m3ToLiter(vMax))} liter` : 'tak terbatas'}</b>{#if !Number.isFinite(vMax)}, karena warna minyak pekat tidak punya batas atas tebal{/if}.
    </p>
    {/if}
  </li>

  <li>
    {#if EN}
    <h4>A recipe for using integrals on other problems</h4>
    <p>
      The same way of thinking works for many problems, not just oil. The sign that a problem needs an integral:
      <b>something is being multiplied, but one of the numbers keeps changing</b>. If everything stays the same, just
      multiply, as in step 2.
    </p>
    <ol class="recipe">
      <li><b>Find what changes.</b> Here: the oil thickness changes from place to place.</li>
      <li><b>Cut it into small pieces</b> until, within each piece, the changing quantity is almost constant.</li>
      <li><b>Calculate one piece</b> with the ordinary formula: thickness × cell area.</li>
      <li><b>Add up all the pieces.</b></li>
      <li><b>Make the pieces smaller</b> until the result stops changing. That number is the integral.</li>
    </ol>
    <table>
      <thead>
        <tr><th>Problem</th><th>What changes</th><th>One piece</th><th>Integral result</th></tr>
      </thead>
      <tbody>
        <tr><td>Oil spill</td><td>thickness</td><td>thickness × cell area</td><td>oil volume</td></tr>
        <tr><td>Car trip</td><td>speed</td><td>speed × a short time</td><td>distance traveled</td></tr>
        <tr><td>Rain on a rice field</td><td>rainfall at each spot</td><td>rainfall × plot area</td><td>water that falls</td></tr>
        <tr><td>Electricity bill</td><td>power used</td><td>power × a short time</td><td>energy (kWh)</td></tr>
      </tbody>
    </table>
    {:else}
    <h4>Resep memakai integral untuk soal lain</h4>
    <p>
      Cara berpikir yang sama berlaku di banyak soal, bukan hanya minyak. Tanda sebuah soal butuh integral:
      <b>ada sesuatu yang dikalikan, tapi salah satu bilangannya berubah-ubah</b>. Kalau semuanya tetap, cukup
      dikali seperti di langkah 2.
    </p>
    <ol class="recipe">
      <li><b>Cari yang berubah.</b> Di sini: tebal minyak berubah dari tempat ke tempat.</li>
      <li><b>Potong kecil-kecil</b> sampai di tiap potongan yang berubah itu hampir tetap.</li>
      <li><b>Hitung satu potongan</b> dengan rumus biasa: tebal × luas sel.</li>
      <li><b>Jumlahkan semua potongan.</b></li>
      <li><b>Perkecil potongannya</b> sampai hasilnya berhenti berubah. Angka itulah integralnya.</li>
    </ol>
    <table>
      <thead>
        <tr><th>Soal</th><th>Yang berubah</th><th>Satu potongan</th><th>Hasil integral</th></tr>
      </thead>
      <tbody>
        <tr><td>Tumpahan minyak</td><td>tebal</td><td>tebal × luas sel</td><td>volume minyak</td></tr>
        <tr><td>Perjalanan mobil</td><td>kecepatan</td><td>kecepatan × sebentar waktu</td><td>jarak tempuh</td></tr>
        <tr><td>Hujan di sawah</td><td>curah hujan per tempat</td><td>curah hujan × luas petak</td><td>air yang jatuh</td></tr>
        <tr><td>Tagihan listrik</td><td>daya pemakaian</td><td>daya × sebentar waktu</td><td>energi (kWh)</td></tr>
      </tbody>
    </table>
    {/if}
  </li>

  <li>
    {#if EN}
    <h4>Practice (click to see the answer)</h4>
    <details>
      <summary>1. An even oil layer 10 µm thick covers an area of 100 m × 100 m. How many liters is that?</summary>
      <p>
        The thickness is even, so just multiply. Area = 10,000 m². Thickness = 10 µm = 0.00001 m. Volume = 10,000 ×
        0.00001 = 0.1 m³ = <b>100 liters</b>.
      </p>
    </details>
    <details>
      <summary>
        2. A slick is 500 m wide. In the first kilometer it is 100 µm thick, in the second kilometer 20 µm. How many
        liters in total?
      </summary>
      <p>
        The thickness changes, so cut it into two parts and add them up (steps 4–6 in a mini version).
        Part 1: 1,000 m × 500 m × 0.0001 m = 50 m³. Part 2: 1,000 × 500 × 0.00002 = 10 m³.
        Total = 60 m³ = <b>60,000 liters</b>.
      </p>
    </details>
    <details>
      <summary>3. The cell size is reduced from 10 m to 5 m. How many times as many cells are there now?</summary>
      <p>
        <b>4 times.</b> The east-west side gets 2 times as many, the north-south side also 2 times, and 2 × 2 = 4. That's
        why 5 m cells need far more calculations than 10 m cells.
      </p>
    </details>
    <details>
      <summary>4. Which one needs an integral: painting a flat wall, or calculating rainwater on a sloped roof?</summary>
      <p>
        Painting a flat wall does <b>not</b> need an integral, because the paint is equally thick everywhere, so area ×
        thickness is enough. Rainwater on a roof <b>does</b> need an integral if the rainfall differs across parts of the
        roof.
      </p>
    </details>
    <details>
      <summary>5. Why are the results for 5 m and 10 m cells almost the same, even though the number of cells is very different?</summary>
      <p>
        Because the result has already <b>converged</b>: the cells are small enough that the error at the edge of the oil
        is almost gone. Making the cells even smaller only adds work; the result barely changes. Check the table in step 7.
      </p>
    </details>
    {:else}
    <h4>Latihan (klik untuk melihat jawaban)</h4>
    <details>
      <summary>1. Lapisan minyak rata setebal 10 µm menutupi area 100 m × 100 m. Berapa liter?</summary>
      <p>
        Tebalnya rata, jadi cukup dikali. Luas = 10.000 m². Tebal = 10 µm = 0,00001 m. Volume = 10.000 × 0,00001
        = 0,1 m³ = <b>100 liter</b>.
      </p>
    </details>
    <details>
      <summary>
        2. Slick selebar 500 m. Kilometer pertama tebalnya 100 µm, kilometer kedua 20 µm. Berapa liter seluruhnya?
      </summary>
      <p>
        Tebalnya berubah, jadi potong menjadi dua bagian dan jumlahkan (langkah 4–6 dalam versi mini).
        Bagian 1: 1.000 m × 500 m × 0,0001 m = 50 m³. Bagian 2: 1.000 × 500 × 0,00002 = 10 m³.
        Jumlah = 60 m³ = <b>60.000 liter</b>.
      </p>
    </details>
    <details>
      <summary>3. Ukuran sel diperkecil dari 10 m menjadi 5 m. Jumlah selnya jadi berapa kali lipat?</summary>
      <p>
        <b>4 kali.</b> Sisi timur-barat jadi 2 kali lebih banyak, sisi utara-selatan juga 2 kali, dan 2 × 2 = 4. Itu
        sebabnya sel 5 m perlu jauh lebih banyak hitungan daripada sel 10 m.
      </p>
    </details>
    <details>
      <summary>4. Mana yang butuh integral: mengecat tembok rata, atau menghitung air hujan di atap miring?</summary>
      <p>
        Mengecat tembok rata <b>tidak</b> butuh integral, karena tebal catnya sama di mana-mana, jadi cukup luas × tebal.
        Air hujan di atap <b>butuh</b> integral kalau curah hujannya berbeda-beda di tiap bagian atap.
      </p>
    </details>
    <details>
      <summary>5. Kenapa hasil sel 5 m dan 10 m hampir sama, padahal jumlah selnya beda jauh?</summary>
      <p>
        Karena hasilnya sudah <b>konvergen</b>: sel sudah cukup kecil sehingga kesalahan di tepi minyak hampir habis.
        Memperkecil sel lagi hanya menambah kerja, hasilnya hampir tidak berubah. Cek di tabel langkah 7.
      </p>
    </details>
    {/if}
  </li>

  <li>
    {#if EN}
    <h4>Summary</h4>
    <ul class="recap">
      <li>Volume = area × thickness, but only if the thickness is even.</li>
      <li>Oil thickness is not even, so the area is cut into small squares whose thickness is almost even.</li>
      <li>The volume of each square is calculated, then they are all added up, column by column.</li>
      <li>The smaller the squares, the closer you get to the true answer. That final limit is called the integral.</li>
    </ul>
    <dl class="glossary">
      <dt>Riemann sum</dt>
      <dd>Adding up squares like the ones above. Named after the mathematician Bernhard Riemann.</dd>
      <dt>Cell / Δx, Δy</dt>
      <dd>The size of one square. Δ (delta) means "difference" or "small piece".</dd>
      <dt>Error</dt>
      <dd>How far the computed result is from the reference value, in percent.</dd>
      <dt>µm</dt>
      <dd>Micrometer, one thousandth of a millimeter. 1 µm = 0.000001 m.</dd>
      <dt>m³</dt>
      <dd>Cubic meter, the contents of a 1 m × 1 m × 1 m box = 1,000 liters = 5 drums.</dd>
    </dl>
    {:else}
    <h4>Ringkasan</h4>
    <ul class="recap">
      <li>Volume = luas × tebal, tapi hanya kalau tebalnya rata.</li>
      <li>Tebal minyak tidak rata, jadi area dipotong menjadi kotak kecil yang tebalnya hampir rata.</li>
      <li>Volume tiap kotak dihitung, lalu semuanya dijumlahkan, kolom demi kolom.</li>
      <li>Makin kecil kotaknya, makin dekat ke jawaban sebenarnya. Batas akhirnya disebut integral.</li>
    </ul>
    <dl class="glossary">
      <dt>Jumlah Riemann</dt>
      <dd>Penjumlahan kotak-kotak seperti di atas. Nama dari matematikawan Bernhard Riemann.</dd>
      <dt>Sel / Δx, Δy</dt>
      <dd>Ukuran satu kotak. Δ (delta) artinya "selisih" atau "potongan kecil".</dd>
      <dt>Galat</dt>
      <dd>Seberapa jauh hasil hitungan meleset dari nilai acuan, dalam persen.</dd>
      <dt>µm</dt>
      <dd>Mikrometer, seperseribu milimeter. 1 µm = 0,000001 m.</dd>
      <dt>m³</dt>
      <dd>Meter kubik, isi kotak 1 m × 1 m × 1 m = 1.000 liter = 5 drum.</dd>
    </dl>
    {/if}
  </li>
</ol>

<style>
  .intro {
    background: color-mix(in srgb, var(--accent) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--accent) 35%, transparent);
    border-radius: 8px;
    padding: 10px 12px;
    line-height: 1.55;
  }
  .lesson {
    margin: 0;
    padding-left: 22px;
    display: flex;
    flex-direction: column;
    gap: 18px;
    line-height: 1.6;
  }
  .lesson > li::marker {
    color: var(--accent);
    font-weight: 700;
  }
  .lesson > li {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  h4 {
    margin: 0;
    font-size: 14.5px;
  }
  p {
    margin: 0;
  }
  .note {
    font-size: 12.5px;
    color: var(--muted);
  }
  .demo {
    width: 100%;
    height: auto;
    background: #0b1a24;
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  .demo .bar {
    fill: #4a90b8;
    fill-opacity: 0.75;
  }
  .demo .curve {
    fill: none;
    stroke: #f2994a;
    stroke-width: 2.2;
  }
  .demo .axis {
    stroke: #8b9aa6;
  }
  .demo .gridline {
    stroke: #2e4350;
  }
  .demo .tick {
    fill: #8b9aa6;
    font-size: 10px;
  }
  .caption {
    font-size: 12.5px;
    color: var(--muted);
    line-height: 1.45;
    margin-top: -4px;
  }
  .fig {
    color: var(--text, #e6edf3);
  }
  .intro p + p {
    margin-top: 6px;
  }
  .road {
    font-size: 12.5px;
    color: var(--muted);
  }
  .task {
    background: #f2c94c14;
    border: 1px solid #f2c94c55;
    border-radius: 8px;
    padding: 8px 12px;
  }
  .units div {
    margin-top: 2px;
  }
  .muted {
    color: var(--muted);
  }
  .recipe {
    margin: 0;
    padding-left: 20px;
  }
  details {
    background: var(--panel-2);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 6px 12px;
  }
  details summary {
    cursor: pointer;
    font-weight: 500;
  }
  details[open] summary {
    margin-bottom: 6px;
    color: var(--accent);
  }
  .slider {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .slider input {
    width: 100%;
  }
  .readout,
  .calc {
    background: var(--panel-2);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 8px 12px;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }
  .bad {
    color: var(--danger);
  }
  .good {
    color: #6fcf97;
  }
  tr.hl td {
    color: var(--accent);
    font-weight: 600;
  }
  .total td {
    font-weight: 600;
  }
  dl {
    margin: 0;
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 6px 12px;
    align-items: baseline;
  }
  dt {
    font-weight: 600;
    white-space: nowrap;
  }
  dd {
    margin: 0;
  }
  .recap {
    margin: 0;
    padding-left: 18px;
  }
  .glossary {
    font-size: 13px;
    margin-top: 4px;
  }
</style>
