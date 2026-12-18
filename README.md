# Disaster Map · Integral Calculus

An interactive map with three **simulated** disaster scenarios for learning integral calculus: an oil spill, volcanic ash and wildfire smoke. Every number in the side panel is computed from the map, with step-by-step explanations in a short summary and a detailed, formula-level version.

![Oil spill in Jakarta Bay: three slicks from a leaking tanker, with the volume computed as a 2D Riemann sum](docs/screenshots/oil.png)

## Scenarios

Pick a scenario in the header. The hashes `#oil`, `#ash` and `#smoke` open a scenario directly (`#minyak`, `#abu` and `#asap` on the Indonesian page).

| Scenario | Location | Integrals covered |
| --- | --- | --- |
| Oil spill | Jakarta Bay | Volume ∬h dA (2D Riemann sum, Fubini), a 1D model, mass, dispersant, centre of mass (moments), total leak ∫Q dt, flux past a boom ∫h·u ds |
| Volcanic ash | Mount Merapi | Ash volume from coarse to fine cells, Pyle's formula V = 2h₀/k² (substitution, integration by parts, improper integrals), polar coordinates V(r), area where roof load is exceeded ∬1[ρh ≥ L] dA |
| Wildfire smoke | Peatland between Palangka Raya and Pulang Pisau, Central Kalimantan | Emissions ∬ρ·d·EF dA, Gaussian plume and the Gaussian integral, conservation of mass, 24-hour average (1/T)∫c dt, mean value theorem, inhaled dose ∫c·B dt |

| Volcanic ash, Merapi | Wildfire smoke, Kalimantan |
| --- | --- |
| ![Merapi ash in 4 km cells with a 2D Riemann sum](docs/screenshots/ash.png) | ![Gaussian plume of peat smoke drifting toward Palangka Raya, with ISPU threshold lines](docs/screenshots/smoke.png) |

## Two languages

English lives at `/en/` and Indonesian at `/`. The **ID / EN** switch in the header moves between them and keeps the current scenario. All lesson text, formulas, map popups, legends and number formats (12.69 vs 12,69) follow the chosen language.

| Indonesian version | Mobile |
| --- | --- |
| ![The Pyle formula tab for Merapi ash in Indonesian](docs/screenshots/indonesian.png) | <img src="docs/screenshots/mobile.png" alt="Mobile layout: map on top, lesson below" width="280"> |

Each language is its own HTML page (`en/index.html` and `index.html`). Search engines get a matching title, description, canonical URL, `hreflang` links, Open Graph image (`public/og-en.png`, `public/og-id.png`) and JSON-LD. Each page also carries a static summary for crawlers that is replaced once JavaScript runs. `public/sitemap.xml` lists both languages.

In code, text is written as `tr('Indonesian text', 'English text')` or `{#if EN}…{:else}…{/if}`, both from `src/lib/i18n.ts`. The language comes from the `lang` attribute on `<html>`.

## Stack

Vite + Svelte 5 + TypeScript + MapLibre GL + KaTeX. No backend: the build is a set of static files in `dist/` that any static host can serve.

## Running

```bash
npm install
npm run dev      # dev server
npm test         # unit tests (Vitest)
npm run check    # type check (svelte-check)
npm run build    # static output in dist/
```

## Structure

| Folder | Contents |
| --- | --- |
| `src/lib/integral/` | Framework-free math: Bonn Agreement classes, 1D numerical methods, the exact 1D model, 2D Riemann sums, unit conversion, oil applications |
| `src/lib/hazard/` | Shared field grid (integrals, area above a threshold, contours), the Merapi ash model, the peat smoke model (Briggs/Pasquill–Gifford, ISPU) |
| `src/lib/geo/` | Plane geometry (shoelace formula, point in polygon) and a home-grown UTM projection (Krüger series, tested against proj4) |
| `src/lib/data/` | The simulated Jakarta Bay scenario (GeoJSON) and per-patch volume calculation |
| `src/lib/map/` | MapLibre setup (`gl.ts`: night-blue base map, layer switcher, annotations, tooltips), color scales, tanker image |
| `src/lib/i18n.ts` | Active language (`EN`, `LANG`, `LOCALE`), `tr()`, and the URL of the other language |
| `src/components/` | One view per scenario (`OilView`, `AshView`, `SmokeView`), maps (`MapView`, `FieldMap`), lesson panels, KaTeX formula renderer |

## Notes

- Every scenario is a simulation and is labelled as such on the map. Town coordinates are approximate.
- Areas and volumes are computed in UTM meters, not in degrees.
- Oil: the reference volume comes from the areas of nested polygons, V = Σ (Aₖ − Aₖ₊₁)·hₖ. The Riemann sums are compared against it.
- Ash: thickness follows h = h₀·e^(−k√A) with elliptical isopachs stretched downwind, plus random texture. The sum over a 250 m grid is within 1 % of 2h₀/k².
- Smoke: the burned area is split into 1 km source blocks and their plumes are added up. σz is capped by the mixing layer (σz ≤ 0.8·zi). The daily weather (stability, wind, emissions) follows a fixed schedule in `conditionsAt`.
- KaTeX is only downloaded when a formula panel is opened.
- Maps are drawn with MapLibre GL (WebGL), like ship.skyapps.id: base map, spill, rasters and annotations share one renderer, so zooming is continuous and smooth. The tanker is an image pinned to map coordinates (drawn at 2x its real 250 m length), so it scales with the map. MapLibre (about 300 KB gzipped) loads after the page appears.
- Default base map: the OpenFreeMap "dark" vector style ([openfreemap.org](https://openfreemap.org)), recolored to a navy palette before the map is created. If it fails to load, the map falls back to dark OSM tiles.
- Alternatives in the layer switcher: dark blue and muted OpenStreetMap tiles, tinted with raster paint properties. Respect the [OSM tile policy](https://operations.osmfoundation.org/policies/tiles/) if you serve them publicly with heavy traffic.
