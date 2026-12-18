// Peta MapLibre GL bersama untuk semua skenario (sama seperti ship.skyapps.id): zoom kontinu
// dan halus karena peta dasar, tumpahan, raster, dan anotasi digambar oleh satu mesin WebGL.
//
// Peta dasar default: gaya vektor OpenFreeMap "dark" yang diwarnai ulang menjadi biru malam.
// Pilihan lain: OSM raster gelap dan redup. Bila gaya vektor gagal dimuat (misal offline),
// peta memakai OSM gelap supaya tidak kosong.

import type {
  ExpressionSpecification,
  GeoJSONSource,
  IControl,
  LayerSpecification,
  LngLatLike,
  Map as GLMap,
  Marker,
  Popup,
  StyleSpecification,
} from 'maplibre-gl';
import type { Pt } from '../geo/geometry';
import type { Annotation } from './annotations';
import { tr } from '../i18n';

export type ML = typeof import('maplibre-gl');

export const VECTOR_STYLE_URL = 'https://tiles.openfreemap.org/styles/dark';
const OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/** Warna laut biru malam, sama dengan ship.skyapps.id. */
export const SEA_COLOR = '#174468';
/** Warna daratan/latar biru gelap. */
export const LAND_COLOR = '#0f1e30';

let libPromise: Promise<ML> | null = null;

/** Muat MapLibre (sekali saja), termasuk worker dan CSS-nya. */
export function loadMapLibre(): Promise<ML> {
  libPromise ??= Promise.all([
    import('maplibre-gl'),
    // MapLibre v6 memuat worker dari file terpisah; Vite menyalinnya sebagai aset
    import('maplibre-gl/dist/maplibre-gl-worker.mjs?url'),
    import('maplibre-gl/dist/maplibre-gl.css'),
  ]).then(([ml, worker]) => {
    ml.setWorkerUrl(worker.default);
    return ml;
  });
  return libPromise;
}

/**
 * Warnai ulang gaya "dark" OpenFreeMap menjadi palet biru malam: daratan biru gelap,
 * laut biru tua, jalan dan label kebiruan. Diubah di JSON sebelum peta dibuat, jadi tidak berkedip.
 */
function navyPalette(style: StyleSpecification) {
  const fills: Record<string, string> = {
    water: SEA_COLOR,
    landcover_wood: '#12283b',
    landuse_park: '#12283b',
    landuse_residential: '#132539',
    building: '#1b3049',
    'aeroway-area': '#1b3049',
    road_area_pier: '#16293e',
  };
  for (const l of style.layers) {
    const paint = ((l as { paint?: Record<string, unknown> }).paint ??= {});
    if (l.type === 'background') paint['background-color'] = LAND_COLOR;
    else if (l.type === 'fill' && fills[l.id]) {
      delete paint['fill-pattern'];
      paint['fill-color'] = fills[l.id];
    } else if (l.type === 'line') {
      paint['line-color'] =
        l.id === 'waterway' ? SEA_COLOR : l.id.startsWith('boundary') ? '#4a6c8f' : l.id.includes('casing') ? LAND_COLOR : '#24405c';
    } else if (l.type === 'symbol') {
      paint['text-color'] = '#8fb0cf';
      paint['text-halo-color'] = '#0b1826';
    }
  }
}

/** Lapisan OSM raster pilihan; warnanya diatur lewat paint raster, setara filter CSS versi lama. */
const OSM_LAYERS: LayerSpecification[] = [
  {
    id: 'osm-dark',
    type: 'raster',
    source: 'osm',
    layout: { visibility: 'none' },
    // dibalik (brightness min > max) lalu diputar warnanya: laut biru malam, daratan abu-abu gelap
    paint: {
      'raster-brightness-min': 0.95,
      'raster-brightness-max': 0.05,
      'raster-hue-rotate': 180,
      'raster-saturation': -0.45,
      'raster-contrast': -0.15,
    },
  },
  {
    id: 'osm-muted',
    type: 'raster',
    source: 'osm',
    layout: { visibility: 'none' },
    // diredam: laut biru tua kehijauan, daratan abu-abu
    paint: { 'raster-brightness-max': 0.52, 'raster-saturation': -0.35, 'raster-contrast': 0.15, 'raster-hue-rotate': -8 },
  },
];

async function baseStyle(): Promise<{ style: StyleSpecification; vector: boolean }> {
  const osmSource = { type: 'raster' as const, tiles: [OSM_URL], tileSize: 256, maxzoom: 19, attribution: OSM_ATTR };
  try {
    const res = await fetch(VECTOR_STYLE_URL);
    if (!res.ok) throw new Error(String(res.status));
    const style = (await res.json()) as StyleSpecification;
    navyPalette(style);
    style.sources.osm = osmSource;
    style.layers.push(...OSM_LAYERS);
    return { style, vector: true };
  } catch {
    const layers = OSM_LAYERS.map((l) => (l.id === 'osm-dark' ? { ...l, layout: { visibility: 'visible' as const } } : l));
    return {
      style: {
        version: 8,
        sources: { osm: osmSource },
        layers: [{ id: 'bg', type: 'background', paint: { 'background-color': LAND_COLOR } }, ...layers],
      },
      vector: false,
    };
  }
}

export type Bounds = [Pt, Pt];

/**
 * Buat peta MapLibre di container dan tunggu sampai gayanya siap.
 * Rotasi dan kemiringan dimatikan supaya panah utara di pojok peta selalu benar.
 */
export async function createMap(
  container: HTMLElement,
  view: { bounds: Bounds; padding: PaddingOpt; maxZoom?: number } | { center: Pt; zoom: number },
): Promise<{ ml: ML; map: GLMap; vector: boolean }> {
  const [ml, { style, vector }] = await Promise.all([loadMapLibre(), baseStyle()]);
  const map = new ml.Map({
    container,
    style,
    ...('bounds' in view
      ? { bounds: view.bounds, fitBoundsOptions: { padding: view.padding, maxZoom: view.maxZoom ?? 15 } }
      : { center: view.center, zoom: view.zoom }),
    attributionControl: { compact: true },
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    maxPitch: 0,
    maxZoom: 19,
  });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  map.addControl(new ml.NavigationControl({ showCompass: false }), 'top-left');
  map.addControl(new ml.ScaleControl({ unit: 'metric' }), 'bottom-left');
  await new Promise<void>((resolve) => (map.loaded() ? resolve() : map.once('load', () => resolve())));
  // di layar sempit atribusi dilipat jadi tombol ⓘ supaya tidak menutupi peta
  if (container.clientWidth < 700)
    container.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
  return { ml, map, vector };
}

export type PaddingOpt = number | { top: number; bottom: number; left: number; right: number };

/** Batas [[barat, selatan], [timur, utara]] dari sekumpulan titik [lon, lat]. */
export function boundsOf(pts: Pt[]): Bounds {
  const lons = pts.map((p) => p[0]);
  const lats = pts.map((p) => p[1]);
  return [
    [Math.min(...lons), Math.min(...lats)],
    [Math.max(...lons), Math.max(...lats)],
  ];
}

// ---------------------------------------------------------------- pilihan peta dasar

export type BasemapId = 'vector' | 'osm-dark' | 'osm-muted';

/** Kontrol pilihan peta dasar dan lapisan (radio peta dasar, centang lapisan). */
export class LayersControl implements IControl {
  private el?: HTMLDivElement;
  constructor(
    private opts: {
      vector: boolean;
      overlays: { label: string; visible: boolean; set: (v: boolean) => void }[];
      onBasemap: (id: BasemapId) => void;
    },
  ) {}
  onAdd(map: GLMap) {
    const el = document.createElement('div');
    el.className = 'maplibregl-ctrl layers-ctrl';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'layers-btn';
    btn.title = tr('Pilih peta dasar dan lapisan', 'Choose base map and layers');
    btn.setAttribute('aria-label', btn.title);
    btn.innerHTML =
      '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3 2 8l10 5 10-5-10-5Z"/><path d="m2 13 10 5 10-5"/><path d="m2 17.5 10 5 10-5" opacity=".6"/></svg>';
    const panel = document.createElement('div');
    panel.className = 'layers-panel';
    const bases: [BasemapId, string][] = [
      ['vector', tr('Peta biru malam (vektor)', 'Night-blue map (vector)')],
      ['osm-dark', tr('Peta gelap biru (OSM)', 'Dark blue map (OSM)')],
      ['osm-muted', tr('Peta redup (OSM)', 'Muted map (OSM)')],
    ];
    const name = `base-${Math.random().toString(36).slice(2)}`;
    for (const [id, label] of bases) {
      if (id === 'vector' && !this.opts.vector) continue;
      const row = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = name;
      input.checked = this.opts.vector ? id === 'vector' : id === 'osm-dark';
      input.addEventListener('change', () => {
        for (const l of ['osm-dark', 'osm-muted']) map.setLayoutProperty(l, 'visibility', l === id ? 'visible' : 'none');
        this.opts.onBasemap(id);
      });
      row.append(input, ' ', label);
      panel.append(row);
    }
    if (this.opts.overlays.length) panel.append(document.createElement('hr'));
    for (const o of this.opts.overlays) {
      const row = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = o.visible;
      input.addEventListener('change', () => o.set(input.checked));
      row.append(input, ' ', o.label);
      panel.append(row);
    }
    // terbuka saat disentuh/diklik atau disorot mouse
    btn.addEventListener('click', () => el.classList.toggle('open'));
    el.addEventListener('mouseenter', () => el.classList.add('open'));
    el.addEventListener('mouseleave', () => el.classList.remove('open'));
    // sentuhan di luar kontrol menutup panel (di layar sentuh tidak ada mouseleave)
    this.outside = (e: PointerEvent) => {
      if (!el.contains(e.target as Node)) el.classList.remove('open');
    };
    document.addEventListener('pointerdown', this.outside);
    el.append(btn, panel);
    this.el = el;
    return el;
  }
  onRemove() {
    if (this.outside) document.removeEventListener('pointerdown', this.outside);
    this.el?.remove();
  }
  private outside?: (e: PointerEvent) => void;
}

// ---------------------------------------------------------------- tooltip melayang

/** Satu tooltip kecil yang mengikuti mouse, untuk label lapisan (kapal, garis anotasi). */
export function hoverTip(ml: ML, map: GLMap) {
  const popup: Popup = new ml.Popup({
    closeButton: false,
    closeOnClick: false,
    className: 'map-tip',
    offset: 12,
    maxWidth: '280px',
  });
  let shown = '';
  return {
    show(at: LngLatLike, text: string) {
      popup.setLngLat(at);
      if (shown !== text) popup.setText(text);
      if (!shown) popup.addTo(map);
      shown = text;
    },
    hide() {
      if (shown) popup.remove();
      shown = '';
    },
  };
}

// ---------------------------------------------------------------- anotasi

/** Pemisah garis putus-putus SVG ("8 6") → satuan lebar garis MapLibre. */
function dashArray(dash: string, weight: number): number[] {
  return dash
    .trim()
    .split(/[\s,]+/)
    .map((v) => Math.max(0.1, Number(v) / weight));
}

/**
 * Lapisan anotasi (garis, titik berlabel, label teks) di atas peta. Garis digambar WebGL;
 * titik dan label adalah marker HTML yang ikut bergerak tiap frame.
 */
export function annotationLayer(ml: ML, map: GLMap, beforeId?: string) {
  const SRC = 'annot';
  map.addSource(SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer(
    {
      id: 'annot-line',
      type: 'line',
      source: SRC,
      filter: ['!', ['has', 'dash']],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'weight'] },
    },
    beforeId,
  );
  const dashLayers = new Map<string, string>();
  let markers: Marker[] = [];

  /** Id lapisan garis yang bisa memunculkan tooltip. */
  const lineLayers = () => ['annot-line', ...dashLayers.values()];

  function set(list: Annotation[], toLngLat: (p: Pt) => Pt) {
    for (const m of markers) m.remove();
    markers = [];
    const features: GeoJSON.Feature[] = [];
    for (const a of list) {
      if (a.kind === 'line') {
        const props: Record<string, unknown> = { color: a.color, weight: a.weight };
        if (a.label) props.label = a.label;
        if (a.dash) {
          const key = `${a.dash}|${a.weight}`;
          props.dash = key;
          if (!dashLayers.has(key)) {
            const id = `annot-dash-${dashLayers.size}`;
            map.addLayer(
              {
                id,
                type: 'line',
                source: SRC,
                filter: ['==', ['get', 'dash'], key],
                paint: {
                  'line-color': ['get', 'color'],
                  'line-width': ['get', 'weight'],
                  'line-dasharray': dashArray(a.dash, a.weight),
                },
              },
              beforeId,
            );
            dashLayers.set(key, id);
          }
        }
        features.push({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: a.pts.map(toLngLat) } });
      } else if (a.kind === 'point') {
        const el = document.createElement('div');
        el.className = 'annot-pt';
        el.style.borderColor = a.color;
        el.style.background = a.hollow ? 'transparent' : a.color;
        const lab = document.createElement('span');
        lab.className = 'annot-label';
        lab.textContent = a.label;
        el.append(lab);
        markers.push(new ml.Marker({ element: el }).setLngLat(toLngLat(a.at)).addTo(map));
      } else {
        const el = document.createElement('div');
        el.className = 'contour-label';
        const span = document.createElement('span');
        span.style.color = a.color ?? '#fff';
        span.textContent = a.text;
        el.append(span);
        markers.push(new ml.Marker({ element: el, anchor: 'top-left' }).setLngLat(toLngLat(a.at)).addTo(map));
      }
    }
    (map.getSource(SRC) as GeoJSONSource).setData({ type: 'FeatureCollection', features });
  }

  /** Label garis anotasi di bawah titik layar, bila ada. */
  function labelAt(point: { x: number; y: number }): string | null {
    const layers = lineLayers().filter((id) => map.getLayer(id));
    const hit = map
      .queryRenderedFeatures([
        [point.x - 4, point.y - 4],
        [point.x + 4, point.y + 4],
      ], { layers })
      .find((f) => f.properties?.label);
    return (hit?.properties?.label as string | undefined) ?? null;
  }

  return { set, labelAt };
}

// ---------------------------------------------------------------- garis sapuan

/** Garis kuning sapuan integral, dari titik ke titik [lon, lat]; null = sembunyikan. */
export function sweepLayer(map: GLMap) {
  map.addSource('sweep', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'sweep', type: 'line', source: 'sweep', paint: { 'line-color': '#f2c94c', 'line-width': 3 } });
  return (pts: Pt[] | null) =>
    (map.getSource('sweep') as GeoJSONSource).setData(
      pts
        ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts } }
        : { type: 'FeatureCollection', features: [] },
    );
}

/** Ekspresi warna "match" dari pasangan nilai → warna. */
export function matchColor(prop: string, pairs: [number, string][], fallback: string): ExpressionSpecification {
  return ['match', ['get', prop], ...pairs.flat(), fallback] as unknown as ExpressionSpecification;
}

/** Format koordinat untuk kursor dan popup. */
export const fmtLat = (v: number) => `${Math.abs(v).toFixed(5)}° ${v < 0 ? tr('LS', 'S') : tr('LU', 'N')}`;
export const fmtLon = (v: number) => `${Math.abs(v).toFixed(5)}° ${v < 0 ? tr('BB', 'W') : tr('BT', 'E')}`;
