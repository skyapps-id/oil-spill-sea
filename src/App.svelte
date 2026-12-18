<script lang="ts">
  import OilView, { OIL_LABEL } from './components/OilView.svelte';
  import AshView, { ASH_LABEL } from './components/AshView.svelte';
  import SmokeView, { SMOKE_LABEL } from './components/SmokeView.svelte';

  type Hazard = 'minyak' | 'abu' | 'asap';
  // Ikon garis (gaya Lucide): tetes minyak, gunung, api.
  const ICONS: Record<Hazard, string> = {
    minyak: 'M12 2.7l5.7 5.7a8 8 0 1 1-11.3 0z',
    abu: 'M8 3l4 8 5-5 5 15H2L8 3z',
    asap: 'M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3a2.5 2.5 0 0 0 2.5 2.5z',
  };
  const HAZARDS: { id: Hazard; label: string; short: string; place: string }[] = [
    { id: 'minyak', label: 'Tumpahan minyak', short: 'Minyak', place: OIL_LABEL },
    { id: 'abu', label: 'Abu vulkanik', short: 'Abu', place: ASH_LABEL },
    { id: 'asap', label: 'Asap karhutla', short: 'Asap', place: SMOKE_LABEL },
  ];

  // Skenario disimpan di alamat (#abu, #asap) supaya bisa dibagikan dan bertahan saat dimuat ulang.
  const fromHash = (): Hazard => {
    const h = location.hash.slice(1);
    return HAZARDS.some((z) => z.id === h) ? (h as Hazard) : 'minyak';
  };
  let hazard = $state<Hazard>(fromHash());
  $effect(() => {
    const target = hazard === 'minyak' ? location.pathname + location.search : `#${hazard}`;
    history.replaceState(null, '', target);
  });
  const current = $derived(HAZARDS.find((z) => z.id === hazard)!);
</script>

<svelte:window onhashchange={() => (hazard = fromHash())} />

<div class="app">
  <header>
    <h1>Peta Bencana · Kalkulus Integral</h1>
    <div class="switch" role="tablist" aria-label="Skenario">
      {#each HAZARDS as z (z.id)}
        <button role="tab" aria-selected={hazard === z.id} class:on={hazard === z.id} onclick={() => (hazard = z.id)}>
          <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[z.id]} /></svg>
          <span class="long">{z.label}</span><span class="short">{z.short}</span>
        </button>
      {/each}
    </div>
    <span class="scenario" title={current.place}>{current.place}</span>
  </header>

  {#key hazard}
    {#if hazard === 'minyak'}
      <OilView />
    {:else if hazard === 'abu'}
      <AshView />
    {:else}
      <SmokeView />
    {/if}
  {/key}
</div>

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
    }
    .switch {
      width: 100%;
    }
    .switch button {
      flex: 1;
      justify-content: center;
      padding: 0 6px;
    }
  }
</style>
