<script lang="ts">
  // Peta tumpahan minyak (MapLibre GL): poligon kelas tebal, sorotan seleksi, kapal sumber,
  // garis sapuan integral, anotasi panel Penerapan, dan popup klik.
  import type { ExpressionSpecification, FilterSpecification, GeoJSONSource, Map as GLMap, Popup } from 'maplibre-gl';
  import { tr } from '../lib/i18n';
  import { onMount, untrack } from 'svelte';
  import type { Scenario } from '../lib/data/simulatedSpill';
  import { classAt, selectionBBox, selectionVolume, type Patch } from '../lib/data/patches';
  import { THICKNESS_CLASSES } from '../lib/integral/bonn';
  import type { Projection } from '../lib/geo/projection';
  import type { Pt } from '../lib/geo/geometry';
  import { fmt, m3ToLiter } from '../lib/integral/units';
  import { shipImageUrl, SHIP_IMAGE_PAD, SHIP_LENGTH_M } from '../lib/map/ship';
  import type { Annotation } from '../lib/map/annotations';
  import {
    annotationLayer,
    boundsOf,
    createMap,
    fmtLat,
    fmtLon,
    hoverTip,
    LayersControl,
    matchColor,
    sweepLayer,
    type ML,
  } from '../lib/map/gl';

  let {
    scenario,
    proj,
    patches,
    selectedId,
    selectedClassId = null,
    sweepX = null,
    annotations = [],
    annotationKey = '',
    onselect,
  }: {
    scenario: Scenario;
    proj: Projection;
    patches: Patch[];
    selectedId: string | null;
    /** null = seluruh patch, selain itu hanya satu kelas ketebalan. */
    selectedClassId?: number | null;
    /** Posisi garis sapuan dalam meter UTM (sumbu x), atau null. */
    sweepX?: number | null;
    /** Titik dan garis tambahan (meter UTM), misalnya titik pusat atau boom. */
    annotations?: Annotation[];
    /** Peta di-zoom ke anotasi setiap kali kunci ini berganti. */
    annotationKey?: string;
    onselect: (id: string, classId: number | null) => void;
  } = $props();

  /** Arah haluan kapal, derajat dari utara searah jarum jam. */
  const SHIP_HEADING_DEG = 295;
  /** Kapal digambar 2x ukuran asli (250 m) supaya tetap terlihat di tampilan awal. */
  const SHIP_SCALE = 2;

  let container: HTMLDivElement;
  let map: GLMap | undefined = $state();
  let annot: ReturnType<typeof annotationLayer> | undefined;
  let setSweep: ((pts: Pt[] | null) => void) | undefined;
  /** true bila peta dasar gelap aktif: kelas tebal diberi tepi bercahaya supaya tidak hilang. */
  let dark = $state(true);
  let cursor = $state('');
  let loading = $state(true);

  const toLngLat = ([x, y]: Pt): Pt => proj.inverse([x, y]);

  /** Opasitas dasar tiap kelas: kilau tipis tembus pandang, warna asli hampir pekat. */
  const BASE_OPACITY: ExpressionSpecification = ['match', ['get', 'classId'], 1, 0.42, 2, 0.62, 3, 0.85, 4, 0.95, 0.8];
  const CLASS_COLOR = matchColor('classId', THICKNESS_CLASSES.map((c) => [c.id, c.color]), '#000');

  /** Kondisi "diredupkan": kelas lebih tipis dari kelas terpilih di patch terpilih. */
  function dimExpr(id: string | null, cid: number | null): ExpressionSpecification {
    if (id === null || cid === null) return ['boolean', false];
    return ['all', ['==', ['get', 'patchId'], id], ['<', ['get', 'classId'], cid]];
  }

  onMount(() => {
    let disposed = false;
    let m: GLMap | undefined;
    // Tampilan awal: semua patch dan kapal pas di layar, tidak tenggelam di laut kosong.
    const [sx, sy] = proj.forward(scenario.source);
    const corners = patches.flatMap((p): Pt[] => [
      [p.bbox.minX, p.bbox.minY],
      [p.bbox.maxX, p.bbox.maxY],
    ]);
    const bounds = boundsOf([...corners, [sx, sy] as Pt].map(toLngLat));
    // di layar sempit legenda menutupi sepertiga bawah peta: sisakan ruang di bawah
    const padding = container.clientWidth < 700 ? { top: 60, left: 30, right: 30, bottom: 150 } : 60;

    Promise.all([createMap(container, { bounds, padding }), shipImageUrl(SHIP_HEADING_DEG)]).then(
      ([{ ml, map: gl, vector }, shipUrl]) => {
        if (disposed) return gl.remove();
        m = gl;
        setup(ml, gl, vector, shipUrl);
        map = gl;
        loading = false;
      },
    );
    return () => {
      disposed = true;
      m?.remove();
    };
  });

  function setup(ml: ML, m: GLMap, vector: boolean, shipUrl: string) {
    // Minyak: isi per kelas, tepi dilembutkan dengan garis kabur berwarna sama (seperti di citra).
    m.addSource('spill', { type: 'geojson', data: scenario.spill });
    m.addLayer({
      id: 'oil-feather',
      type: 'line',
      source: 'spill',
      paint: { 'line-color': CLASS_COLOR, 'line-width': 6, 'line-blur': 6, 'line-opacity': ['*', BASE_OPACITY, 0.35] },
    });
    m.addLayer({
      id: 'oil-fill',
      type: 'fill',
      source: 'spill',
      paint: { 'fill-color': CLASS_COLOR, 'fill-opacity': BASE_OPACITY, 'fill-antialias': true },
    });
    // di laut gelap, kelas tebal diberi tepi cokelat terang yang kabur (tampak seperti cahaya)
    m.addLayer({
      id: 'oil-glow',
      type: 'line',
      source: 'spill',
      filter: ['>=', ['get', 'classId'], 3],
      paint: {
        'line-color': ['match', ['get', 'classId'], 4, '#c08a58', '#a5784f'],
        'line-width': 1.6,
        'line-blur': 1.5,
        'line-opacity': 0.9,
      },
    });
    m.addLayer({
      id: 'oil-hl',
      type: 'line',
      source: 'spill',
      filter: ['==', ['get', 'patchId'], '__none__'],
      paint: { 'line-color': '#f2c94c', 'line-width': 1.6 },
    });

    // Kapal tanker tampak atas di titik sumber: gambar yang menempel di peta, jadi ukurannya
    // selalu sebanding dengan peta dan ikut zoom dengan halus seperti tumpahannya.
    const [slon, slat] = scenario.source;
    const half = (SHIP_SCALE * SHIP_LENGTH_M) / (1 - 2 * SHIP_IMAGE_PAD) / 2;
    const dLat = half / 111_320;
    const dLon = half / (111_320 * Math.cos((slat * Math.PI) / 180));
    m.addSource('ship', {
      type: 'image',
      url: shipUrl,
      coordinates: [
        [slon - dLon, slat + dLat],
        [slon + dLon, slat + dLat],
        [slon + dLon, slat - dLat],
        [slon - dLon, slat - dLat],
      ],
    });
    m.addLayer({ id: 'ship', type: 'raster', source: 'ship', paint: { 'raster-fade-duration': 0 } });

    setSweep = sweepLayer(m);
    annot = annotationLayer(ml, m);

    m.addControl(
      new LayersControl({
        vector,
        overlays: [
          {
            label: tr('Tumpahan (simulasi)', 'Spill (simulation)'),
            visible: true,
            set: (v) => {
              for (const id of ['oil-feather', 'oil-fill', 'oil-glow', 'oil-hl'])
                m.setLayoutProperty(id, 'visibility', v ? 'visible' : 'none');
            },
          },
          { label: tr('Sumber', 'Source'), visible: true, set: (v) => m.setLayoutProperty('ship', 'visibility', v ? 'visible' : 'none') },
        ],
        // di peta redup kilau terang dan inti hitam sama-sama kontras tanpa tepi bercahaya
        onBasemap: (id) => (dark = id !== 'osm-muted'),
      }),
      'top-right',
    );

    const tip = hoverTip(ml, m);
    const shipLabel = tr('Kapal tanker, sumber kebocoran (simulasi)', 'Tanker, source of the leak (simulation)');
    m.on('mousemove', (e) => {
      cursor = `${fmtLat(e.lngLat.lat)}  ${fmtLon(e.lngLat.lng)}`;
      const lineLabel = annot?.labelAt(e.point);
      if (lineLabel) return tip.show(e.lngLat, lineLabel);
      // kapal: jarak ke titik sumber di layar, kurang dari sepertiga panjang kapal
      const c = m.project([slon, slat]);
      const lenPx = Math.abs(m.project([slon + dLon, slat]).x - c.x) * (1 - 2 * SHIP_IMAGE_PAD);
      const onShip = m.getLayoutProperty('ship', 'visibility') !== 'none' && Math.hypot(e.point.x - c.x, e.point.y - c.y) < Math.max(8, lenPx / 3);
      if (onShip) tip.show(e.lngLat, shipLabel);
      else tip.hide();
    });
    m.getCanvas().addEventListener('mouseleave', () => tip.hide());

    let popup: Popup | undefined;
    m.on('click', (e) => {
      popup?.remove();
      popup = new ml.Popup({ maxWidth: '320px' }).setLngLat(e.lngLat).setHTML(identify(e.lngLat.lng, e.lngLat.lat)).addTo(m);
    });
  }

  function identify(lng: number, lat: number): string {
    const [x, y] = proj.forward([lng, lat]);
    const [sx, sy] = proj.forward(scenario.source);
    const dist = Math.hypot(x - sx, y - sy);
    let html = `<b>${fmtLat(lat)} ${fmtLon(lng)}</b><br>${tr('Jarak ke sumber', 'Distance to source')}: ${fmt(dist / 1000, 2)} km<br>`;
    const hit = patches.map((p) => ({ p, c: classAt(p, x, y) })).find((h) => h.c);
    if (hit && hit.c) {
      const lo = fmt(hit.c.minUm, 2);
      const hi = hit.c.maxUm === null ? '…' : fmt(hit.c.maxUm, 0);
      html +=
        `${tr('Kelas', 'Class')}: <span class="swatch" style="background:${hit.c.color}"></span>${hit.c.name} (${lo}–${hi} µm)<br>` +
        `Patch: ${hit.p.name}<br>${tr('Volume area kelas ini (nominal)', 'Volume of this class area (nominal)')}: ${fmt(m3ToLiter(selectionVolume(hit.p, hit.c.id)))} L`;
      onselect(hit.p.id, hit.c.id);
    } else {
      html += `<span class="muted">${tr('Tidak ada minyak di titik ini', 'No oil at this point')}</span>`;
    }
    return html;
  }

  // Sorot seleksi (seluruh patch atau satu kelas); juga dijalankan ulang saat peta dasar berganti.
  $effect(() => {
    const id = selectedId;
    const cid = selectedClassId;
    const isDark = dark;
    const m = map;
    if (!m) return;
    const dim = dimExpr(id, cid);
    const op: ExpressionSpecification = ['case', dim, ['*', BASE_OPACITY, 0.3], BASE_OPACITY];
    m.setPaintProperty('oil-fill', 'fill-opacity', op);
    m.setPaintProperty('oil-feather', 'line-opacity', ['*', op, 0.35]);
    m.setPaintProperty('oil-glow', 'line-opacity', ['case', dim, 0.25, 0.9]);
    m.setLayoutProperty('oil-glow', 'visibility', isDark ? 'visible' : 'none');
    // Garis sorotan: batas luar seleksi, dan batas dalamnya bila satu kelas dipilih.
    const hl: FilterSpecification =
      id === null
        ? ['==', ['get', 'patchId'], '__none__']
        : [
            'all',
            ['==', ['get', 'patchId'], id],
            cid === null ? ['==', ['get', 'classId'], 1] : ['in', ['get', 'classId'], ['literal', [cid, cid + 1]]],
          ];
    m.setFilter('oil-hl', hl);
  });

  // Zoom ke seleksi. Seleksi bawaan saat peta pertama dibuka tidak di-zoom, supaya semua patch tetap terlihat.
  let initialSelection = true;
  $effect(() => {
    const id = selectedId;
    const cid = selectedClassId;
    const m = map;
    if (!m) return;
    if (initialSelection) {
      initialSelection = false;
      return;
    }
    const p = patches.find((q) => q.id === id);
    if (p) {
      const b = selectionBBox(p, cid);
      m.fitBounds(boundsOf([toLngLat([b.minX, b.minY]), toLngLat([b.maxX, b.maxY])]), { padding: 40, maxZoom: 15 });
    }
  });

  // Garis kuning sapuan integral.
  $effect(() => {
    const x = sweepX;
    const m = map;
    if (!m || !setSweep) return;
    const p = patches.find((q) => q.id === selectedId);
    if (x === null || !p) return setSweep(null);
    const b = selectionBBox(p, selectedClassId);
    setSweep([toLngLat([x, b.minY]), toLngLat([x, b.maxY])]);
  });

  // Anotasi dari panel Penerapan.
  $effect(() => {
    const list = annotations;
    if (!map || !annot) return;
    annot.set(list, toLngLat);
  });

  // Zoom ke anotasi saat kuncinya berganti (misal pindah sub-tab).
  $effect(() => {
    const key = annotationKey;
    const m = map;
    if (!m || !key) return;
    const list = untrack(() => annotations);
    const pts = list.flatMap((a) => (a.kind === 'line' ? a.pts : [a.at]));
    if (pts.length === 0) return;
    m.fitBounds(boundsOf(pts.map(toLngLat)), { padding: 60, maxZoom: 15 });
  });
</script>

<div class="wrap">
  <div class="map" bind:this={container}></div>
  {#if loading}<div class="loading">{tr('Memuat peta…', 'Loading map…')}</div>{/if}
  <div class="north" title={tr('Utara', 'North')}>▲<br />{tr('U', 'N')}</div>
  <div class="sim">{tr('SIMULASI · bukan kejadian nyata', 'SIMULATION · not a real event')}</div>
  <div class="legend">
    <div class="title">{tr('Tebal minyak (Bonn Agreement)', 'Oil thickness (Bonn Agreement)')}</div>
    {#each THICKNESS_CLASSES as c (c.id)}
      <div>
        <span class="sw" style:background={c.color}></span>{c.name.replace(/ \(.*\)$/, '')}
        <span class="range">{fmt(c.minUm, 2)}{c.maxUm === null ? '+' : `–${fmt(c.maxUm)}`} µm</span>
      </div>
    {/each}
  </div>
  <div class="cursor">{cursor}</div>
</div>

<style>
  .wrap {
    position: relative;
    height: 100%;
  }
  .map {
    position: absolute;
    inset: 0;
  }
  .loading {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: var(--muted);
    pointer-events: none;
  }
  .north {
    position: absolute;
    top: 82px;
    left: 10px;
    z-index: 3;
    background: #000a;
    border-radius: 6px;
    padding: 4px 8px;
    text-align: center;
    font-weight: 700;
    line-height: 1.1;
    pointer-events: none;
  }
  .sim {
    position: absolute;
    top: 10px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 3;
    background: #e5534bdd;
    color: #fff;
    font-weight: 700;
    letter-spacing: 0.05em;
    padding: 4px 12px;
    border-radius: 4px;
    pointer-events: none;
    white-space: nowrap;
  }
  .legend {
    position: absolute;
    left: 10px;
    bottom: 40px;
    z-index: 3;
    background: #1a2730d9;
    backdrop-filter: blur(4px);
    border: 1px solid var(--line);
    border-radius: 6px;
    padding: 6px 10px;
    font-size: 12px;
    line-height: 1.6;
    pointer-events: none;
  }
  .legend .title {
    color: var(--muted);
    margin-bottom: 2px;
  }
  .legend .range {
    color: var(--muted);
    margin-left: 4px;
    font-size: 11px;
  }
  .sw {
    display: inline-block;
    width: 18px;
    height: 10px;
    border-radius: 2px;
    margin-right: 6px;
    vertical-align: -1px;
    border: 1px solid #fff4;
  }
  @media (max-width: 700px) {
    .legend {
      font-size: 10.5px;
      line-height: 1.45;
      padding: 4px 8px;
      bottom: 40px;
    }
    .legend .range {
      display: none;
    }
  }
  .cursor {
    position: absolute;
    bottom: 30px;
    right: 8px;
    z-index: 3;
    background: #000a;
    padding: 2px 8px;
    border-radius: 4px;
    font-variant-numeric: tabular-nums;
    font-size: 12px;
    pointer-events: none;
  }
</style>
