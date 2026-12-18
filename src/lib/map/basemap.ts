// Peta dasar bersama untuk semua skenario.
//
// Default: gaya vektor OpenFreeMap "dark" (daratan hampir hitam, laut abu-abu tua,
// label abu-abu), dirender MapLibre GL di dalam Leaflet lewat plugin
// @maplibre/maplibre-gl-leaflet. Garis pantai dan label tetap tajam di semua zoom.
// MapLibre baru diunduh setelah peta tampil; bila gagal (misal offline), lapisan
// ini diisi OSM gelap supaya peta tidak kosong.
//
// Alternatif: OSM raster yang diwarnai lewat filter CSS (.basemap-dark, .basemap-muted).

import L from 'leaflet';

export const VECTOR_STYLE_URL = 'https://tiles.openfreemap.org/styles/dark';

const OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTR = '&copy; kontributor <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const VECTOR_ATTR =
  '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> ' +
  '&copy; <a href="https://www.openmaptiles.org/" target="_blank">OpenMapTiles</a> ' +
  'Data dari <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>';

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
      vector.addLayer(plugin.maplibreGL({ style: VECTOR_STYLE_URL }));
    })
    .catch(() => {
      vector.addLayer(L.tileLayer(OSM_URL, { maxZoom: 19, attribution: OSM_ATTR, className: 'basemap-dark' }));
    });

  return {
    layers: {
      'Peta gelap (vektor)': vector,
      'Peta gelap biru (OSM)': osmDark,
      'Peta redup (OSM)': osmMuted,
    },
    isDark: (layer) => layer !== osmMuted,
  };
}
