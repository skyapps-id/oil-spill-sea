<script lang="ts">
  import L from 'leaflet';
  import { tr } from '../lib/i18n';
  import { onMount, untrack } from 'svelte';
  import type { Scenario } from '../lib/data/simulatedSpill';
  import { classAt, selectionBBox, selectionVolume, type Patch } from '../lib/data/patches';
  import { classById, THICKNESS_CLASSES } from '../lib/integral/bonn';
  import type { Projection } from '../lib/geo/projection';
  import { fmt, m3ToLiter } from '../lib/integral/units';
  import { metersPerPixel, shipHtml, SHIP_LENGTH_M } from '../lib/map/ship';
  import type { Annotation } from '../lib/map/annotations';
  import { addBasemaps } from '../lib/map/basemap';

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

  let container: HTMLDivElement;
  let map: L.Map | undefined = $state();
  let spillLayer: L.GeoJSON | undefined;
  let highlightLayer: L.GeoJSON | undefined;

  /** true bila peta dasar gelap aktif: kelas tebal diberi tepi bercahaya supaya tidak hilang. */
  let dark = $state(false);

  /**
   * Gaya minyak per kelas, meniru penampakan dari udara: kilau tipis keperakan dan
   * tembus pandang, metalik abu-abu, warna asli cokelat sampai hitam pekat.
   */
  function oilStyle(classId: number, dimmed: boolean, isDark: boolean): L.PathOptions {
    const c = classById(classId);
    const op = [0, 0.42, 0.62, 0.85, 0.95][classId] ?? 0.8;
    const thick = classId >= 3;
    return {
      fillColor: c.color,
      fillOpacity: dimmed ? op * 0.3 : op,
      // di laut gelap, tepi cokelat terang (diburamkan pane → tampak seperti cahaya)
      stroke: isDark && thick,
      color: classId === 4 ? '#c08a58' : '#a5784f',
      weight: 1.6,
      opacity: dimmed ? 0.25 : 0.9,
    };
  }
  let sweepLine: L.Polyline | undefined;
  let annotLayer: L.LayerGroup | undefined;
  let cursor = $state('');

  const toLatLng = (x: number, y: number): L.LatLngExpression => {
    const [lon, lat] = proj.inverse([x, y]);
    return [lat, lon];
  };

  onMount(() => {
    const [slon, slat] = scenario.source;
    const m = L.map(container, { zoomControl: true, attributionControl: true });
    // Tampilan awal: semua patch dan kapal pas di layar, tidak tenggelam di laut kosong.
    const [sx, sy] = proj.forward(scenario.source);
    const xs = patches.flatMap((p) => [p.bbox.minX, p.bbox.maxX]).concat(sx);
    const ys = patches.flatMap((p) => [p.bbox.minY, p.bbox.maxY]).concat(sy);
    m.fitBounds(
      L.latLngBounds([
        toLatLng(Math.min(...xs), Math.min(...ys)),
        toLatLng(Math.max(...xs), Math.max(...ys)),
      ]),
      // di layar sempit legenda menutupi sepertiga bawah peta: sisakan ruang di bawah
      container.clientWidth < 700
        ? { paddingTopLeft: [30, 60], paddingBottomRight: [30, 150] }
        : { padding: [60, 60] },
    );

    // Peta dasar default gelap (vektor OpenFreeMap). Inti hitam tetap terlihat karena diberi
    // tepi bercahaya; di peta redup kilau terang dan inti hitam sama-sama kontras tanpa tepi.
    const basemaps = addBasemaps(m);
    dark = true;
    m.on('baselayerchange', (e: L.LayersControlEvent) => (dark = basemaps.isDark(e.layer)));

    // Minyak digambar di pane sendiri yang diberi blur (tepi lembut, tanpa garis),
    // sorotan seleksi di pane lain supaya garisnya tetap tajam.
    m.createPane('oil').style.zIndex = '410';
    m.createPane('oilHighlight').style.zIndex = '420';
    m.createPane('annot').style.zIndex = '630';
    annotLayer = L.layerGroup([], { pane: 'annot' }).addTo(m);
    const oilRenderer = L.svg({ pane: 'oil' });
    spillLayer = L.geoJSON(scenario.spill, {
      renderer: oilRenderer,
      style: (f) => oilStyle(f!.properties.classId, false, true),
    } as L.GeoJSONOptions).addTo(m);
    highlightLayer = L.geoJSON(scenario.spill, {
      pane: 'oilHighlight',
      interactive: false,
      style: () => ({ fill: false, opacity: 0, weight: 2 }),
    }).addTo(m);

    // Kapal tanker tampak atas di titik sumber, haluan menghadap SHIP_HEADING_DEG.
    // Ukuran mengikuti skala peta (kapal 250 m), dijepit 32–120 px: tetap terlihat (tapi kecil) saat
    // zoom jauh, dan tidak membengkak menutupi tumpahan saat zoom dekat.
    const SHIP_MIN_PX = 32, SHIP_MAX_PX = 120;
    const shipIcon = (zoom: number) => {
      const real = SHIP_LENGTH_M / metersPerPixel(slat, zoom);
      const px = Math.round(Math.min(SHIP_MAX_PX, Math.max(SHIP_MIN_PX, real)));
      return L.divIcon({ className: 'ship-icon', html: shipHtml(px, SHIP_HEADING_DEG), iconSize: [px, px] });
    };
    const sourceMarker = L.marker([slat, slon], { icon: shipIcon(m.getZoom()), keyboard: false })
      .bindTooltip(tr('Kapal tanker, sumber kebocoran (simulasi)', 'Tanker, source of the leak (simulation)'))
      .addTo(m);
    m.on('zoomend', () => sourceMarker.setIcon(shipIcon(m.getZoom())));

    L.control
      .layers(
        basemaps.layers,
        { [tr('Tumpahan (simulasi)', 'Spill (simulation)')]: spillLayer, [tr('Sumber', 'Source')]: sourceMarker },
        { position: 'topright' },
      )
      .addTo(m);
    L.control.scale({ metric: true, imperial: false }).addTo(m);

    m.on('mousemove', (e: L.LeafletMouseEvent) => {
      cursor = `${fmtLat(e.latlng.lat)}  ${fmtLon(e.latlng.lng)}`;
    });
    m.on('click', (e: L.LeafletMouseEvent) => identify(m, e.latlng));

    map = m;
    return () => m.remove();
  });

  function identify(m: L.Map, ll: L.LatLng) {
    const [x, y] = proj.forward([ll.lng, ll.lat]);
    const [sx, sy] = proj.forward(scenario.source);
    const dist = Math.hypot(x - sx, y - sy);
    let html = `<b>${fmtLat(ll.lat)} ${fmtLon(ll.lng)}</b><br>${tr('Jarak ke sumber', 'Distance to source')}: ${fmt(dist / 1000, 2)} km<br>`;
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
    L.popup().setLatLng(ll).setContent(html).openOn(m);
  }

  const fmtLat = (v: number) => `${Math.abs(v).toFixed(5)}° ${v < 0 ? tr('LS', 'S') : tr('LU', 'N')}`;
  const fmtLon = (v: number) => `${Math.abs(v).toFixed(5)}° ${v < 0 ? tr('BB', 'W') : tr('BT', 'E')}`;

  // Sorot seleksi (seluruh patch atau satu kelas); juga dijalankan ulang saat peta dasar berganti.
  $effect(() => {
    const id = selectedId;
    const cid = selectedClassId;
    const isDark = dark;
    if (!map || !spillLayer || !highlightLayer) return;
    type F = GeoJSON.Feature<GeoJSON.MultiPolygon, { patchId: string; classId: number }>;
    spillLayer.eachLayer((layer) => {
      const f = (layer as L.Polygon).feature as F;
      const dim = f.properties.patchId === id && cid !== null && f.properties.classId < cid;
      (layer as L.Path).setStyle(oilStyle(f.properties.classId, dim, isDark));
    });
    // Garis sorotan: batas luar seleksi, dan batas dalamnya bila satu kelas dipilih.
    highlightLayer.eachLayer((layer) => {
      const f = (layer as L.Polygon).feature as F;
      const hot =
        f.properties.patchId === id &&
        (cid === null ? f.properties.classId === 1 : f.properties.classId === cid || f.properties.classId === cid + 1);
      (layer as L.Path).setStyle({ opacity: hot ? 1 : 0, color: '#f2c94c', weight: 1.6 });
    });
  });

  // Zoom ke seleksi. Seleksi bawaan saat peta pertama dibuka tidak di-zoom, supaya semua patch tetap terlihat.
  let initialSelection = true;
  $effect(() => {
    const id = selectedId;
    const cid = selectedClassId;
    if (!map) return;
    if (initialSelection) {
      initialSelection = false;
      return;
    }
    const p = patches.find((q) => q.id === id);
    if (p) {
      const b = selectionBBox(p, cid);
      map.fitBounds(L.latLngBounds([toLatLng(b.minX, b.minY), toLatLng(b.maxX, b.maxY)]), {
        padding: [40, 40],
        maxZoom: 15,
      });
    }
  });

  // Garis kuning sapuan integral.
  $effect(() => {
    const x = sweepX;
    if (!map) return;
    const p = patches.find((q) => q.id === selectedId);
    if (x === null || !p) {
      sweepLine?.remove();
      sweepLine = undefined;
      return;
    }
    const b = selectionBBox(p, selectedClassId);
    const pts = [toLatLng(x, b.minY), toLatLng(x, b.maxY)];
    if (sweepLine) sweepLine.setLatLngs(pts);
    else sweepLine = L.polyline(pts, { color: '#f2c94c', weight: 3, interactive: false }).addTo(map);
  });

  // Anotasi dari panel Penerapan.
  $effect(() => {
    const list = annotations;
    if (!map || !annotLayer) return;
    annotLayer.clearLayers();
    for (const a of list) {
      if (a.kind === 'line') {
        const ln = L.polyline(
          a.pts.map(([x, y]) => toLatLng(x, y)),
          { pane: 'annot', color: a.color, weight: a.weight, dashArray: a.dash, interactive: !!a.label },
        );
        if (a.label) ln.bindTooltip(a.label, { sticky: true });
        annotLayer.addLayer(ln);
      } else if (a.kind === 'point') {
        const mk = L.circleMarker(toLatLng(a.at[0], a.at[1]), {
          pane: 'annot',
          radius: 7,
          color: a.color,
          weight: 2.5,
          fillColor: a.color,
          fillOpacity: a.hollow ? 0 : 0.95,
        }).bindTooltip(a.label, { permanent: true, direction: 'right', offset: [8, 0], className: 'annot-label' });
        annotLayer.addLayer(mk);
      }
    }
  });

  // Zoom ke anotasi saat kuncinya berganti (misal pindah sub-tab).
  $effect(() => {
    const key = annotationKey;
    if (!map || !key) return;
    const list = untrack(() => annotations);
    const pts = list.flatMap((a) => (a.kind === 'line' ? a.pts : [a.at]));
    if (pts.length === 0) return;
    map.fitBounds(L.latLngBounds(pts.map(([x, y]) => toLatLng(x, y))), { padding: [60, 60], maxZoom: 15 });
  });
</script>

<div class="wrap">
  <div class="map" bind:this={container}></div>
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
  .north {
    position: absolute;
    top: 80px;
    left: 12px;
    z-index: 500;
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
    z-index: 500;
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
    bottom: 34px;
    z-index: 500;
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
    bottom: 26px;
    right: 8px;
    z-index: 500;
    background: #000a;
    padding: 2px 8px;
    border-radius: 4px;
    font-variant-numeric: tabular-nums;
    font-size: 12px;
    pointer-events: none;
  }
</style>
