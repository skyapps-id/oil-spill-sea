<script module lang="ts">
  import { buildScenario } from '../lib/data/simulatedSpill';
  import { buildPatches } from '../lib/data/patches';
  import { utmFor } from '../lib/geo/projection';

  // Dibangun sekali saja, walaupun tampilan ini dibuka-tutup saat ganti skenario.
  const scenario = buildScenario();
  const proj = utmFor(scenario.source[0], scenario.source[1]);
  const patches = buildPatches(scenario.spill, proj);
  export const OIL_LABEL = `${scenario.name} · UTM ${proj.zone}${proj.south ? 'S' : 'N'}`;
</script>

<script lang="ts">
  import MapView from './MapView.svelte';
  import IntegralPanel from './IntegralPanel.svelte';
  import Model1DPanel from './Model1DPanel.svelte';
  import ApplicationsPanel from './ApplicationsPanel.svelte';
  import type { Annotation } from '../lib/map/annotations';
  import { patchVolume } from '../lib/data/patches';
  import { THICKNESS_CLASSES } from '../lib/integral/bonn';
  import { fmt, fmtArea, m3ToLiter } from '../lib/integral/units';

  let selectedId = $state<string | null>(null);
  /** null = seluruh patch, selain itu hanya satu kelas ketebalan (misal area hitam). */
  let selectedClassId = $state<number | null>(null);
  function select(id: string, classId: number | null) {
    selectedId = id;
    selectedClassId = classId;
  }
  let tab = $state<'area' | 'model' | 'terapan'>('area');
  let annotations = $state<Annotation[]>([]);
  let annotationKey = $state('');
  let sweepX = $state<number | null>(null);
  const selected = $derived(patches.find((p) => p.id === selectedId) ?? null);

  // pindah tab → panel kembali ke atas
  let contentEl: HTMLDivElement;
  $effect(() => {
    void tab;
    if (contentEl) contentEl.scrollTop = 0;
  });
</script>

<main class="view">
  <div class="view-map">
    <MapView
      {scenario}
      {proj}
      {patches}
      {selectedId} {selectedClassId}
      {sweepX}
      annotations={tab === 'terapan' ? annotations : []}
      annotationKey={tab === 'terapan' ? annotationKey : ''}
      onselect={select}
    />
  </div>

  <aside class="view-aside">
    <nav class="view-nav">
      <button class:active={tab === 'area'} onclick={() => (tab = 'area')}>Area di peta</button>
      <button class:active={tab === 'model'} onclick={() => (tab = 'model')}>Model 1D</button>
      <button class:active={tab === 'terapan'} onclick={() => (tab = 'terapan')}>Penerapan</button>
    </nav>

    <div class="view-content" bind:this={contentEl}>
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
      {:else if tab === 'model'}
        <Model1DPanel />
      {:else}
        <ApplicationsPanel
          {scenario}
          {proj}
          {patches}
          onannotate={(list, key) => {
            annotations = list;
            annotationKey = key;
          }}
        />
      {/if}
    </div>
  </aside>
</main>

<style>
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
</style>
