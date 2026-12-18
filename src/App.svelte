<script lang="ts">
  import OilView, { OIL_LABEL } from './components/OilView.svelte';
  import AshView, { ASH_LABEL } from './components/AshView.svelte';
  import SmokeView, { SMOKE_LABEL } from './components/SmokeView.svelte';
  import Welcome, { introSeen, type Hazard } from './components/Welcome.svelte';
  import { fade } from 'svelte/transition';
  import { EN, tr, otherLangUrl, AUTHOR } from './lib/i18n';
  // Ikon garis (gaya Lucide): tetes minyak, gunung, api.
  const ICONS: Record<Hazard, string> = {
    minyak: 'M12 2.7l5.7 5.7a8 8 0 1 1-11.3 0z',
    abu: 'M8 3l4 8 5-5 5 15H2L8 3z',
    asap: 'M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3a2.5 2.5 0 0 0 2.5 2.5z',
  };
  const HAZARDS: { id: Hazard; label: string; short: string; place: string }[] = [
    { id: 'minyak', label: tr('Tumpahan minyak', 'Oil spill'), short: tr('Minyak', 'Oil'), place: OIL_LABEL },
    { id: 'abu', label: tr('Abu vulkanik', 'Volcanic ash'), short: tr('Abu', 'Ash'), place: ASH_LABEL },
    { id: 'asap', label: tr('Asap karhutla', 'Wildfire smoke'), short: tr('Asap', 'Smoke'), place: SMOKE_LABEL },
  ];

  // Skenario disimpan di alamat supaya bisa dibagikan dan bertahan saat dimuat ulang:
  // #abu, #asap di halaman Indonesia, #ash, #smoke di halaman Inggris (keduanya diterima di mana pun).
  const HASH: Record<Hazard, string> = EN ? { minyak: 'oil', abu: 'ash', asap: 'smoke' } : { minyak: 'minyak', abu: 'abu', asap: 'asap' };
  const ALIAS: Record<string, Hazard> = { minyak: 'minyak', oil: 'minyak', abu: 'abu', ash: 'abu', asap: 'asap', smoke: 'asap' };
  const fromHash = (): Hazard => ALIAS[location.hash.slice(1)] ?? 'minyak';
  let hazard = $state<Hazard>(fromHash());
  let langHref = $state(otherLangUrl());
  $effect(() => {
    const target = hazard === 'minyak' ? location.pathname + location.search : `#${HASH[hazard]}`;
    history.replaceState(null, '', target);
    langHref = otherLangUrl();
  });
  const current = $derived(HAZARDS.find((z) => z.id === hazard)!);

  // Layar pembuka hanya otomatis di kunjungan pertama, dan tidak bila tautan sudah menunjuk skenario.
  let intro = $state(!introSeen() && !location.hash);
</script>

<svelte:window onhashchange={() => (hazard = fromHash())} />

<div class="app">
  <header>
    <h1><span class="logo" aria-hidden="true">∫</span><span class="title">{tr('Peta Bencana · Kalkulus Integral', 'Disaster Map · Integral Calculus')}</span></h1>
    <div class="switch" role="tablist" aria-label={tr('Skenario', 'Scenario')}>
      {#each HAZARDS as z (z.id)}
        <button role="tab" aria-selected={hazard === z.id} class:on={hazard === z.id} onclick={() => (hazard = z.id)}>
          <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[z.id]} /></svg>
          <span class="long">{z.label}</span><span class="short">{z.short}</span>
        </button>
      {/each}
    </div>
    <span class="scenario" title={current.place}>{current.place}</span>
    <nav class="lang" aria-label={tr('Bahasa', 'Language')}>
      {#if EN}
        <a href={langHref} hreflang="id" lang="id" title="Bahasa Indonesia">ID</a><span class="on" aria-current="page">EN</span>
      {:else}
        <span class="on" aria-current="page">ID</span><a href={langHref} hreflang="en" lang="en" title="English">EN</a>
      {/if}
    </nav>
    <a
      class="help"
      href={AUTHOR.linkedin}
      target="_blank"
      rel="noopener author"
      aria-label={tr(`${AUTHOR.name} di LinkedIn`, `${AUTHOR.name} on LinkedIn`)}
      title={tr(`Dibuat oleh ${AUTHOR.name} · LinkedIn`, `Made by ${AUTHOR.name} · LinkedIn`)}
    >
      <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-4 0v7h-4v-7a6 6 0 0 1 6-6zM2 9h4v12H2zM4 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4z" /></svg>
    </a>
    <button
      class="help"
      aria-label={tr('Tentang aplikasi dan cara pakai', 'About this app and how to use it')}
      title={tr('Tentang aplikasi', 'About this app')}
      onclick={() => (intro = true)}
    >
      <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01" /></svg>
    </button>
  </header>

  {#key hazard}
    <div class="stage" in:fade={{ duration: 220 }}>
      {#if hazard === 'minyak'}
        <OilView />
      {:else if hazard === 'abu'}
        <AshView />
      {:else}
        <SmokeView />
      {/if}
    </div>
  {/key}
</div>

<Welcome bind:open={intro} icons={ICONS} onpick={(h) => (hazard = h)} />

<style>
  .app {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
  header {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 14px;
    padding: 7px 14px;
    border-bottom: 1px solid var(--line);
    background: var(--panel);
  }
  h1 {
    margin: 0;
    font-size: 16px;
    display: flex;
    align-items: center;
    gap: 8px;
    white-space: nowrap;
  }
  .title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .logo {
    flex: none;
    width: 28px;
    height: 28px;
    display: grid;
    place-items: center;
    border-radius: 7px;
    background: color-mix(in srgb, var(--accent) 16%, var(--panel-2));
    border: 1px solid color-mix(in srgb, var(--accent) 50%, transparent);
    color: var(--accent);
    font: italic 700 19px/1 'Times New Roman', serif;
  }
  .lang {
    display: flex;
    flex: none;
    padding: 2px;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: var(--panel-2);
    font-size: 12.5px;
    font-weight: 600;
  }
  .lang a,
  .lang span {
    min-width: 36px;
    min-height: 30px;
    display: grid;
    place-items: center;
    border-radius: 999px;
    color: var(--muted);
    text-decoration: none;
  }
  .lang a:hover {
    color: var(--text);
  }
  .lang .on {
    background: var(--accent);
    color: #1a1a1a;
  }
  .help {
    box-sizing: border-box;
    border: 1px solid var(--line);
    background: var(--panel-2);
    width: 36px;
    height: 36px;
    padding: 0;
    display: grid;
    place-items: center;
    flex: none;
    border-radius: 999px;
    color: var(--muted);
  }
  a.help .ico {
    width: 17px;
    height: 17px;
  }
  .help:hover {
    color: var(--accent);
    border-color: var(--accent);
  }
  .stage {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .switch {
    display: flex;
    background: var(--panel-2);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 2px;
  }
  .switch button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 34px;
    border: 0;
    background: none;
    padding: 0 12px;
    border-radius: 6px;
    color: var(--muted);
    font-size: 13px;
  }
  .switch button:hover:not(.on) {
    color: var(--text);
    background: var(--panel);
  }
  .switch .ico {
    width: 16px;
    height: 16px;
  }
  .switch button.on {
    background: var(--accent);
    color: #1a1a1a;
    font-weight: 600;
  }
  .short {
    display: none;
  }
  .scenario {
    color: var(--muted);
    font-size: 13px;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    flex: 1 1 200px;
  }
  @media (max-width: 900px) {
    /* di layar sempit halaman ikut tergulir, jadi tinggi tidak dikunci */
    .app {
      height: auto;
      min-height: 100%;
    }
  }
  @media (max-width: 700px) {
    .scenario,
    .long {
      display: none;
    }
    .short {
      display: inline;
    }
    h1 {
      font-size: 15px;
      flex: 1;
      min-width: 0;
    }
    .switch {
      width: 100%;
      order: 3;
    }
    .switch button {
      flex: 1;
      justify-content: center;
      padding: 0 6px;
    }
  }
</style>
