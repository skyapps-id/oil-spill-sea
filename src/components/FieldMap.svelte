<script lang="ts">
  // Peta untuk skenario berbasis medan (abu vulkanik, asap): raster nilai di atas peta
  // dasar, garis/titik anotasi, kota, ikon sumber, legenda, dan popup klik.
  import L from 'leaflet';
  import { tr } from '../lib/i18n';
  import { onMount, untrack } from 'svelte';
  import type { Pt } from '../lib/geo/geometry';
  import type { Projection } from '../lib/geo/projection';
  import type { Grid } from '../lib/hazard/grid';
  import type { Place } from '../lib/hazard/ash';
  import type { Annotation } from '../lib/map/annotations';
  import { addBasemaps } from '../lib/map/basemap';
  import type { RGBA } from '../lib/map/colormap';

  let {
    proj,
    source,
    places = [],
    focus,
    raster = null,
    annotations = [],
    legend = null,
    sweep = null,
    describe,
  }: {
    proj: Projection;
    /** Titik sumber bencana, [lon, lat]. */
    source: { lonLat: Pt; kind: 'volcano' | 'fire'; label: string };
    places?: Place[];
    /** Wilayah yang ditampilkan, dua titik [lon, lat]. Peta di-zoom ulang setiap kali key berganti. */
    focus: { key: string; bounds: [Pt, Pt] };
    /** Raster medan: satu piksel per sel grid. pixelated = tampilkan kotak sel dengan tegas. */
    raster?: { grid: Grid; color: (v: number) => RGBA; pixelated?: boolean; label: string } | null;
    annotations?: Annotation[];
    legend?: { title: string; items: { color: string; label: string }[] } | null;
    /** Animasi jumlah Riemann: banyak kolom raster (dari barat) yang sudah dijumlahkan. null = tidak sedang animasi. */
    sweep?: number | null;
    /** Isi popup saat peta diklik, dari koordinat meter UTM. */
    describe: (x: number, y: number) => string;
  } = $props();

  let container: HTMLDivElement;
  let map: L.Map | undefined = $state();
  let overlay: L.ImageOverlay | undefined;
  /** Salinan raster yang redup, tampil di bawah raster utama selama animasi sapuan. */
  let dimOverlay: L.ImageOverlay | undefined;
  let sweepLine: L.Polyline | undefined;
  let rasterVersion = $state(0);
  let annotLayer: L.LayerGroup | undefined;
  let cursor = $state('');

  const toLatLng = ([x, y]: Pt): L.LatLngTuple => {
    const [lon, lat] = proj.inverse([x, y]);
    return [lat, lon];
  };
  const fmtLat = (v: number) => `${Math.abs(v).toFixed(5)}° ${v < 0 ? tr('LS', 'S') : tr('LU', 'N')}`;
  const fmtLon = (v: number) => `${Math.abs(v).toFixed(5)}° ${v < 0 ? tr('BB', 'W') : tr('BT', 'E')}`;

  const VOLCANO_SVG = `<svg viewBox="0 0 40 32" width="40" height="32"><path d="M2 30 L15 8 Q20 4 25 8 L38 30 Z" fill="#6b5a4c" stroke="#e8d9c8" stroke-width="1.5"/><path d="M15.5 9 Q20 6 24.5 9 L22 13 Q20 11 18 13 Z" fill="#ff6a3d"/><circle cx="20" cy="3" r="2.2" fill="#bbb" opacity=".8"/></svg>`;
  const FIRE_SVG = `<svg viewBox="0 0 28 34" width="28" height="34"><path d="M14 2 C16 9 24 12 24 21 A10 10 0 0 1 4 21 C4 15 8 13 9 8 C11 12 12 13 13 13 C13 9 12 6 14 2 Z" fill="#ff7a1a" stroke="#ffd7a0" stroke-width="1.4"/><path d="M14 16 C15 20 19 21 19 25 A5 5 0 0 1 9 25 C9 22 12 20 14 16 Z" fill="#ffd34d"/></svg>`;

  onMount(() => {
    const m = L.map(container, { zoomControl: true, attributionControl: true });
    // tampilan sementara; zoom sebenarnya diatur efek focus setelah ukuran peta diketahui
    m.setView([source.lonLat[1], source.lonLat[0]], 10);
    const basemaps = addBasemaps(m);
    m.createPane('field').style.zIndex = '405';
    m.createPane('annot').style.zIndex = '630';
    annotLayer = L.layerGroup([], { pane: 'annot' }).addTo(m);

    const isVolcano = source.kind === 'volcano';
    const icon = L.divIcon({
      className: 'hazard-icon',
      html: isVolcano ? VOLCANO_SVG : FIRE_SVG,
      iconSize: isVolcano ? [40, 32] : [28, 34],
      iconAnchor: isVolcano ? [20, 30] : [14, 30],
    });
    const srcMarker = L.marker([source.lonLat[1], source.lonLat[0]], { icon, keyboard: false, zIndexOffset: 500 })
      .bindTooltip(source.label)
      .addTo(m);

    const placeLayer = L.layerGroup().addTo(m);
    for (const p of places) {
      L.circleMarker([p.lonLat[1], p.lonLat[0]], {
        radius: 4,
        color: '#0c0c0c',
        weight: 1.5,
        fillColor: '#ffffff',
        fillOpacity: 1,
        interactive: false,
      })
        .bindTooltip(p.name, { permanent: true, direction: 'right', offset: [6, 0], className: 'place-label' })
        .addTo(placeLayer);
    }

    L.control
      .layers(basemaps.layers, { [tr('Kota', 'Towns')]: placeLayer, [tr('Sumber', 'Source')]: srcMarker }, { position: 'topright' })
      .addTo(m);
    L.control.scale({ metric: true, imperial: false }).addTo(m);

    m.on('mousemove', (e: L.LeafletMouseEvent) => {
      cursor = `${fmtLat(e.latlng.lat)}  ${fmtLon(e.latlng.lng)}`;
    });
    m.on('click', (e: L.LeafletMouseEvent) => {
      const [x, y] = proj.forward([e.latlng.lng, e.latlng.lat]);
      const head = `<b>${fmtLat(e.latlng.lat)} ${fmtLon(e.latlng.lng)}</b><br>`;
      L.popup().setLatLng(e.latlng).setContent(head + describe(x, y)).openOn(m);
    });

    map = m;
    return () => m.remove();
  });

  // Raster: grid → kanvas 1 piksel per sel (utara di atas) → gambar di atas peta.
  $effect(() => {
    const r = raster;
    if (!map) return;
    if (!r) {
      overlay?.remove();
      overlay = undefined;
      dimOverlay?.remove();
      dimOverlay = undefined;
      return;
    }
    const g = r.grid;
    const cv = document.createElement('canvas');
    cv.width = g.nx;
    cv.height = g.ny;
    const ctx = cv.getContext('2d')!;
    const img = ctx.createImageData(g.nx, g.ny);
    for (let j = 0; j < g.ny; j++) {
      const row = g.ny - 1 - j;
      for (let i = 0; i < g.nx; i++) {
        const [cr, cg, cb, ca] = r.color(g.v[i + j * g.nx]);
        const o = (i + row * g.nx) * 4;
        img.data[o] = cr;
        img.data[o + 1] = cg;
        img.data[o + 2] = cb;
        img.data[o + 3] = Math.round(ca * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
    const url = cv.toDataURL();
    const bounds = L.latLngBounds([toLatLng([g.x0, g.y0]), toLatLng([g.x0 + g.nx * g.cell, g.y0 + g.ny * g.cell])]);
    const cls = r.pixelated ? 'field-raster pixelated' : 'field-raster';
    if (overlay) {
      overlay.setUrl(url);
      overlay.setBounds(bounds);
      const el = overlay.getElement();
      if (el) el.className = `leaflet-image-layer leaflet-zoom-animated ${cls}`;
    } else {
      overlay = L.imageOverlay(url, bounds, { pane: 'field', interactive: false, className: cls }).addTo(map);
    }
    if (dimOverlay) {
      dimOverlay.setUrl(url);
      dimOverlay.setBounds(bounds);
    }
    untrack(() => rasterVersion++);
  });

  // Sapuan: kolom yang sudah dijumlahkan tampil penuh, sisanya redup, garis kuning di batasnya.
  $effect(() => {
    const k = sweep;
    void rasterVersion;
    const r = untrack(() => raster);
    if (!map || !overlay || !r) return;
    const el = overlay.getElement();
    if (k === null) {
      if (el) el.style.clipPath = '';
      dimOverlay?.remove();
      dimOverlay = undefined;
      sweepLine?.remove();
      sweepLine = undefined;
      return;
    }
    const g = r.grid;
    const frac = Math.max(0, Math.min(1, k / g.nx));
    const b = overlay.getBounds();
    if (!dimOverlay) {
      const url = (el as HTMLImageElement | undefined)?.src ?? '';
      dimOverlay = L.imageOverlay(url, b, {
        pane: 'field',
        interactive: false,
        opacity: 0.22,
        className: r.pixelated ? 'field-raster pixelated' : 'field-raster',
      }).addTo(map);
      overlay.bringToFront();
    }
    if (el) el.style.clipPath = `inset(0 ${((1 - frac) * 100).toFixed(3)}% 0 0)`;
    const lng = b.getWest() + frac * (b.getEast() - b.getWest());
    const pts: L.LatLngTuple[] = [
      [b.getSouth(), lng],
      [b.getNorth(), lng],
    ];
    if (sweepLine) sweepLine.setLatLngs(pts);
    else sweepLine = L.polyline(pts, { pane: 'annot', color: '#f2c94c', weight: 3, interactive: false }).addTo(map);
  });

  // Anotasi: garis, titik, dan label teks.
  $effect(() => {
    const list = annotations;
    if (!map || !annotLayer) return;
    annotLayer.clearLayers();
    for (const a of list) {
      if (a.kind === 'line') {
        const ln = L.polyline(a.pts.map(toLatLng), {
          pane: 'annot',
          color: a.color,
          weight: a.weight,
          dashArray: a.dash,
          interactive: !!a.label,
        });
        if (a.label) ln.bindTooltip(a.label, { sticky: true });
        annotLayer.addLayer(ln);
      } else if (a.kind === 'point') {
        annotLayer.addLayer(
          L.circleMarker(toLatLng(a.at), {
            pane: 'annot',
            radius: 7,
            color: a.color,
            weight: 2.5,
            fillColor: a.color,
            fillOpacity: a.hollow ? 0 : 0.95,
          }).bindTooltip(a.label, { permanent: true, direction: 'right', offset: [8, 0], className: 'annot-label' }),
        );
      } else {
        annotLayer.addLayer(
          L.marker(toLatLng(a.at), {
            pane: 'annot',
            interactive: false,
            keyboard: false,
            icon: L.divIcon({
              className: 'contour-label',
              html: `<span style="color:${a.color ?? '#fff'}">${a.text}</span>`,
              iconSize: [0, 0],
            }),
          }),
        );
      }
    }
  });

  // Zoom ke wilayah fokus saat kuncinya berganti (misal pindah sub-tab), bukan saat slider digeser.
  let ready = $state(false);
  $effect(() => {
    if (!map) return;
    const m = map;
    // tunggu tata letak selesai supaya ukuran peta benar sebelum fitBounds
    const id = requestAnimationFrame(() => {
      m.invalidateSize();
      ready = true;
    });
    return () => cancelAnimationFrame(id);
  });
  $effect(() => {
    const key = focus.key;
    if (!map || !ready) return;
    const b = untrack(() => focus.bounds);
    void key;
    map.fitBounds(L.latLngBounds(b.map(([lon, lat]) => [lat, lon] as L.LatLngTuple)), { padding: [30, 30] });
  });
</script>

<div class="wrap">
  <div class="map" bind:this={container}></div>
  <div class="north" title={tr('Utara', 'North')}>▲<br />{tr('U', 'N')}</div>
  <div class="sim">{tr('SIMULASI · bukan kejadian nyata', 'SIMULATION · not a real event')}</div>
  {#if legend}
    <div class="legend">
      <div class="title">{legend.title}</div>
      {#each legend.items as it (it.label)}
        <div><span class="sw" style:background={it.color}></span>{it.label}</div>
      {/each}
    </div>
  {/if}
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
  @media (max-width: 700px) {
    .legend {
      font-size: 10.5px;
      line-height: 1.45;
      padding: 4px 8px;
      bottom: 40px;
    }
    .sw {
      width: 12px;
      height: 8px;
    }
  }
  .legend .title {
    color: var(--muted);
    margin-bottom: 2px;
  }
  .sw {
    display: inline-block;
    width: 18px;
    height: 10px;
    border-radius: 2px;
    margin-right: 6px;
    vertical-align: -1px;
    border: 1px solid #fff3;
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
