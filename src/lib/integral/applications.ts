// Penerapan integral pada tumpahan minyak: massa, dispersan, titik pusat,
// total bocoran (integral terhadap waktu) dan fluks lewat boom (integral garis).

import { breakdown, classAt, rasterizeSelection, type Patch } from '../data/patches';
import type { Pt } from '../geo/geometry';
import type { Grid } from './riemann2d';
import { thicknessUm, type ThicknessVariant } from './bonn';
import { umToM } from './units';

// ---------- Massa ----------

/**
 * Massa (ton) dari volume (m³) dan massa jenis (kg/L).
 * 1 kg/L = 1.000 kg/m³ = 1 ton/m³, jadi angkanya tinggal dikali.
 */
export const massTon = (volumeM3: number, densityKgPerL: number): number => volumeM3 * densityKgPerL;

// ---------- Volume dan luas sebagian kelas (untuk dispersan) ----------

/** ∬ h dA hanya di wilayah yang kelas tertebalnya termasuk `classIds`, m³. */
export function classesVolume(
  patches: Patch[],
  classIds: ReadonlySet<number>,
  variant: ThicknessVariant = 'nominal',
): number {
  let v = 0;
  for (const p of patches)
    for (const b of breakdown(p)) {
      if (!classIds.has(b.cls.id)) continue;
      v += variant === 'min' ? b.volumeMin : variant === 'max' ? b.volumeMax : b.volumeNominal;
    }
  return v;
}

/** Luas wilayah yang kelas tertebalnya termasuk `classIds`, m². */
export function classesArea(patches: Patch[], classIds: ReadonlySet<number>): number {
  let a = 0;
  for (const p of patches) for (const b of breakdown(p)) if (classIds.has(b.cls.id)) a += b.exclusiveArea;
  return a;
}

// ---------- Titik pusat ----------

/**
 * Momen grid: m0 = Σ h ΔA (volume), mx = Σ x h ΔA, my = Σ y h ΔA,
 * dan versi tanpa bobot (a, ax, ay) untuk pusat bentuk.
 */
export interface Moments {
  m0: number;
  mx: number;
  my: number;
  a: number;
  ax: number;
  ay: number;
}

export const ZERO_MOMENTS: Moments = { m0: 0, mx: 0, my: 0, a: 0, ax: 0, ay: 0 };

export function gridMoments(g: Grid): Moments {
  const dA = g.cell * g.cell;
  const m = { ...ZERO_MOMENTS };
  for (let i = 0; i < g.nx; i++) {
    const x = g.x0 + (i + 0.5) * g.cell;
    for (let j = 0; j < g.ny; j++) {
      const h = g.h[i * g.ny + j];
      if (h <= 0) continue;
      const y = g.y0 + (j + 0.5) * g.cell;
      m.m0 += h * dA;
      m.mx += x * h * dA;
      m.my += y * h * dA;
      m.a += dA;
      m.ax += x * dA;
      m.ay += y * dA;
    }
  }
  return m;
}

export function addMoments(a: Moments, b: Moments): Moments {
  return { m0: a.m0 + b.m0, mx: a.mx + b.mx, my: a.my + b.my, a: a.a + b.a, ax: a.ax + b.ax, ay: a.ay + b.ay };
}

export function patchMoments(p: Patch, cell = 25): Moments {
  return gridMoments(rasterizeSelection(p, null, cell, 'nominal'));
}

/** Pusat berbobot tebal (x̄ = ∬x h dA / ∬h dA) dan pusat bentuk (∬x dA / A). */
export function centroids(m: Moments): { weighted: Pt; geometric: Pt } {
  return { weighted: [m.mx / m.m0, m.my / m.m0], geometric: [m.ax / m.a, m.ay / m.a] };
}

// ---------- Total bocoran: integral terhadap waktu ----------

/** Laju bocor Q(t) = Q₀·e^(−t/τ), m³/jam. Melambat karena tekanan di tangki turun. */
export const leakRate = (t: number, q0: number, tau: number): number => q0 * Math.exp(-t / tau);

/** ∫₀ᵀ Q₀ e^(−t/τ) dt = Q₀ τ (1 − e^(−T/τ)), m³. */
export const leakExact = (T: number, q0: number, tau: number): number => q0 * tau * (1 - Math.exp(-T / tau));

/** Aturan trapesium dari "laporan" tiap dt jam (langkah terakhir dipendekkan bila perlu). */
export function leakTrapezoid(T: number, q0: number, tau: number, dt: number): number {
  let s = 0;
  for (let t = 0; t < T - 1e-9; t += dt) {
    const t1 = Math.min(T, t + dt);
    s += ((leakRate(t, q0, tau) + leakRate(t1, q0, tau)) / 2) * (t1 - t);
  }
  return s;
}

// ---------- Fluks lewat boom: integral garis ----------

export interface Transect {
  /** Posisi sepanjang garis dari titik tengah, m (titik tengah tiap potongan). */
  s: Float64Array;
  /** Tebal minyak di tiap titik, m. */
  h: Float64Array;
  ds: number;
}

/** Tebal (m) di titik (x, y) dari patch mana pun. */
export function thicknessAtAny(patches: Patch[], x: number, y: number): number {
  for (const p of patches) {
    const b = p.bbox;
    if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) continue;
    const c = classAt(p, x, y);
    if (c) return umToM(thicknessUm(c, 'nominal'));
  }
  return 0;
}

/** Sampel tebal di sepanjang garis center + s·dir, s ∈ [−halfLen, halfLen]. dir harus vektor satuan. */
export function transect(patches: Patch[], center: Pt, dir: Pt, halfLen: number, ds: number): Transect {
  const n = Math.max(1, Math.round((2 * halfLen) / ds));
  const step = (2 * halfLen) / n;
  const s = new Float64Array(n);
  const h = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    s[k] = -halfLen + (k + 0.5) * step;
    h[k] = thicknessAtAny(patches, center[0] + dir[0] * s[k], center[1] + dir[1] * s[k]);
  }
  return { s, h, ds: step };
}

/**
 * Model sederhana kegagalan boom: di bawah ±0,35 m/s (0,7 knot) arus tegak lurus,
 * minyak tertahan; di atasnya minyak mulai terseret ke bawah boom, dan pada
 * ±0,7 m/s praktis semuanya lolos.
 */
export function boomLeakFraction(u: number): number {
  return Math.min(1, Math.max(0, (u - 0.35) / (0.7 - 0.35)));
}

export interface BoomFlux {
  /** ∫ h ds seluruh garis, m² (luas penampang). */
  section: number;
  /** Fluks (m³/s) yang menuju boom, yang melewati ujung boom, yang tertahan, dan yang lolos di bawahnya. */
  toBoom: number;
  aroundEnds: number;
  held: number;
  underBoom: number;
}

/** F = ∫ h(s)·u ds, dipisah menjadi bagian yang menuju boom (|s − offset| ≤ boomHalf) dan sisanya. */
export function boomFlux(tr: Transect, boomCenter: number, boomHalf: number, u: number): BoomFlux {
  let inside = 0,
    outside = 0;
  for (let k = 0; k < tr.s.length; k++) {
    const a = tr.h[k] * tr.ds;
    if (Math.abs(tr.s[k] - boomCenter) <= boomHalf) inside += a;
    else outside += a;
  }
  const f = boomLeakFraction(u);
  return {
    section: inside + outside,
    toBoom: inside * u,
    aroundEnds: outside * u,
    held: inside * u * (1 - f),
    underBoom: inside * u * f,
  };
}

// ---------- Arah ----------

const WIND = ['utara', 'timur laut', 'timur', 'tenggara', 'selatan', 'barat daya', 'barat', 'barat laut'];

/** Azimut (derajat dari utara, searah jarum jam) dan nama arah mata angin dari a ke b. */
export function bearing(a: Pt, b: Pt): { deg: number; name: string } {
  const deg = ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360;
  return { deg, name: WIND[Math.round(deg / 45) % 8] };
}
