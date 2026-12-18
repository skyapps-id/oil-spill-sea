// Peta dasar bersama untuk semua skenario.
//
// Default: gaya vektor OpenFreeMap "dark" yang diwarnai ulang menjadi biru malam
// (seperti ship.skyapps.id: daratan biru gelap, laut biru tua, label kebiruan), dirender MapLibre GL di dalam Leaflet lewat plugin
// @maplibre/maplibre-gl-leaflet. Garis pantai dan label tetap tajam di semua zoom.
// MapLibre baru diunduh setelah peta tampil; bila gagal (misal offline), lapisan
// ini diisi OSM gelap supaya peta tidak kosong.
//
// Alternatif: OSM raster yang diwarnai lewat filter CSS (.basemap-dark, .basemap-muted).

import L from 'leaflet';
import { tr } from '../i18n';

export const VECTOR_STYLE_URL = 'https://tiles.openfreemap.org/styles/dark';

const OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const VECTOR_ATTR =
  '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> ' +
  '&copy; <a href="https://www.openmaptiles.org/" target="_blank">OpenMapTiles</a> ' +
  'Data <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>';

/** Warna laut biru malam, sama dengan ship.skyapps.id. */
export const SEA_COLOR = '#174468';
/** Warna daratan/latar biru gelap. */
export const LAND_COLOR = '#0f1e30';

/**
 * Warnai ulang gaya "dark" OpenFreeMap menjadi palet biru malam (seperti ship.skyapps.id):
 * daratan biru gelap, laut biru tua, jalan dan label kebiruan.
 */
function navyPalette(ml: import('maplibre-gl').Map) {
  const fills: Record<string, string> = {
    water: SEA_COLOR,
    landcover_wood: '#12283b',
    landuse_park: '#12283b',
    landuse_residential: '#132539',
    building: '#1b3049',
    'aeroway-area': '#1b3049',
    road_area_pier: '#16293e',
  };
  for (const { id, type } of ml.getStyle().layers) {
    if (type === 'background') ml.setPaintProperty(id, 'background-color', LAND_COLOR);
    else if (type === 'fill' && fills[id]) {
      ml.setPaintProperty(id, 'fill-pattern', undefined);
      ml.setPaintProperty(id, 'fill-color', fills[id]);
    } else if (type === 'line') {
      const c =
        id === 'waterway'
          ? SEA_COLOR
          : id.startsWith('boundary')
            ? '#4a6c8f'
            : id.includes('casing')
              ? LAND_COLOR
              : '#24405c';
      ml.setPaintProperty(id, 'line-color', c);
    } else if (type === 'symbol') {
      ml.setPaintProperty(id, 'text-color', '#8fb0cf');
      ml.setPaintProperty(id, 'text-halo-color', '#0b1826');
    }
  }
}

export interface Basemaps {
  /** Lapisan untuk kontrol pilihan peta dasar. */
  layers: Record<string, L.Layer>;
  /** true bila peta dasar yang aktif bernada gelap. */
  isDark: (layer: L.Layer) => boolean;
}

/** Pasang peta dasar default ke peta dan kembalikan daftar pilihannya. */
export function addBasemaps(m: L.Map): Basemaps {
  // atribusi OpenFreeMap/OpenMapTiles/OSM dibawa oleh gaya vektornya sendiri
  const vector = L.layerGroup().addTo(m);
  const osmDark = L.tileLayer(OSM_URL, { maxZoom: 19, attribution: OSM_ATTR, className: 'basemap-dark' });
  const osmMuted = L.tileLayer(OSM_URL, { maxZoom: 19, attribution: OSM_ATTR, className: 'basemap-muted' });

  Promise.all([
    import('maplibre-gl'),
    import('@maplibre/maplibre-gl-leaflet'),
    // MapLibre v6 memuat worker dari file terpisah; Vite menyalinnya sebagai aset
    import('maplibre-gl/dist/maplibre-gl-worker.mjs?url'),
    import('maplibre-gl/dist/maplibre-gl.css'),
  ])
    .then(([maplibre, plugin, worker]) => {
      maplibre.setWorkerUrl(worker.default);
      const gl = plugin.maplibreGL({ style: VECTOR_STYLE_URL });
      vector.addLayer(gl);
      const ml = gl.getMaplibreMap();
      if (ml.isStyleLoaded()) navyPalette(ml);
      else ml.once('load', () => navyPalette(ml));
    })
    .catch(() => {
      vector.addLayer(L.tileLayer(OSM_URL, { maxZoom: 19, attribution: OSM_ATTR, className: 'basemap-dark' }));
    });

  return {
    layers: {
      [tr('Peta biru malam (vektor)', 'Night-blue map (vector)')]: vector,
      [tr('Peta gelap biru (OSM)', 'Dark blue map (OSM)')]: osmDark,
      [tr('Peta redup (OSM)', 'Muted map (OSM)')]: osmMuted,
    },
    isDark: (layer) => layer !== osmMuted,
  };
}
