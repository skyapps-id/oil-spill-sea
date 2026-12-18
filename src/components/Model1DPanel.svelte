<script lang="ts">
  import { crossSection, exactVolume, type Model1D } from '../lib/integral/model1d';
  import { effectiveN, integrate, METHOD_LABELS, type Method } from '../lib/integral/numeric';
  import { fmt, fmtSig, m3ToLiter, umToM } from '../lib/integral/units';
  import Formula from './Formula.svelte';
  import { EN, tr } from '../lib/i18n';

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
  const METHOD_LABELS_EN: Record<Method, string> = {
    left: 'Left Riemann sum',
    mid: 'Midpoint rule',
    trap: 'Trapezoidal rule',
    simpson: "Simpson's rule",
  };
  const methodLabel = (m: Method) => (EN ? METHOD_LABELS_EN[m] : METHOD_LABELS[m]);
  const METHOD_NOTES_EN: Record<Method, string> = {
    left: 'Left Riemann sum: each strip becomes a rectangle as tall as the curve at its left end. Because the curve goes down, the rectangles stick out above it, so the result is too large.',
    mid: 'Midpoint rule: the rectangle height is taken at the middle of the strip. The excess on one side is canceled by the shortfall on the other, so it is much more accurate.',
    trap: 'Trapezoidal rule: the two ends of each strip are joined by a straight line, so each strip becomes a trapezoid. Its area = (left + right) / 2 × width.',
    simpson: "Simpson's rule: every two strips are approximated by a parabola through three points on the curve. The parabola follows the bend, so the error is very small.",
  };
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

    ctx.strokeStyle = '#2e4350';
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
  <h2>{tr('Model 1D sepanjang arah drift', '1D model along the drift direction')}</h2>
  <p class="intro">
    {#if EN}
      Picture the spill as a long ribbon coming out of the ship. We measure the distance <i>u</i> from the ship in the
      direction the oil drifts. The farther out, the ribbon gets <b>wider</b> because the oil spreads, and <b>thinner</b> because
      the same oil is spread over a larger area.
    {:else}
    Bayangkan tumpahan sebagai pita panjang yang keluar dari kapal. Kita ukur jarak <i>u</i> dari kapal ke arah
    hanyutnya minyak. Makin jauh, pitanya <b>makin lebar</b> karena minyak menyebar, dan <b>makin tipis</b> karena
    minyak yang sama terbagi ke area yang lebih luas.
    {/if}
  </p>

  <div class="sliders">
    <label>
      L = <b>{fmt(L)} m</b><input type="range" min="1000" max="20000" step="500" bind:value={L} />
      <span class="hint">{tr('panjang pita dari kapal ke ujung', 'length of the ribbon from the ship to its end')}</span>
    </label>
    <label>
      w₀ = <b>{fmt(w0)} m</b><input type="range" min="50" max="2000" step="50" bind:value={w0} />
      <span class="hint">{tr('lebar pita tepat di kapal', 'ribbon width right at the ship')}</span>
    </label>
    <label>
      k = <b>{fmt(k, 2)}</b><input type="range" min="0" max="1" step="0.01" bind:value={k} />
      <span class="hint">{tr('pelebaran: tiap 1 m ke hilir, pita melebar k m', 'spreading: for every 1 m downstream, the ribbon gets k m wider')}</span>
    </label>
    <label>
      h₀ = <b>{fmt(h0Um)} µm</b><input type="range" min="1" max="500" step="1" bind:value={h0Um} />
      <span class="hint">{tr('tebal minyak di kapal', 'oil thickness at the ship')}</span>
    </label>
    <label>
      λ = <b>{fmt(lambda)} m</b><input type="range" min="500" max="20000" step="100" bind:value={lambda} />
      <span class="hint">{tr('tiap λ meter, tebalnya tinggal ≈ 37 % (1/e)', 'every λ meters, the thickness drops to ≈ 37 % (1/e)')}</span>
    </label>
    <label>
      n = <b>{n}</b> {tr('pias', n === 1 ? 'strip' : 'strips')}<input type="range" min="1" max="64" step="1" bind:value={n} />
      <span class="hint">{tr('jumlah potongan untuk metode numerik', 'number of pieces for the numerical methods')}</span>
    </label>
  </div>

  <h3>{tr('1. Susun integralnya', '1. Set up the integral')}</h3>
  <p>
    {#if EN}
      Cut the ribbon into thin slices of width du. Each slice is a flat box: width w(u), thickness h(u), length
      du. Slice volume = w(u)·h(u)·du. The product w·h is called the <b>cross-sectional area S(u)</b>, the yellow curve in <b>Figure 4</b>.
      Total volume = the sum of all slices from the ship (u = 0) to the end (u = L):
    {:else}
    Potong pita menjadi irisan tipis selebar du. Satu irisan berbentuk balok pipih: lebar w(u), tebal h(u), panjang
    du. Volume irisan = w(u)·h(u)·du. Hasil kali w·h disebut <b>luas penampang S(u)</b>, yaitu kurva kuning di <b>Gambar 4</b>.
    Volume total = jumlah semua irisan dari kapal (u = 0) sampai ujung (u = L):
    {/if}
  </p>
  <Formula
    tex={EN
      ? String.raw`V=\int_0^L S(u)\,du=\int_0^L \underbrace{(w_0+k u)}_{\text{width}}\;\underbrace{h_0e^{-u/\lambda}}_{\text{thickness}}\,du`
      : String.raw`V=\int_0^L S(u)\,du=\int_0^L \underbrace{(w_0+k u)}_{\text{lebar}}\;\underbrace{h_0e^{-u/\lambda}}_{\text{tebal}}\,du`}
  />

  <h3>{tr('2. Hitung secara numerik: luas di bawah kurva', '2. Compute it numerically: the area under the curve')}</h3>
  <p>
    {#if EN}
      Volume = the area under the curve S(u). The simplest way: cut it into {n} strips, approximate each strip with a
      shape whose area is easy to compute, then add them up. Choose a method to see its shape in <b>Figure 4</b>:
    {:else}
    Volume = luas di bawah kurva S(u). Cara paling sederhana: potong jadi {n} pias, hampiri tiap pias dengan
    bentuk yang luasnya mudah dihitung, lalu jumlahkan. Pilih metode untuk melihat bentuknya di <b>Gambar 4</b>:
    {/if}
  </p>
  <div class="methods">
    {#each methods as m (m)}
      <button class:primary={method === m} onclick={() => (method = m)}>{methodLabel(m)}</button>
    {/each}
  </div>
  <p class="method-note">{EN ? METHOD_NOTES_EN[method] : METHOD_NOTES[method]}</p>

  <canvas bind:this={canvas} aria-label={tr('Gambar 4', 'Figure 4')}></canvas>
  <p class="caption">
    {#if EN}
      <b>Figure 4 · Cross-sectional area S(u).</b> Yellow curve = S(u) along the distance u from the ship. The boxes/shapes
      below it = the approximation of the chosen method.
    {:else}
    <b>Gambar 4 · Luas penampang S(u).</b> Kurva kuning = S(u) sepanjang jarak u dari kapal. Kotak/bentuk di
    bawahnya = pendekatan metode yang dipilih.
    {/if}
  </p>

  <table>
    <thead>
      <tr>
        <th>{tr('Metode', 'Method')}</th><th class="num">Volume (L)</th><th class="num">{tr('Galat relatif', 'Relative error')}</th>
      </tr>
    </thead>
    <tbody>
      <tr class="exact"><td>{tr('Eksak (integral parsial)', 'Exact (integration by parts)')}</td><td class="num">{fmt(m3ToLiter(exact))}</td><td class="num">0</td></tr>
      {#each results as r (r.m)}
        <tr class:sel={r.m === method}>
          <td>{methodLabel(r.m)}{r.m === 'simpson' && n % 2 === 1 ? ` (n = ${n + 1})` : ''}</td>
          <td class="num">{fmt(m3ToLiter(r.v))}</td>
          <td class="num">{fmtSig(r.err * 100, 3)} %</td>
        </tr>
      {/each}
    </tbody>
  </table>
  <p class="small muted">
    {#if EN}
      Try doubling n. The left Riemann sum error drops to about half, the midpoint and trapezoidal errors drop
      to a quarter, and Simpson's to a sixteenth. That is why Simpson's rule is already very accurate with only a few strips.
    {:else}
    Coba naikkan n dua kali lipat. Galat Riemann kiri turun kira-kira setengahnya, titik tengah dan trapesium turun
    jadi seperempatnya, Simpson jadi seperenambelasnya. Itu sebabnya Simpson sudah sangat akurat dengan sedikit pias.
    {/if}
  </p>

  <h3>{tr('3. Hitung secara eksak: integral parsial', '3. Compute it exactly: integration by parts')}</h3>
  <p>
    {#if EN}
      Because the formula for S(u) is known, the integral can be solved exactly. First split it into two parts; then the second
      part (u times an exponential) is solved with <b>integration by parts</b> ∫f dg = f·g − ∫g df. Choose
      f = u (its derivative is simple: df = du) and dg = e^(−u/λ) du (its integral: g = −λ·e^(−u/λ)):
    {:else}
    Karena rumus S(u) diketahui, integralnya bisa diselesaikan persis. Pecah dulu menjadi dua bagian, lalu bagian
    kedua (ada u dikali eksponen) diselesaikan dengan <b>integral parsial</b> ∫f dg = f·g − ∫g df. Pilih
    f = u (turunannya sederhana: df = du) dan dg = e^(−u/λ) du (integralnya: g = −λ·e^(−u/λ)):
    {/if}
  </p>
  <Formula tex={String.raw`V=h_0\Big[w_0\!\int_0^L e^{-u/\lambda}du + k\!\int_0^L u\,e^{-u/\lambda}du\Big]`} />
  <Formula tex={String.raw`\int_0^L u\,e^{-u/\lambda}du=\Big[-\lambda u\,e^{-u/\lambda}\Big]_0^L+\lambda\!\int_0^L e^{-u/\lambda}du=\lambda^2-e^{-L/\lambda}(\lambda L+\lambda^2)`} />
  <p>{tr('Gabungkan keduanya:', 'Put the two together:')}</p>
  <Formula tex={String.raw`V=h_0\Big[w_0\lambda\big(1-e^{-L/\lambda}\big)+k\big(\lambda^2-e^{-L/\lambda}(\lambda L+\lambda^2)\big)\Big]`} />
  <p>
    {#if EN}
      With the current slider values: V = <b>{fmt(exact, 1)} m³ = {fmt(m3ToLiter(exact))} liters</b>. This is the number
      used as the reference for computing the errors of the numerical methods above.
    {:else}
    Dengan angka slider sekarang: V = <b>{fmt(exact, 1)} m³ = {fmt(m3ToLiter(exact))} liter</b>. Angka inilah
    yang dipakai sebagai acuan untuk menghitung galat metode numerik di atas.
    {/if}
  </p>
  <p class="muted small">
    {tr(
      'Model ini dipilih karena mudah diintegralkan, bukan model penyebaran minyak sungguhan.',
      'This model was chosen because it is easy to integrate, not because it is a real oil spreading model.',
    )}
  </p>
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
