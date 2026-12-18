<script lang="ts">
  import { rasterizeSelection, type Patch } from '../lib/data/patches';
  import type { ThicknessClass } from '../lib/integral/bonn';
  import { gridVolume, wetCells } from '../lib/integral/riemann2d';
  import { fmt, fmtArea, fmtSig, m3ToLiter } from '../lib/integral/units';
  import Formula from './Formula.svelte';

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
  <p>
    Penjelasan lengkap dari nol: tiap rumus dibangun pelan-pelan dari <b>perkalian</b> dan <b>penjumlahan</b>
    biasa. Angka-angka di bawah ikut berubah sesuai area dan ukuran sel yang sedang dipilih.
  </p>
  <p class="road">
    <b>Alurnya:</b> langkah 1–3 masalahnya · langkah 4–7 cara menghitungnya · langkah 8 arti simbol integral ·
    langkah 10–11 cara memakai integral untuk soal lain, plus latihan.
  </p>
</div>

<ol class="lesson">
  <li>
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
  </li>

  <li>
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
  </li>

  <li>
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
  </li>

  <li>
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
    <svg aria-describedby="fig3cap" viewBox="0 0 {SW} {SH}" class="demo" role="img" aria-label="Kurva tebal minyak dan kotak pendekatannya">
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
      <text x={SW - 6} y={SH - 6} class="tick" text-anchor="end">2.000 m</text>
      <text x={4} y={PT + 4} class="tick">µm</text>
    </svg>
    <p class="caption" id="fig3cap">
      <b class="fig">Gambar 3 · Kurva tebal dan kotak pendekatan.</b> Sumbu datar: jarak sepanjang garis (m). Sumbu
      tegak: tebal minyak (µm).
    </p>
    <label class="slider">
      <span>Jumlah potongan: <b>{pieces}</b> (tiap potongan {fmt(dx)} m)</span>
      <input type="range" min="1" max="80" step="1" bind:value={pieces} />
    </label>
    <div class="readout">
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
    </div>
    <p class="note">
      Angkanya kecil (sekitar 0,1 m²) karena minyaknya sangat tipis: penampangnya seperti pita sepanjang 2 km tapi
      tebalnya kurang dari seperlima milimeter.
    </p>
    <div class="task">
      <b>Coba sendiri:</b> geser ke 1 potongan, lalu 5, 20, dan 80. Catat angka "Meleset" tiap kali. Dengan 1 potongan
      kita pura-pura tebalnya rata (kembali ke cara langkah 2), dan hasilnya meleset jauh. Makin banyak potongan, kotak
      makin pas mengikuti kurva dan melesetnya makin kecil. <b>Inilah ide paling penting dalam integral.</b>
    </div>
  </li>

  <li>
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
  </li>

  <li>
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
  </li>

  <li>
    <h4>Makin kecil selnya, makin teliti</h4>
    <p>
      Sel di tepi minyak sering hanya setengah terisi, tapi dihitung penuh atau kosong. Kalau sel diperkecil,
      kesalahan di tepi ini menyusut. Ini hasil hitungan untuk area yang sedang dipilih:
    </p>
    <table>
      <thead>
        <tr><th>Ukuran sel</th><th class="num">Sel berminyak</th><th class="num">Hasil</th><th class="num">Meleset</th></tr>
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
          <td colspan="2">Nilai acuan</td>
          <td class="num">{fmt(m3ToLiter(vExact))} L</td>
          <td></td>
        </tr>
      </tbody>
    </table>
    <p class="note">
      Tanda <b>+</b> artinya hitungan kelebihan, <b>−</b> artinya kekurangan. Sel besar kadang kebetulan tampak
      bagus karena sel yang kelebihan dan yang kekurangan saling menutupi. Karena itu yang dilihat adalah
      <i>polanya</i> saat sel terus diperkecil, bukan satu baris saja.
    </p>
    <p>
      Lihat polanya: mula-mula hasilnya melompat-lompat, lalu makin lama makin tenang dan berhenti di satu angka.
      Dalam matematika ini disebut <b>konvergen</b>. Angka tempat ia berhenti itulah nilai integralnya.
    </p>
  </li>

  <li>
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
  </li>

  <li>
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
  </li>

  <li>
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
  </li>

  <li>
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
  </li>

  <li>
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
