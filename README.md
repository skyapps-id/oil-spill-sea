# Peta Bencana · Kalkulus Integral

Peta interaktif berisi tiga skenario bencana **simulasi** untuk belajar integral. Pilih skenario di header; alamat `#abu` dan `#asap` membuka skenario itu langsung.

| Skenario | Lokasi | Integral yang dipelajari |
| --- | --- | --- |
| Tumpahan minyak | Teluk Jakarta | Volume ∬h dA (jumlah Riemann 2D, Fubini), model 1D, massa, dispersan, titik pusat (momen), total bocoran ∫Q dt, fluks lewat boom ∫h·u ds |
| Abu vulkanik | Gunung Merapi | Volume abu dengan sel kasar → halus, rumus Pyle V = 2h₀/k² (substitusi, integral parsial, integral tak wajar), koordinat polar V(r), luas wilayah beban atap ∬1[ρh ≥ L] dA |
| Asap karhutla | Lahan gambut Palangka Raya–Pulang Pisau, Kalimantan Tengah | Emisi ∬ρ·d·EF dA, Gaussian plume dan integral Gauss, kekekalan massa, rata-rata 24 jam (1/T)∫c dt, teorema nilai rata-rata, dosis terhirup ∫c·B dt |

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
| `src/lib/integral/` | Matematika murni tanpa framework: kelas Bonn Agreement, metode numerik 1D, model 1D eksak, jumlah Riemann 2D, konversi satuan, penerapan minyak |
| `src/lib/hazard/` | Grid medan bersama (integral, luas di atas ambang, kontur), model abu Merapi, model asap gambut (Briggs/Pasquill–Gifford, ISPU) |
| `src/lib/geo/` | Geometri bidang (shoelace, titik dalam poligon) dan proyeksi UTM sendiri (deret Krüger, diuji terhadap proj4) |
| `src/lib/data/` | Skenario simulasi Teluk Jakarta (GeoJSON) dan perhitungan volume per patch |
| `src/lib/map/` | Peta dasar, skala warna, anotasi peta, ikon kapal |
| `src/components/` | Tampilan per skenario (`OilView`, `AshView`, `SmokeView`), peta (`MapView`, `FieldMap`), panel pelajaran, perender rumus KaTeX |

## Catatan

- Semua skenario adalah simulasi dan diberi label di peta. Koordinat kota hanya perkiraan.
- Luas dan volume dihitung dalam meter UTM, bukan dalam derajat.
- Minyak: volume acuan dihitung dari luas poligon bersarang, V = Σ (Aₖ − Aₖ₊₁)·hₖ. Jumlah Riemann dibandingkan dengan nilai ini.
- Abu: tebal mengikuti h = h₀·e^(−k√A) dengan isopach elips searah angin, plus tekstur acak. Jumlah grid 250 m selisih < 1 % dari 2h₀/k².
- Asap: bekas terbakar dipecah menjadi blok sumber 1 km lalu plume-nya dijumlahkan. σz dibatasi lapisan campur (σz ≤ 0,8·zi). Cuaca harian (kestabilan, angin, emisi) mengikuti jadwal tetap di `conditionsAt`.
- KaTeX baru diunduh saat panel rumus dibuka.
- Peta dasar default: gaya vektor [OpenFreeMap](https://openfreemap.org) "dark", dirender MapLibre GL di dalam Leaflet (`@maplibre/maplibre-gl-leaflet`). MapLibre (±300 KB gzip) baru diunduh setelah peta tampil. Bila gagal, peta kembali ke OSM gelap.
- Pilihan lain: OpenStreetMap gelap biru (`.basemap-dark`) dan redup (`.basemap-muted`). Hormati [kebijakan tile OSM](https://operations.osmfoundation.org/policies/tiles/) bila dipakai publik dengan trafik besar.
