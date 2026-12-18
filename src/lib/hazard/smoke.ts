// Skenario SIMULASI asap kebakaran lahan gambut di Kalimantan Tengah, di antara
// Palangka Raya dan Pulang Pisau. Bukan data kejadian nyata.
//
// 1. Bekas terbakar: medan kedalaman gambut yang terbakar d(x, y) dalam meter.
//    Massa gambut terbakar = ∬ ρ·d dA, emisi = massa × faktor emisi (EF).
// 2. Sebaran asap: model Gaussian plume di permukaan tanah. Tiap blok 1 km di bekas
//    terbakar menjadi satu sumber kecil, lalu kontribusinya dijumlahkan (superposisi).
//    σy, σz memakai rumus Briggs (pedesaan) per kelas kestabilan Pasquill–Gifford;
//    σz dibatasi oleh tinggi lapisan campur zi.

import type { Pt } from '../geo/geometry';
import { utmFor, type Projection } from '../geo/projection';
import { fbm } from '../data/noise';
import { cellCenter, sampleGrid, windBBox, windFrame, type BBox, type Grid } from './grid';
import type { Place } from './ash';
import { tr } from '../i18n';

export const FIRE = {
  name: tr('Kebakaran lahan gambut', 'Peatland fire'),
  /** Titik tengah bekas terbakar, [lon, lat]. */
  center: [114.08, -2.48] as Pt,
  /** Arah angin bertiup (ke mana): dari tenggara ke barat laut. */
  windBearingDeg: 330,
};

/** Kota di sekitar lokasi (koordinat perkiraan). */
export const SMOKE_PLACES: Place[] = [
  { name: 'Palangka Raya', lonLat: [113.9213, -2.2096] },
  { name: 'Tangkiling', lonLat: [113.835, -2.035] },
  { name: 'Kasongan', lonLat: [113.4028, -1.8956] },
  { name: 'Pulang Pisau', lonLat: [114.2557, -2.7467] },
  { name: 'Kuala Kapuas', lonLat: [114.3858, -3.0013] },
];

// ---------------------------------------------------------------- bekas terbakar

interface Blob {
  s: number;
  t: number;
  rs: number;
  rt: number;
  depth: number;
}
/** Dua area terbakar (koordinat sumbu angin dari titik tengah, m). */
const BLOBS: Blob[] = [
  { s: 0, t: 0, rs: 5200, rt: 3400, depth: 0.55 },
  { s: -3800, t: 5200, rs: 3000, rt: 2100, depth: 0.4 },
];

export interface FireModel {
  proj: Projection;
  center: Pt;
  /** Kedalaman gambut terbakar, m (0 di luar bekas terbakar). */
  depth: (x: number, y: number) => number;
  burnBBox: BBox;
  /** Kotak tampilan asap, m UTM. */
  smokeBBox: BBox;
}

export function buildFireModel(): FireModel {
  const proj = utmFor(FIRE.center[0], FIRE.center[1]);
  const center = proj.forward(FIRE.center);
  const frame = windFrame(center, FIRE.windBearingDeg);
  const depth = (x: number, y: number) => {
    const [s0, t0] = frame.toST(x, y);
    // tepi berlekuk: koordinat dibengkokkan noise
    const s = s0 + 900 * fbm(s0 / 3000, t0 / 3000, 71, 3);
    const t = t0 + 900 * fbm(s0 / 3000, t0 / 3000, 73, 3);
    let best = 0;
    for (const b of BLOBS) {
      const q = ((s - b.s) / b.rs) ** 2 + ((t - b.t) / b.rt) ** 2;
      if (q >= 1) continue;
      // lebih dalam di tengah (gambut kering), tipis di tepi
      const d = b.depth * (1 - q) ** 0.55;
      if (d > best) best = d;
    }
    if (best <= 0) return 0;
    const tex = 0.75 + 0.5 * (0.5 + 0.5 * fbm(s0 / 1200, t0 / 1200, 77, 3));
    return best * tex;
  };
  return {
    proj,
    center,
    depth,
    burnBBox: windBBox(center, FIRE.windBearingDeg, -11000, 9000, -8000, 10000),
    smokeBBox: windBBox(center, FIRE.windBearingDeg, -25000, 110000, -55000, 55000),
  };
}

export const burnGrid = (m: FireModel, cell: number): Grid => sampleGrid(m.depth, m.burnBBox, cell);

// ---------------------------------------------------------------- kestabilan & sigma

export type Stab = 'B' | 'C' | 'D' | 'E' | 'F';
export const STABILITY: Record<Stab, { name: string; zi: number }> = {
  B: { name: tr('B · siang terik', 'B · sunny midday'), zi: 1500 },
  C: { name: tr('C · siang berawan', 'C · cloudy day'), zi: 1200 },
  D: { name: tr('D · mendung / berangin', 'D · overcast / windy'), zi: 800 },
  E: { name: tr('E · malam berawan', 'E · cloudy night'), zi: 400 },
  F: { name: tr('F · malam cerah, tenang', 'F · clear, calm night'), zi: 250 },
};

/** σy Briggs (pedesaan), m. x = jarak searah angin, m. */
export function sigmaY(st: Stab, x: number): number {
  const c = { B: 0.16, C: 0.11, D: 0.08, E: 0.06, F: 0.04 }[st];
  return (c * x) / Math.sqrt(1 + 0.0001 * x);
}

/** σz Briggs (pedesaan), m, sebelum dibatasi lapisan campur. */
export function sigmaZ(st: Stab, x: number): number {
  switch (st) {
    case 'B':
      return 0.12 * x;
    case 'C':
      return 0.08 * x / Math.sqrt(1 + 0.0002 * x);
    case 'D':
      return 0.06 * x / Math.sqrt(1 + 0.0015 * x);
    case 'E':
      return 0.03 * x / (1 + 0.0003 * x);
    case 'F':
      return 0.016 * x / (1 + 0.0003 * x);
  }
}

/**
 * σz efektif. Asap tidak bisa naik melewati lapisan campur zi: setelah tercampur rata,
 * Q/(π u σy σz) harus sama dengan Q/(√(2π) u σy zi), yaitu saat σz = zi·√(2/π) ≈ 0,8 zi.
 */
export function sigmaZEff(st: Stab, x: number, sz0 = 0): number {
  const sz = Math.hypot(sigmaZ(st, x), sz0);
  return Math.min(sz, STABILITY[st].zi * Math.sqrt(2 / Math.PI));
}

// ---------------------------------------------------------------- sumber & plume

export interface Source {
  x: number;
  y: number;
  /** Laju emisi PM2.5, g/s. */
  q: number;
}

export interface Wind {
  /** Kecepatan angin, m/s. */
  u: number;
  /** Arah angin bertiup (ke mana), derajat. */
  bearingDeg: number;
  stab: Stab;
}

/** Lebar blok sumber, m. Asap awal selebar blok (σy0 = L/√12) dan naik ±150 m karena panas api (σz0). */
export const BLOCK = 1000;
const SY0 = BLOCK / Math.sqrt(12);
export const SZ0 = 150;

/**
 * Laju emisi tiap blok 1 km: q = ρ·EF/T · ∬_blok d dA.
 * rho kg/m³, ef g/kg, days = lama gambut terbakar habis.
 */
export function sourcesFromBurn(burn: Grid, rho: number, ef: number, days: number): Source[] {
  const per = Math.max(1, Math.round(BLOCK / burn.cell));
  const map = new Map<string, Source & { w: number }>();
  const dA = burn.cell * burn.cell;
  const T = days * 86400;
  for (let j = 0; j < burn.ny; j++) {
    for (let i = 0; i < burn.nx; i++) {
      const d = burn.v[i + j * burn.nx];
      if (d <= 0) continue;
      const key = `${Math.floor(i / per)},${Math.floor(j / per)}`;
      const [x, y] = cellCenter(burn, i, j);
      const q = (rho * d * dA * ef) / T; // kg·g/kg/s = g/s
      const s = map.get(key);
      if (s) {
        s.x += x * q;
        s.y += y * q;
        s.q += q;
      } else map.set(key, { x: x * q, y: y * q, q, w: 0 });
    }
  }
  // titik sumber = pusat massa emisi di blok itu
  return [...map.values()].map((s) => ({ x: s.x / s.q, y: s.y / s.q, q: s.q }));
}

/** Konsentrasi PM2.5 di permukaan tanah, µg/m³. */
export function concAt(src: Source[], w: Wind, x: number, y: number): number {
  const br = (w.bearingDeg * Math.PI) / 180;
  const ux = Math.sin(br),
    uy = Math.cos(br);
  let c = 0;
  for (const p of src) {
    const dx = x - p.x,
      dy = y - p.y;
    const s = dx * ux + dy * uy;
    if (s <= -BLOCK / 2) continue;
    const t = dx * uy - dy * ux;
    const se = s + BLOCK / 2; // jarak dari tepi hulu blok
    const sy = Math.hypot(sigmaY(w.stab, se), SY0);
    if (Math.abs(t) > 5 * sy) continue;
    const sz = sigmaZEff(w.stab, se, SZ0);
    c += (p.q / (Math.PI * w.u * sy * sz)) * Math.exp((-0.5 * t * t) / (sy * sy));
  }
  return c * 1e6; // g/m³ → µg/m³
}

export function plumeGrid(src: Source[], w: Wind, b: BBox, cell: number): Grid {
  return sampleGrid((x, y) => concAt(src, w, x, y), b, cell);
}

/**
 * Integral melintang ∫ c dy (µg/m²) di jarak tertentu, versi rumus:
 * tiap sumber menyumbang q·√(2/π)/(u·σz), karena ∫ e^(−y²/2σ²) dy = σ√(2π).
 */
export function crosswindAnalytic(src: Source[], w: Wind, origin: Pt, dist: number): number {
  const br = (w.bearingDeg * Math.PI) / 180;
  const ux = Math.sin(br),
    uy = Math.cos(br);
  const ls = origin[0] * ux + origin[1] * uy + dist;
  let c = 0;
  for (const p of src) {
    const s = ls - (p.x * ux + p.y * uy);
    if (s <= -BLOCK / 2) continue;
    const sz = sigmaZEff(w.stab, s + BLOCK / 2, SZ0);
    c += (p.q * Math.sqrt(2 / Math.PI)) / (w.u * sz);
  }
  return c * 1e6;
}

/** Profil c sepanjang garis melintang angin di jarak dist dari origin, langkah ds. */
export function crosswindProfile(src: Source[], w: Wind, origin: Pt, dist: number, half: number, ds: number) {
  const f = windFrame(origin, w.bearingDeg);
  const t: number[] = [],
    c: number[] = [];
  for (let v = -half; v <= half + 1e-6; v += ds) {
    const [x, y] = f.fromST(dist, v);
    t.push(v);
    c.push(concAt(src, w, x, y));
  }
  let integral = 0;
  for (let k = 1; k < t.length; k++) integral += ((c[k] + c[k - 1]) / 2) * ds;
  return { t, c, integral, ends: [f.fromST(dist, -half), f.fromST(dist, half)] as [Pt, Pt] };
}

// ---------------------------------------------------------------- kualitas udara

/** Kategori ISPU PM2.5 (Permen LHK P.14/2020), batas bawah µg/m³. */
export const ISPU = [
  { name: tr('Baik', 'Good'), min: 0, color: '#57ab5a' },
  { name: tr('Sedang', 'Moderate'), min: 15.5, color: '#4a90d9' },
  { name: tr('Tidak sehat', 'Unhealthy'), min: 55.4, color: '#f2c94c' },
  { name: tr('Sangat tidak sehat', 'Very unhealthy'), min: 150.4, color: '#e5534b' },
  { name: tr('Berbahaya', 'Hazardous'), min: 250.4, color: '#b569d8' },
];
export function ispuOf(c: number) {
  let cat = ISPU[0];
  for (const k of ISPU) if (c > k.min) cat = k;
  return cat;
}
/** Baku mutu PM2.5 rata-rata 24 jam (PP 22/2021), µg/m³. */
export const BAKU_MUTU_24H = 55;
/** Pedoman WHO 2021, rata-rata 24 jam. */
export const WHO_24H = 15;
/** Perkiraan Berkeley Earth: 22 µg/m³ selama 24 jam ≈ 1 batang rokok. */
export const UG_PER_CIGARETTE_DAY = 22;

// ---------------------------------------------------------------- deret waktu

export interface Hourly {
  stab: Stab;
  u: number;
  /** Pengali emisi (rata-rata harian = 1). */
  fire: number;
  /** Arah angin (ke mana), derajat. */
  bearingDeg: number;
  /** Laju napas orang dewasa, m³/jam. */
  breath: number;
}

const rawFire = (h: number) => 0.6 + 0.9 * Math.max(0, Math.sin((Math.PI * (h - 9)) / 12));
const FIRE_MEAN = (() => {
  let s = 0;
  for (let k = 0; k < 2400; k++) s += rawFire(k / 100);
  return s / 2400;
})();

/** Cuaca dan aktivitas pada jam ke-t (t = 0 adalah 00.00 hari pertama). */
export function conditionsAt(t: number, baseBearing: number): Hourly {
  const h = ((t % 24) + 24) % 24;
  let stab: Stab;
  if (h >= 10 && h < 15) stab = 'B';
  else if (h >= 8 && h < 17) stab = 'C';
  else if (h >= 7 && h < 19) stab = 'D';
  else stab = 'E';
  const day = h >= 7 && h < 19;
  return {
    stab,
    u: day ? 3.5 : 1.8,
    fire: rawFire(h) / FIRE_MEAN,
    // angin berayun ±25° dalam sehari: lurus ke arah dasar pukul 06.00 dan 18.00
    bearingDeg: baseBearing + 25 * Math.sin((2 * Math.PI * (t - 6)) / 24),
    breath: h >= 22 || h < 6 ? 0.5 : 0.8,
  };
}

/** Konsentrasi di satu titik dari jam 0 sampai T, tiap dt jam. */
export function timeSeries(src: Source[], at: Pt, T: number, dt: number, baseBearing: number) {
  const t: number[] = [],
    c: number[] = [],
    breath: number[] = [];
  for (let k = 0; k * dt <= T + 1e-9; k++) {
    const tk = k * dt;
    const w = conditionsAt(tk, baseBearing);
    const scaled = w.fire === 1 ? src : src.map((p) => ({ ...p, q: p.q * w.fire }));
    t.push(tk);
    c.push(concAt(scaled, { u: w.u, bearingDeg: w.bearingDeg, stab: w.stab }, at[0], at[1]));
    breath.push(w.breath);
  }
  return { t, c, breath, dt };
}

/** ∫ f dt dengan aturan trapesium untuk sampel berjarak sama. */
export function trapz(f: number[], dt: number): number {
  let s = 0;
  for (let k = 1; k < f.length; k++) s += ((f[k] + f[k - 1]) / 2) * dt;
  return s;
}
