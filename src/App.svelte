<script lang="ts">
  import MapView from './components/MapView.svelte';
  import IntegralPanel from './components/IntegralPanel.svelte';
  import Model1DPanel from './components/Model1DPanel.svelte';
  import { buildScenario } from './lib/data/simulatedSpill';
  import { buildPatches, patchVolume } from './lib/data/patches';
  import { utmFor } from './lib/geo/projection';
  import { THICKNESS_CLASSES } from './lib/integral/bonn';
  import { fmt, fmtArea, m3ToLiter } from './lib/integral/units';

  const scenario = buildScenario();
  const proj = utmFor(scenario.source[0], scenario.source[1]);
  const patches = buildPatches(scenario.spill, proj);

  let selectedId = $state<string | null>(null);
  /** null = seluruh patch, selain itu hanya satu kelas ketebalan (misal area hitam). */
  let selectedClassId = $state<number | null>(null);
  function select(id: string, classId: number | null) {
    selectedId = id;
    selectedClassId = classId;
  }
  let tab = $state<'area' | 'model'>('area');
  let sweepX = $state<number | null>(null);
  const selected = $derived(patches.find((p) => p.id === selectedId) ?? null);

  // pindah tab → panel kembali ke atas
  let contentEl: HTMLDivElement;
  $effect(() => {
    void tab;
    if (contentEl) contentEl.scrollTop = 0;
  });
</script>

<div class="app">
  <header>
    <h1>Peta Tumpahan Minyak · Kalkulus Integral</h1>
    <span class="scenario">{scenario.name} · UTM {proj.zone}{proj.south ? 'S' : 'N'}</span>
  </header>

  <main>
    <div class="map">
      <MapView {scenario} {proj} {patches} {selectedId} {selectedClassId} {sweepX} onselect={select} />
    </div>

    <aside>
      <nav>
        <button class:active={tab === 'area'} onclick={() => (tab = 'area')}>Area di peta</button>
        <button class:active={tab === 'model'} onclick={() => (tab = 'model')}>Model 1D</button>
      </nav>

      <div class="content" bind:this={contentEl}>
        {#if tab === 'area'}
          <h3>Patch tumpahan</h3>
          <table class="patches">
            <thead><tr><th>Patch</th><th class="num">Luas</th><th class="num">Volume (L)</th></tr></thead>
            <tbody>
              {#each patches as p (p.id)}
                <tr class:sel={p.id === selectedId} onclick={() => select(p.id, null)}>
                  <td>{p.name}</td>
                  <td class="num">{fmtArea(p.area)}</td>
                  <td class="num">{fmt(m3ToLiter(patchVolume(p)))}</td>
                </tr>
              {/each}
            </tbody>
          </table>

          <div class="legend">
            {#each THICKNESS_CLASSES as c (c.id)}
              <div>
                <span class="swatch" style:background={c.color}></span>{c.name}
                <span class="muted">{fmt(c.minUm, 2)}{c.maxUm === null ? '+' : `–${fmt(c.maxUm)}`} µm</span>
              </div>
            {/each}
          </div>

          {#if selected}
            <IntegralPanel
              patch={selected}
              classId={selectedClassId}
              onclass={(c) => (selectedClassId = c)}
              onsweep={(x) => (sweepX = x)}
            />
          {:else}
            <p class="hint">
              Klik satu warna di peta (misalnya area hitam pekat) untuk menghitung volume kelas itu saja, atau klik
              baris tabel di atas untuk seluruh patch.
            </p>
          {/if}
        {:else}
          <Model1DPanel />
        {/if}
      </div>
    </aside>
  </main>
</div>

<style>
  .app {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
  header {
    display: flex;
    align-items: baseline;
    gap: 12px;
    padding: 8px 14px;
    border-bottom: 1px solid var(--line);
    background: var(--panel);
  }
  h1 {
    margin: 0;
    font-size: 16px;
  }
  .scenario {
    color: var(--muted);
    font-size: 13px;
  }
  main {
    flex: 1;
    display: grid;
    grid-template-columns: 1fr clamp(480px, 40vw, 680px);
    min-height: 0;
  }
  .map {
    position: relative;
    min-height: 0;
  }
  aside {
    display: flex;
    flex-direction: column;
    background: var(--panel);
    border-left: 1px solid var(--line);
    min-height: 0;
  }
  nav {
    display: flex;
    gap: 6px;
    padding: 10px 14px 0;
  }
  nav button.active {
    border-color: var(--accent);
    color: var(--accent);
  }
  .content {
    overflow-y: auto;
    padding: 12px 14px 24px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  h3 {
    margin: 0;
    font-size: 14px;
  }
  .patches tr {
    cursor: pointer;
  }
  .patches tr.sel td {
    color: var(--accent);
  }
  .legend {
    display: grid;
    gap: 4px;
    font-size: 13px;
  }
  .legend .muted {
    margin-left: 6px;
    font-size: 12px;
  }
  .hint {
    color: var(--muted);
    margin: 0;
  }

  @media (max-width: 900px) {
    main {
      grid-template-columns: 1fr;
      grid-template-rows: 55vh auto;
    }
    aside {
      border-left: 0;
      border-top: 1px solid var(--line);
    }
    .content {
      overflow: visible;
    }
  }
</style>
