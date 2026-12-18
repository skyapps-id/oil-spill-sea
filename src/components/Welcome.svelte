<script lang="ts" module>
  export type Hazard = 'minyak' | 'abu' | 'asap';
  const SEEN_KEY = 'peta-integral:intro-dilihat';
  export function introSeen(): boolean {
    try {
      return localStorage.getItem(SEEN_KEY) === '1';
    } catch {
      return true;
    }
  }
  function markSeen() {
    try {
      localStorage.setItem(SEEN_KEY, '1');
    } catch {
      /* mode privat: abaikan */
    }
  }
</script>

<script lang="ts">
  // Layar pembuka: apa aplikasi ini, tiga skenario, dan cara memakainya.
  // Muncul sekali di kunjungan pertama; bisa dibuka lagi lewat tombol "?" di header.
  let {
    open = $bindable(false),
    icons,
    onpick,
  }: { open?: boolean; icons: Record<Hazard, string>; onpick: (h: Hazard) => void } = $props();

  let dlg: HTMLDialogElement;
  $effect(() => {
    if (open && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) dlg.close();
  });

  const CARDS: { id: Hazard; title: string; place: string; math: string; learn: string }[] = [
    {
      id: 'minyak',
      title: 'Tumpahan minyak',
      place: 'Teluk Jakarta',
      math: '∬ h(x, y) dA',
      learn: 'Volume minyak dari tebal × luas, jumlah Riemann 2D, model kebocoran, titik pusat, dan fluks boom.',
    },
    {
      id: 'abu',
      title: 'Abu vulkanik',
      place: 'Gunung Merapi',
      math: '∫ 2πr h(r) dr',
      learn: 'Volume abu letusan, rumus Pyle, koordinat polar untuk radius bahaya, dan beban abu di atap.',
    },
    {
      id: 'asap',
      title: 'Asap karhutla',
      place: 'Kalimantan Tengah',
      math: '(1/T) ∫ c(t) dt',
      learn: 'Massa gambut yang terbakar, sebaran asap model Gaussian, dan paparan harian sebagai nilai rata-rata.',
    },
  ];

  function pick(h: Hazard) {
    markSeen();
    open = false;
    onpick(h);
  }
  function close() {
    markSeen();
    open = false;
  }
</script>

<dialog
  bind:this={dlg}
  aria-labelledby="welcome-title"
  onclose={close}
  onclick={(e) => {
    if (e.target === dlg) close(); // klik di luar kartu
  }}
>
  <div class="box">
    <button class="x" aria-label="Tutup" onclick={close}>
      <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
    </button>
    <div class="mark" aria-hidden="true">∫</div>
    <h2 id="welcome-title">Belajar integral dari peta bencana</h2>
    <p class="lead">
      Integral bukan cuma rumus di papan tulis. Di sini kamu menghitung berapa liter minyak yang tumpah, berapa juta m³
      abu yang jatuh, dan berapa banyak asap yang terhirup, langsung di atas peta, sambil melihat jumlah Riemann
      bekerja kotak demi kotak.
    </p>

    <div class="cards">
      {#each CARDS as c (c.id)}
        <button class="card" onclick={() => pick(c.id)}>
          <span class="head">
            <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d={icons[c.id]} /></svg>
            <span>
              <b>{c.title}</b>
              <small>{c.place}</small>
            </span>
          </span>
          <span class="math">{c.math}</span>
          <span class="learn">{c.learn}</span>
          <span class="go">Mulai →</span>
        </button>
      {/each}
    </div>

    <ol class="how">
      <li><b>Pilih skenario</b> di atas, atau lewat tombol di bagian atas layar.</li>
      <li><b>Klik peta</b> dan <b>geser slider</b>: lihat angkanya berubah.</li>
      <li>Tekan <b>▶ Animasikan integral</b> untuk melihat penjumlahannya berjalan.</li>
    </ol>
    <p class="note">Semua kejadian di aplikasi ini adalah simulasi untuk belajar, bukan data bencana nyata.</p>
  </div>
</dialog>

<style>
  dialog {
    width: min(880px, calc(100vw - 24px));
    max-height: calc(100dvh - 24px);
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--panel);
    color: var(--text);
    box-shadow: 0 24px 80px #000a;
  }
  dialog[open] {
    animation: pop 220ms ease-out;
  }
  dialog::backdrop {
    background: #07111acc;
    backdrop-filter: blur(3px);
  }
  @keyframes pop {
    from {
      opacity: 0;
      transform: translateY(12px) scale(0.98);
    }
  }
  .box {
    position: relative;
    padding: 28px 28px 20px;
  }
  .x {
    position: absolute;
    top: 12px;
    right: 12px;
    width: 40px;
    height: 40px;
    padding: 0;
    display: grid;
    place-items: center;
    background: none;
    border-color: transparent;
    color: var(--muted);
  }
  .x:hover {
    color: var(--text);
    border-color: var(--line);
  }
  .mark {
    width: 44px;
    height: 44px;
    display: grid;
    place-items: center;
    border-radius: 10px;
    background: color-mix(in srgb, var(--accent) 16%, var(--panel-2));
    border: 1px solid color-mix(in srgb, var(--accent) 50%, transparent);
    color: var(--accent);
    font: italic 700 28px/1 'Times New Roman', serif;
  }
  h2 {
    margin: 14px 0 6px;
    font-size: 24px;
    line-height: 1.25;
  }
  .lead {
    margin: 0 0 18px;
    max-width: 70ch;
    color: var(--muted);
    font-size: 15px;
    line-height: 1.6;
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 12px;
  }
  .card {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
    text-align: left;
    padding: 14px;
    border-radius: 10px;
    background: var(--panel-2);
    transition:
      border-color var(--ease),
      transform var(--ease),
      background-color var(--ease);
  }
  .card:hover {
    border-color: var(--accent);
    transform: translateY(-2px);
  }
  .head {
    display: flex;
    gap: 10px;
    align-items: center;
  }
  .head .ico {
    width: 32px;
    height: 32px;
    padding: 6px;
    border-radius: 8px;
    background: #ffffff0d;
    color: var(--accent);
  }
  .head b,
  .head small {
    display: block;
  }
  .head small {
    color: var(--muted);
    font-size: 12.5px;
  }
  .math {
    font: italic 15px 'Times New Roman', serif;
    color: var(--accent);
    padding: 6px 10px;
    border-radius: 6px;
    background: #0003;
  }
  .learn {
    color: var(--muted);
    font-size: 13px;
    line-height: 1.5;
    flex: 1;
  }
  .go {
    color: var(--accent);
    font-weight: 600;
    font-size: 13px;
  }
  .how {
    margin: 18px 0 0;
    padding: 12px 14px 12px 34px;
    border-radius: 10px;
    border: 1px dashed var(--line);
    display: grid;
    gap: 4px;
    font-size: 13.5px;
    line-height: 1.5;
  }
  .how li::marker {
    color: var(--accent);
    font-weight: 700;
  }
  .note {
    margin: 12px 0 0;
    font-size: 12px;
    color: var(--muted);
  }
  @media (max-width: 700px) {
    .box {
      padding: 22px 16px 16px;
    }
    h2 {
      font-size: 20px;
    }
    .lead {
      font-size: 14px;
    }
    .cards {
      grid-template-columns: 1fr;
    }
    .learn {
      display: none;
    }
    .card {
      flex-direction: row;
      align-items: center;
      flex-wrap: wrap;
    }
    .head {
      flex: 1;
    }
  }
</style>
