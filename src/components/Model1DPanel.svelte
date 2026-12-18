<script lang="ts">
  import { crossSection, exactVolume, type Model1D } from '../lib/integral/model1d';
  import { effectiveN, integrate, METHOD_LABELS, type Method } from '../lib/integral/numeric';
  import { fmt, fmtSig, m3ToLiter, umToM } from '../lib/integral/units';
  import Formula from './Formula.svelte';

  let L = $state(8000);
  let w0 = $state(300);
  let k = $state(0.25);
  let h0Um = $state(150);
  let lambda = $state(2500);
  let n = $state(8);
  let method = $state<Method>('mid');

  const p: Model1D = $derived({ L, w0, k, h0: umToM(h0Um), lambda });
  const f = $derived((u: number) => crossSection(p, u));
  const exact = $derived(exactVolume(p));
  const methods = Object.keys(METHOD_LABELS) as Method[];
  const METHOD_NOTES: Record<Method, string> = {
    left: 'Riemann kiri: tiap pias jadi persegi panjang setinggi nilai kurva di ujung kirinya. Karena kurva turun, persegi panjangnya kelebihan, jadi hasilnya terlalu besar.',
    mid: 'Titik tengah: tinggi persegi panjang diambil di tengah pias. Kelebihan di satu sisi tertutup kekurangan di sisi lain, jadi jauh lebih akurat.',
    trap: 'Trapesium: kedua ujung pias dihubungkan garis lurus, sehingga tiap pias jadi trapesium. Luasnya = (kiri + kanan) / 2 × lebar.',
    simpson: 'Simpson: tiap dua pias dihampiri parabola yang lewat tiga titik kurva. Parabola mengikuti lengkungan, jadi galatnya sangat kecil.',
  };
  const results = $derived(
    methods.map((m) => {
      const v = integrate(f, 0, L, n, m);
      return { m, v, err: (v - exact) / exact };
    }),
  );

  let canvas: HTMLCanvasElement;
  $effect(() => {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const pad = { l: 36, r: 8, t: 10, b: 22 };
    const steps = 200;
    let max = 0;
    for (let i = 0; i <= steps; i++) max = Math.max(max, f((i / steps) * L));
    max *= 1.1;
    const X = (u: number) => pad.l + (u / L) * (w - pad.l - pad.r);
    const Y = (v: number) => h - pad.b - (v / max) * (h - pad.t - pad.b);

    // pias metode terpilih
    const nn = effectiveN(n, method);
    const dx = L / nn;
    ctx.fillStyle = '#4a90b855';
    ctx.strokeStyle = '#4a90b8';
    ctx.lineWidth = 1;
    if (method === 'left' || method === 'mid') {
      for (let i = 0; i < nn; i++) {
        const u = method === 'left' ? i * dx : (i + 0.5) * dx;
        const v = f(u);
        ctx.fillRect(X(i * dx), Y(v), X((i + 1) * dx) - X(i * dx), Y(0) - Y(v));
        ctx.strokeRect(X(i * dx), Y(v), X((i + 1) * dx) - X(i * dx), Y(0) - Y(v));
      }
    } else if (method === 'trap') {
      for (let i = 0; i < nn; i++) {
        const a = i * dx,
          b = a + dx;
        ctx.beginPath();
        ctx.moveTo(X(a), Y(0));
        ctx.lineTo(X(a), Y(f(a)));
        ctx.lineTo(X(b), Y(f(b)));
        ctx.lineTo(X(b), Y(0));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    } else {
      // Simpson: parabola lewat tiap tiga titik
      for (let i = 0; i < nn; i += 2) {
        const a = i * dx,
          m = a + dx,
          b = a + 2 * dx;
        const fa = f(a),
          fm = f(m),
          fb = f(b);
        ctx.beginPath();
        ctx.moveTo(X(a), Y(0));
        for (let s = 0; s <= 20; s++) {
          const t = s / 20;
          const u = a + t * 2 * dx;
          const q = fa * (1 - t) * (1 - 2 * t) + fm * 4 * t * (1 - t) + fb * t * (2 * t - 1);
          ctx.lineTo(X(u), Y(q));
        }
        ctx.lineTo(X(b), Y(0));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }

    // kurva S(u)
    ctx.strokeStyle = '#f2c94c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const u = (i / steps) * L;
      if (i === 0) ctx.moveTo(X(u), Y(f(u)));
      else ctx.lineTo(X(u), Y(f(u)));
    }
    ctx.stroke();

    ctx.strokeStyle = '#2b3640';
    ctx.beginPath();
    ctx.moveTo(pad.l, pad.t);
    ctx.lineTo(pad.l, h - pad.b);
    ctx.lineTo(w - pad.r, h - pad.b);
    ctx.stroke();
    ctx.fillStyle = '#8b9aa6';
    ctx.font = '11px system-ui';
    ctx.fillText('S(u)', 2, pad.t + 8);
    ctx.fillText(`u = ${fmt(L / 1000, 1)} km`, w - 80, h - 6);
  });
</script>

<section>
  <h2>Model 1D sepanjang arah drift</h2>
  <p class="intro">
    Bayangkan tumpahan sebagai pita panjang yang keluar dari kapal. Kita ukur jarak <i>u</i> dari kapal ke arah
    hanyutnya minyak. Makin jauh, pitanya <b>makin lebar</b> karena minyak menyebar, dan <b>makin tipis</b> karena
    minyak yang sama terbagi ke area yang lebih luas.
  </p>

  <div class="sliders">
    <label>
      L = <b>{fmt(L)} m</b><input type="range" min="1000" max="20000" step="500" bind:value={L} />
      <span class="hint">panjang pita dari kapal ke ujung</span>
    </label>
    <label>
      w₀ = <b>{fmt(w0)} m</b><input type="range" min="50" max="2000" step="50" bind:value={w0} />
      <span class="hint">lebar pita tepat di kapal</span>
    </label>
    <label>
      k = <b>{fmt(k, 2)}</b><input type="range" min="0" max="1" step="0.01" bind:value={k} />
      <span class="hint">pelebaran: tiap 1 m ke hilir, pita melebar k m</span>
    </label>
    <label>
      h₀ = <b>{fmt(h0Um)} µm</b><input type="range" min="1" max="500" step="1" bind:value={h0Um} />
      <span class="hint">tebal minyak di kapal</span>
    </label>
    <label>
      λ = <b>{fmt(lambda)} m</b><input type="range" min="500" max="20000" step="100" bind:value={lambda} />
      <span class="hint">tiap λ meter, tebalnya tinggal ≈ 37 % (1/e)</span>
    </label>
    <label>
      n = <b>{n}</b> pias<input type="range" min="1" max="64" step="1" bind:value={n} />
      <span class="hint">jumlah potongan untuk metode numerik</span>
    </label>
  </div>

  <h3>1. Susun integralnya</h3>
  <p>
    Potong pita menjadi irisan tipis selebar du. Satu irisan berbentuk balok pipih: lebar w(u), tebal h(u), panjang
    du. Volume irisan = w(u)·h(u)·du. Hasil kali w·h disebut <b>luas penampang S(u)</b>, yaitu kurva kuning di <b>Gambar 4</b>.
    Volume total = jumlah semua irisan dari kapal (u = 0) sampai ujung (u = L):
  </p>
  <Formula tex={String.raw`V=\int_0^L S(u)\,du=\int_0^L \underbrace{(w_0+k u)}_{\text{lebar}}\;\underbrace{h_0e^{-u/\lambda}}_{\text{tebal}}\,du`} />

  <h3>2. Hitung secara numerik: luas di bawah kurva</h3>
  <p>
    Volume = luas di bawah kurva S(u). Cara paling sederhana: potong jadi {n} pias, hampiri tiap pias dengan
    bentuk yang luasnya mudah dihitung, lalu jumlahkan. Pilih metode untuk melihat bentuknya di <b>Gambar 4</b>:
  </p>
  <div class="methods">
    {#each methods as m (m)}
      <button class:primary={method === m} onclick={() => (method = m)}>{METHOD_LABELS[m]}</button>
    {/each}
  </div>
  <p class="method-note">{METHOD_NOTES[method]}</p>

  <canvas bind:this={canvas} aria-label="Gambar 4"></canvas>
  <p class="caption">
    <b>Gambar 4 · Luas penampang S(u).</b> Kurva kuning = S(u) sepanjang jarak u dari kapal. Kotak/bentuk di
    bawahnya = pendekatan metode yang dipilih.
  </p>

  <table>
    <thead><tr><th>Metode</th><th class="num">Volume (L)</th><th class="num">Galat relatif</th></tr></thead>
    <tbody>
      <tr class="exact"><td>Eksak (integral parsial)</td><td class="num">{fmt(m3ToLiter(exact))}</td><td class="num">0</td></tr>
      {#each results as r (r.m)}
        <tr class:sel={r.m === method}>
          <td>{METHOD_LABELS[r.m]}{r.m === 'simpson' && n % 2 === 1 ? ` (n = ${n + 1})` : ''}</td>
          <td class="num">{fmt(m3ToLiter(r.v))}</td>
          <td class="num">{fmtSig(r.err * 100, 3)} %</td>
        </tr>
      {/each}
    </tbody>
  </table>
  <p class="small muted">
    Coba naikkan n dua kali lipat. Galat Riemann kiri turun kira-kira setengahnya, titik tengah dan trapesium turun
    jadi seperempatnya, Simpson jadi seperenambelasnya. Itu sebabnya Simpson sudah sangat akurat dengan sedikit pias.
  </p>

  <h3>3. Hitung secara eksak: integral parsial</h3>
  <p>
    Karena rumus S(u) diketahui, integralnya bisa diselesaikan persis. Pecah dulu menjadi dua bagian, lalu bagian
    kedua (ada u dikali eksponen) diselesaikan dengan <b>integral parsial</b> ∫f dg = f·g − ∫g df. Pilih
    f = u (turunannya sederhana: df = du) dan dg = e^(−u/λ) du (integralnya: g = −λ·e^(−u/λ)):
  </p>
  <Formula tex={String.raw`V=h_0\Big[w_0\!\int_0^L e^{-u/\lambda}du + k\!\int_0^L u\,e^{-u/\lambda}du\Big]`} />
  <Formula tex={String.raw`\int_0^L u\,e^{-u/\lambda}du=\Big[-\lambda u\,e^{-u/\lambda}\Big]_0^L+\lambda\!\int_0^L e^{-u/\lambda}du=\lambda^2-e^{-L/\lambda}(\lambda L+\lambda^2)`} />
  <p>Gabungkan keduanya:</p>
  <Formula tex={String.raw`V=h_0\Big[w_0\lambda\big(1-e^{-L/\lambda}\big)+k\big(\lambda^2-e^{-L/\lambda}(\lambda L+\lambda^2)\big)\Big]`} />
  <p>
    Dengan angka slider sekarang: V = <b>{fmt(exact, 1)} m³ = {fmt(m3ToLiter(exact))} liter</b>. Angka inilah
    yang dipakai sebagai acuan untuk menghitung galat metode numerik di atas.
  </p>
  <p class="muted small">Model ini dipilih karena mudah diintegralkan, bukan model penyebaran minyak sungguhan.</p>
</section>

<style>
  .caption {
    margin: -4px 0 0;
    font-size: 12.5px;
    color: var(--muted);
    line-height: 1.45;
  }
  .caption b {
    color: var(--text);
  }
  section {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  h2 {
    margin: 0;
    font-size: 18px;
  }
  p {
    margin: 0;
  }
  .small {
    font-size: 12px;
  }
  .intro {
    line-height: 1.55;
  }
  p {
    line-height: 1.55;
  }
  h3 {
    margin: 8px 0 0;
    font-size: 15px;
    color: var(--accent);
  }
  .hint {
    display: block;
    font-size: 11.5px;
    color: var(--muted);
    margin-top: -2px;
  }
  .method-note {
    font-size: 13px;
    background: var(--panel-2);
    border-left: 3px solid var(--accent);
    padding: 6px 10px;
    border-radius: 4px;
  }
  .sliders {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px 14px;
  }
  .methods {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  canvas {
    width: 100%;
    height: 180px;
    background: #0b1a24;
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  tr.sel td {
    color: var(--accent);
  }
  tr.exact td {
    font-weight: 600;
  }
</style>
