<script lang="ts">
  // Peta untuk skenario berbasis medan (abu vulkanik, asap), MapLibre GL: raster nilai di atas
  // peta dasar, garis/titik anotasi, kota, ikon sumber, legenda, dan popup klik.
  import type { ImageSource, Map as GLMap, Marker, Popup } from 'maplibre-gl';
  import { tr } from '../lib/i18n';
  import { onMount, untrack } from 'svelte';
  import type { Pt } from '../lib/geo/geometry';
  import type { Projection } from '../lib/geo/projection';
  import type { Grid } from '../lib/hazard/grid';
  import type { Place } from '../lib/hazard/ash';
  import type { Annotation } from '../lib/map/annotations';
  import type { RGBA } from '../lib/map/colormap';
  import { annotationLayer, createMap, fmtLat, fmtLon, hoverTip, LayersControl, sweepLayer, type ML } from '../lib/map/gl';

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
  let map: GLMap | undefined = $state();
  let annot: ReturnType<typeof annotationLayer> | undefined;
  let setSweep: ((pts: Pt[] | null) => void) | undefined;
  let cursor = $state('');
  let loading = $state(true);

  /** Piksel raster terakhir (utara di atas), dipakai ulang untuk tiap langkah animasi sapuan. */
  let base: { img: ImageData; grid: Grid; coords: [Pt, Pt, Pt, Pt] } | null = $state(null);

  const toLngLat = ([x, y]: Pt): Pt => proj.inverse([x, y]);
  const fitPad = 30;

  const VOLCANO_SVG = `<svg viewBox="0 0 40 32" width="40" height="32"><path d="M2 30 L15 8 Q20 4 25 8 L38 30 Z" fill="#6b5a4c" stroke="#e8d9c8" stroke-width="1.5"/><path d="M15.5 9 Q20 6 24.5 9 L22 13 Q20 11 18 13 Z" fill="#ff6a3d"/><circle cx="20" cy="3" r="2.2" fill="#bbb" opacity=".8"/></svg>`;
  const FIRE_SVG = `<svg viewBox="0 0 28 34" width="28" height="34"><path d="M14 2 C16 9 24 12 24 21 A10 10 0 0 1 4 21 C4 15 8 13 9 8 C11 12 12 13 13 13 C13 9 12 6 14 2 Z" fill="#ff7a1a" stroke="#ffd7a0" stroke-width="1.4"/><path d="M14 16 C15 20 19 21 19 25 A5 5 0 0 1 9 25 C9 22 12 20 14 16 Z" fill="#ffd34d"/></svg>`;
  /** PNG transparen 1×1, isi awal sumber raster sebelum ada data. */
  const EMPTY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

  onMount(() => {
    let disposed = false;
    let m: GLMap | undefined;
    createMap(container, { bounds: focus.bounds, padding: fitPad }).then(({ ml, map: gl, vector }) => {
      if (disposed) return gl.remove();
      m = gl;
      setup(ml, gl, vector);
      map = gl;
      loading = false;
    });
    return () => {
      disposed = true;
      m?.remove();
    };
  });

  function setup(ml: ML, m: GLMap, vector: boolean) {
    const [w, s] = focus.bounds[0];
    const [e, n] = focus.bounds[1];
    m.addSource('field', {
      type: 'image',
      url: EMPTY_PNG,
      coordinates: [
        [w, n],
        [e, n],
        [e, s],
        [w, s],
      ],
    });
    m.addLayer({
      id: 'field',
      type: 'raster',
      source: 'field',
      layout: { visibility: 'none' },
      paint: { 'raster-fade-duration': 0, 'raster-resampling': 'linear' },
    });
    annot = annotationLayer(ml, m);
    setSweep = sweepLayer(m);

    const tip = hoverTip(ml, m);

    // Ikon sumber (gunung/api) dan titik kota: marker HTML yang ikut bergerak tiap frame.
    const isVolcano = source.kind === 'volcano';
    const icon = document.createElement('div');
    icon.className = 'hazard-icon';
    icon.innerHTML = isVolcano ? VOLCANO_SVG : FIRE_SVG;
    icon.addEventListener('mouseenter', () => tip.show(source.lonLat, source.label));
    icon.addEventListener('mouseleave', () => tip.hide());
    const srcMarker = new ml.Marker({ element: icon, anchor: 'bottom', offset: [0, 2] }).setLngLat(source.lonLat).addTo(m);

    const placeMarkers: Marker[] = places.map((p) => {
      const el = document.createElement('div');
      el.className = 'place-pt';
      const lab = document.createElement('span');
      lab.className = 'place-label';
      lab.textContent = p.name;
      el.append(lab);
      return new ml.Marker({ element: el }).setLngLat(p.lonLat).addTo(m);
    });

    const show = (mk: Marker, v: boolean) => (mk.getElement().style.display = v ? '' : 'none');
    m.addControl(
      new LayersControl({
        vector,
        overlays: [
          { label: tr('Kota', 'Towns'), visible: true, set: (v) => placeMarkers.forEach((mk) => show(mk, v)) },
          { label: tr('Sumber', 'Source'), visible: true, set: (v) => show(srcMarker, v) },
        ],
        onBasemap: () => {},
      }),
      'top-right',
    );

    m.on('mousemove', (ev) => {
      cursor = `${fmtLat(ev.lngLat.lat)}  ${fmtLon(ev.lngLat.lng)}`;
      const label = annot?.labelAt(ev.point);
      if (label) tip.show(ev.lngLat, label);
      else tip.hide();
    });
    m.getCanvas().addEventListener('mouseleave', () => tip.hide());

    let popup: Popup | undefined;
    m.on('click', (ev) => {
      const [x, y] = proj.forward([ev.lngLat.lng, ev.lngLat.lat]);
      const head = `<b>${fmtLat(ev.lngLat.lat)} ${fmtLon(ev.lngLat.lng)}</b><br>`;
      popup?.remove();
      popup = new ml.Popup({ maxWidth: '320px' }).setLngLat(ev.lngLat).setHTML(head + describe(x, y)).addTo(m);
    });
  }

  /** Gambar ImageData ke kanvas → data URL untuk sumber gambar MapLibre. */
  function toUrl(img: ImageData): string {
    const cv = document.createElement('canvas');
    cv.width = img.width;
    cv.height = img.height;
    cv.getContext('2d')!.putImageData(img, 0, 0);
    return cv.toDataURL();
  }

  // Raster: grid → 1 piksel per sel (utara di atas) → gambar yang menempel di keempat sudut grid UTM.
  $effect(() => {
    const r = raster;
    const m = map;
    if (!m) return;
    if (!r) {
      m.setLayoutProperty('field', 'visibility', 'none');
      base = null;
      return;
    }
    const g = r.grid;
    const img = new ImageData(g.nx, g.ny);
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
    const x1 = g.x0 + g.nx * g.cell;
    const y1 = g.y0 + g.ny * g.cell;
    const coords: [Pt, Pt, Pt, Pt] = [
      toLngLat([g.x0, y1]),
      toLngLat([x1, y1]),
      toLngLat([x1, g.y0]),
      toLngLat([g.x0, g.y0]),
    ];
    m.setPaintProperty('field', 'raster-resampling', r.pixelated ? 'nearest' : 'linear');
    base = { img, grid: g, coords };
  });

  // Gambar raster; selama animasi sapuan, kolom yang sudah dijumlahkan tampil penuh dan sisanya
  // redup, dengan garis kuning di batasnya.
  $effect(() => {
    const b = base;
    const k = sweep;
    const m = map;
    if (!m || !b || !setSweep) return;
    let img = b.img;
    const g = b.grid;
    if (k !== null) {
      const cut = Math.max(0, Math.min(g.nx, Math.round(k)));
      img = new ImageData(new Uint8ClampedArray(b.img.data), g.nx, g.ny);
      for (let row = 0; row < g.ny; row++)
        for (let i = cut; i < g.nx; i++) {
          const o = (i + row * g.nx) * 4 + 3;
          img.data[o] = Math.round(img.data[o] * 0.22);
        }
      const x = g.x0 + (cut / g.nx) * g.nx * g.cell;
      setSweep([toLngLat([x, g.y0]), toLngLat([x, g.y0 + g.ny * g.cell])]);
    } else setSweep(null);
    (m.getSource('field') as ImageSource).updateImage({ url: toUrl(img), coordinates: b.coords });
    m.setLayoutProperty('field', 'visibility', 'visible');
  });

  // Anotasi: garis, titik, dan label teks.
  $effect(() => {
    const list = annotations;
    if (!map || !annot) return;
    annot.set(list, toLngLat);
  });

  // Zoom ke wilayah fokus saat kuncinya berganti (misal pindah sub-tab), bukan saat slider digeser.
  let firstFocus = true;
  $effect(() => {
    const key = focus.key;
    const m = map;
    if (!m) return;
    void key;
    if (firstFocus) {
      firstFocus = false;
      return;
    }
    const b = untrack(() => focus.bounds);
    m.fitBounds(b, { padding: fitPad });
  });
</script>

<div class="wrap">
  <div class="map" bind:this={container}></div>
  {#if loading}<div class="loading">{tr('Memuat peta…', 'Loading map…')}</div>{/if}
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
