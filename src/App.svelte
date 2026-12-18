<script lang="ts">
  import OilView, { OIL_LABEL } from './components/OilView.svelte';
  import AshView, { ASH_LABEL } from './components/AshView.svelte';
  import SmokeView, { SMOKE_LABEL } from './components/SmokeView.svelte';

  type Hazard = 'minyak' | 'abu' | 'asap';
  const HAZARDS: { id: Hazard; label: string; place: string }[] = [
    { id: 'minyak', label: 'Tumpahan minyak', place: OIL_LABEL },
    { id: 'abu', label: 'Abu vulkanik', place: ASH_LABEL },
    { id: 'asap', label: 'Asap karhutla', place: SMOKE_LABEL },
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
          {z.label}
        </button>
      {/each}
    </div>
    <span class="scenario">{current.place}</span>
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
    border: 0;
    background: none;
    padding: 4px 12px;
    border-radius: 6px;
    color: var(--muted);
    font-size: 13px;
  }
  .switch button.on {
    background: var(--accent);
    color: #1a1a1a;
    font-weight: 600;
  }
  .scenario {
    color: var(--muted);
    font-size: 13px;
  }
</style>
