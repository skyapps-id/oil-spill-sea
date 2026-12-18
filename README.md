# Peta Tumpahan Minyak · Kalkulus Integral

Peta interaktif tumpahan minyak **simulasi** untuk belajar integral. Pilih area minyak di peta, lalu aplikasi menghitung volumenya dalam liter dan menganimasikan jumlah Riemann 2D kolom demi kolom.

Stack: Vite + Svelte 5 + TypeScript + Leaflet. Tanpa backend.

## Menjalankan

```bash
npm install
npm run dev      # server pengembangan
npm test         # unit test (Vitest)
npm run check    # type-check (svelte-check)
npm run build    # hasil statis di dist/
```

## Struktur

| Folder | Isi |
| --- | --- |
| `src/lib/integral/` | Matematika murni tanpa framework: kelas Bonn Agreement, metode numerik 1D, model 1D eksak, jumlah Riemann 2D, konversi satuan |
| `src/lib/geo/` | Geometri bidang (shoelace, titik dalam poligon) dan proyeksi UTM sendiri (deret Krüger, diuji terhadap proj4) |
| `src/lib/data/` | Skenario simulasi Teluk Jakarta (GeoJSON) dan perhitungan volume per patch |
| `src/components/` | Peta Leaflet, panel integral 2D, panel model 1D, perender rumus KaTeX |

## Catatan

- Semua tumpahan adalah simulasi dan diberi label di peta.
- Luas dan volume dihitung dalam meter UTM, bukan dalam derajat.
- Volume acuan dihitung dari luas poligon bersarang: V = Σ (Aₖ − Aₖ₊₁)·hₖ. Jumlah Riemann dibandingkan dengan nilai ini.
- KaTeX baru diunduh saat panel rumus dibuka.
- Peta dasar default: OpenStreetMap mode gelap (filter CSS `.basemap-dark`), supaya kilau terang dan inti cokelat-hitam sama-sama kontras.
- Pilihan lain: OpenStreetMap redup (`.basemap-muted`). Hormati [kebijakan tile OSM](https://operations.osmfoundation.org/policies/tiles/) bila dipakai publik dengan trafik besar.
