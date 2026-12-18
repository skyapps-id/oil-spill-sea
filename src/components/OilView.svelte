<script module lang="ts">
  import { buildScenario } from '../lib/data/simulatedSpill';
  import { buildPatches } from '../lib/data/patches';
  import { utmFor } from '../lib/geo/projection';
  import { EN, tr } from '../lib/i18n';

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
  import { fmt, fmtArea, m3ToLiter } from '../lib/integral/units';

  /** Bawaan: patch dengan volume terbesar langsung terpilih, supaya panel integral langsung tampil. */
  const DEFAULT_ID = patches.reduce((a, p) => (patchVolume(p) > patchVolume(a) ? p : a), patches[0]).id;
  let selectedId = $state<string | null>(DEFAULT_ID);
  /** null = seluruh patch, selain itu hanya satu kelas ketebalan (misal area hitam). */
  let selectedClassId = $state<number | null>(null);
  function select(id: string, classId: number | null) {
    selectedId = id;
    selectedClassId = classId;
  }
  type Tab = 'area' | 'model' | 'terapan';
  const OIL_TABS: { id: Tab; label: string }[] = [
    { id: 'area', label: tr('Volume di peta', 'Volume on the map') },
    { id: 'model', label: tr('Model 1D', '1D model') },
    { id: 'terapan', label: tr('Penerapan', 'Applications') },
  ];
  let tab = $state<Tab>('area');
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
    <div class="view-tabs" role="tablist" aria-label={tr('Pelajaran tumpahan minyak', 'Oil spill lessons')}>
      {#each OIL_TABS as t (t.id)}
        <button role="tab" aria-selected={tab === t.id} class:on={tab === t.id} onclick={() => (tab = t.id)}>
          {t.label}
        </button>
      {/each}
    </div>

    <div class="view-content" bind:this={contentEl}>
      <p class="scenario-note"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>
        {#if EN}
          <span>
          Scenario: a tanker is leaking in Jakarta Bay. Wind and currents carry the oil north-northeast, forming three
          slicks whose thickness <i>h(x, y)</i> varies from a thin sheen to thick black oil. How many liters of oil are at
          sea? The answer is an integral. Click the map to see the oil thickness at that point.</span>
        {:else}
          <span>
          Skenario: sebuah kapal tanker bocor di Teluk Jakarta. Angin dan arus menghanyutkan minyak ke utara-timur laut,
          membentuk tiga lapisan dengan tebal <i>h(x, y)</i> yang berbeda-beda, dari kilau tipis sampai minyak hitam pekat.
          Berapa liter minyak yang ada di laut? Jawabannya sebuah integral. Klik peta untuk melihat tebal minyak di titik itu.</span>
        {/if}
      </p>
      {#if tab === 'area'}
        <h3>{tr('Patch tumpahan', 'Spill patches')}</h3>
        <table class="patches">
          <thead><tr><th>Patch</th><th class="num">{tr('Luas', 'Area')}</th><th class="num">Volume (L)</th></tr></thead>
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

        {#if selected}
          <p class="hint">
            {tr(
              'Klik baris lain di tabel untuk mengganti patch, atau klik satu warna di peta (lihat legenda di kiri bawah peta, misalnya area hitam pekat) untuk menghitung kelas itu saja.',
              'Click another row in the table to switch patch, or click one color on the map (see the legend at the bottom left of the map, for example the thick black area) to compute that class only.',
            )}
          </p>
          <IntegralPanel
            patch={selected}
            classId={selectedClassId}
            onclass={(c) => (selectedClassId = c)}
            onsweep={(x) => (sweepX = x)}
          />
        {:else}
          <p class="hint">
            {tr(
              'Klik satu warna di peta (misalnya area hitam pekat) untuk menghitung volume kelas itu saja, atau klik baris tabel di atas untuk seluruh patch.',
              'Click one color on the map (for example the thick black area) to compute the volume of that class only, or click a table row above for the whole patch.',
            )}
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
  .hint {
    color: var(--muted);
    margin: 0;
  }
</style>
