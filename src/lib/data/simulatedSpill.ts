// Skenario tumpahan SIMULASI di Teluk Jakarta. Ini bukan data kejadian nyata.
//
// Cara membuatnya meniru proses fisiknya:
//  1. Buat medan ketebalan h(s, t) dalam µm di sistem koordinat arah drift
//     (s = sepanjang drift, t = melintang). Kebocoran terus-menerus dari kapal
//     membentuk plume yang meliuk, melebar dan menipis ke hilir; slick yang
//     sudah lepas berupa gumpalan memanjang. Turbulensi memberi guratan
//     searah angin (windrows) dan bercak terputus-putus.
//  2. Batas kelas Bonn Agreement diambil sebagai kontur h = 0,04 / 5 / 50 / 200 µm.
//     Karena tiap kelas adalah himpunan {h ≥ batas}, kelas tebal selalu berada
//     di dalam kelas tipis, jadi V = Σ (Aₖ − Aₖ₊₁)·hₖ tetap berlaku.
//  3. Kontur diubah ke GeoJSON lon/lat (MultiPolygon per patch per kelas).

import type { Feature, FeatureCollection, MultiPolygon } from 'geojson';
import { contours } from 'd3-contour';
import { utmFor } from '../geo/projection';
import { ringArea, type Pt } from '../geo/geometry';
import { THICKNESS_CLASSES } from '../integral/bonn';
import { fbm } from './noise';
import { tr } from '../i18n';

export interface SpillProps {
  patchId: string;
  patchName: string;
  classId: number;
  simulated: true;
}

export interface Scenario {
  id: string;
  name: string;
  /** Titik sumber kebocoran [lon, lat]. */
  source: Pt;
  /** Arah drift, derajat dari utara searah jarum jam. */
  driftBearingDeg: number;
  spill: FeatureCollection<MultiPolygon, SpillProps>;
}

interface PatchSpec {
  id: string;
  name: string;
  /** Titik asal koordinat patch dari sumber, sepanjang dan melintang drift, m. */
  along: number;
  across: number;
  /** Rentang grid dalam koordinat patch, m. */
  sRange: [number, number];
  tRange: [number, number];
  /** Medan ketebalan tanpa tekstur, µm. */
  shape: (s: number, t: number) => number;
  seed: number;
}

/** Ukuran sel grid medan, m. Kontur diinterpolasi di antara sel. */
const CELL = 15;

/** Plume dari kebocoran terus-menerus: tebal di kapal, melebar dan menipis ke hilir. */
function plume(o: {
  peakUm: number;
  decay: number;
  end: number;
  sigma0: number;
  spread: number;
  meander: number;
  seed: number;
}) {
  return (s: number, t: number) => {
    const tc = o.meander * fbm(s / 1800, 0.37, o.seed + 3, 3);
    const sp = Math.max(s, 0);
    // lebar minimal di pangkal supaya genangan di kapal membulat
    const sigma = o.sigma0 + o.spread * sp + 90 * Math.exp(-sp / 250);
    const cross = Math.exp(-0.5 * Math.abs((t - tc) / sigma) ** 2.4);
    // genangan bulat di sekitar kapal, bukan pangkal yang meruncing
    const start = s < 0 ? Math.exp(-((s / 220) ** 2)) : 1;
    // ujung ekor memudar bertahap (pangkat 2), tidak terpotong tajam
    const along = Math.exp(-sp / o.decay) * Math.exp(-((sp / o.end) ** 2));
    const dilution = (o.sigma0 / sigma) ** 0.6;
    return o.peakUm * start * along * dilution * cross;
  };
}

/** Slick yang sudah lepas dari sumber: gumpalan memanjang, sedikit lebih tebal di sisi hulu. */
function puff(o: { peakUm: number; sigmaS: number; sigmaT: number; meander: number; seed: number }) {
  return (s: number, t: number) => {
    const tc = o.meander * fbm(s / 1200, 0.71, o.seed + 3, 3);
    const us = s / o.sigmaS,
      ut = (t - tc) / o.sigmaT;
    const skew = 1 - 0.35 * Math.tanh(us);
    return o.peakUm * skew * Math.exp(-0.5 * (Math.abs(us) ** 3 + Math.abs(ut) ** 2.6));
  };
}

const PATCHES: PatchSpec[] = [
  {
    id: 'A',
    name: tr('Slick utama', 'Main slick'),
    along: 0,
    across: 0,
    sRange: [-500, 9500],
    tRange: [-1900, 1900],
    shape: plume({ peakUm: 900, decay: 1400, end: 4000, sigma0: 90, spread: 0.07, meander: 230, seed: 11 }),
    seed: 11,
  },
  {
    id: 'B',
    name: tr('Slick tengah', 'Middle slick'),
    along: 10600,
    across: 650,
    sRange: [-2700, 2700],
    tRange: [-1300, 1300],
    shape: puff({ peakUm: 120, sigmaS: 720, sigmaT: 270, meander: 160, seed: 23 }),
    seed: 23,
  },
  {
    id: 'C',
    name: tr('Kilau ujung', 'Tail sheen'),
    along: 14600,
    across: -300,
    sRange: [-2100, 2100],
    tRange: [-1100, 1100],
    shape: puff({ peakUm: 12, sigmaS: 560, sigmaT: 230, meander: 140, seed: 37 }),
    seed: 37,
  },
];

/** Medan ketebalan bertekstur: domain warp, guratan searah angin, dan bercak. */
function texturedField(spec: PatchSpec) {
  const k = spec.seed;
  return (s: number, t: number) => {
    // domain warp: tepi meliuk tidak beraturan
    const ws = s + 160 * fbm(s / 900, t / 900, k + 1);
    const wt = t + 110 * fbm(s / 650, t / 650, k + 2);
    const h = spec.shape(ws, wt);
    if (h <= 0) return 0;
    // guratan searah angin: noise diregangkan sepanjang drift (1,2 km), melintang 180 m.
    // Cukup lebar dan lembut supaya tepinya berlekuk, bukan berumbai runcing.
    const streak = 0.5 + 0.5 * fbm(ws / 1200, wt / 180, k + 4, 2);
    // bercak: kelas tebal jadi terputus-putus, lekuk besar dan membulat
    const patchy = 0.5 + 0.5 * fbm(ws / 420, wt / 320, k + 5, 3);
    return h * (0.55 + 0.9 * streak) * (0.45 + 1.1 * patchy);
  };
}

export function buildScenario(): Scenario {
  const source: Pt = [106.8, -5.93];
  const driftBearingDeg = 20; // ke utara-timur laut
  const proj = utmFor(source[0], source[1]);
  const [sx, sy] = proj.forward(source);
  const br = (driftBearingDeg * Math.PI) / 180;
  // vektor satuan arah drift dan arah kanan, dalam sumbu timur-utara
  const ux = Math.sin(br),
    uy = Math.cos(br);
  const vx = Math.cos(br),
    vy = -Math.sin(br);

  const levels = THICKNESS_CLASSES.map((c) => c.minUm);
  const minArea = 3 * CELL * CELL;
  const features: Feature<MultiPolygon, SpillProps>[] = [];

  for (const spec of PATCHES) {
    const [s0, s1] = spec.sRange;
    const [t0, t1] = spec.tRange;
    const nx = Math.ceil((s1 - s0) / CELL);
    const ny = Math.ceil((t1 - t0) / CELL);
    const field = texturedField(spec);
    const values = new Array<number>(nx * ny);
    for (let j = 0; j < ny; j++) {
      const t = t0 + j * CELL;
      for (let i = 0; i < nx; i++) values[i + j * nx] = field(s0 + i * CELL, t);
    }

    // grid (x = indeks kolom sepanjang drift, y = indeks baris melintang) → meter UTM
    const toUtm = ([gx, gy]: number[]): Pt => {
      const s = spec.along + s0 + gx * CELL;
      const t = spec.across + t0 + gy * CELL;
      return [sx + ux * s + vx * t, sy + uy * s + vy * t];
    };

    const multi = contours().size([nx, ny]).thresholds(levels)(values);
    multi.forEach((mp, idx) => {
      const polygons: Pt[][][] = [];
      for (const poly of mp.coordinates) {
        const rings = poly.map((ring) => ring.map(toUtm));
        // buang serpihan sangat kecil (konsisten untuk semua kelas, jadi tetap bersarang)
        if (ringArea(rings[0]) < minArea) continue;
        const kept = [rings[0], ...rings.slice(1).filter((r) => ringArea(r) >= minArea)];
        polygons.push(kept.map((r) => r.map((p) => proj.inverse(p))));
      }
      if (polygons.length === 0) return;
      features.push({
        type: 'Feature',
        properties: { patchId: spec.id, patchName: spec.name, classId: THICKNESS_CLASSES[idx].id, simulated: true },
        geometry: { type: 'MultiPolygon', coordinates: polygons },
      });
    });
  }

  return {
    id: 'teluk-jakarta',
    name: tr('Teluk Jakarta', 'Jakarta Bay'),
    source,
    driftBearingDeg,
    spill: { type: 'FeatureCollection', features },
  };
}
