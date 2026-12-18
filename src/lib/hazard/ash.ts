// Skenario SIMULASI hujan abu dari letusan eksplosif hipotetis Gunung Merapi.
// Bukan data kejadian nyata.
//
// Model endapan: isopach (garis tebal sama) berbentuk elips yang memanjang searah
// angin, dengan kawah di dalam elips dekat ujung hulunya. Tebal mengikuti hukum
// penipisan eksponensial Pyle (1989):
//     h = h₀ · exp(−k·√A)
// dengan A = luas elips isopach yang melewati titik itu. Karena itu volume totalnya
// punya bentuk tertutup V = ∫₀^∞ h₀ e^(−k√A) dA = 2h₀/k². Tekstur noise ringan
// (rata-rata ≈ 1) membuat peta tampak alami, sehingga integral grid sedikit berbeda
// dari rumus Pyle, sama seperti di lapangan.

import type { Pt } from '../geo/geometry';
import { utmFor, type Projection } from '../geo/projection';
import { fbm } from '../data/noise';
import { windBBox, windFrame, type BBox } from './grid';
import { tr } from '../i18n';

export interface Place {
  name: string;
  /** [lon, lat] */
  lonLat: Pt;
}

export const MERAPI = {
  name: tr('Gunung Merapi', 'Mount Merapi'),
  /** Puncak, [lon, lat]. */
  vent: [110.4457, -7.5407] as Pt,
  /** Arah angin bertiup (ke mana), derajat dari utara. Angin timuran musim kemarau. */
  windBearingDeg: 265,
};

/** Kota dan tempat penting di sekitar Merapi (koordinat perkiraan). */
export const ASH_PLACES: Place[] = [
  { name: 'Muntilan', lonLat: [110.2925, -7.5811] },
  { name: 'Borobudur', lonLat: [110.2038, -7.6079] },
  { name: tr('Kota Magelang', 'Magelang City'), lonLat: [110.2177, -7.4797] },
  { name: 'Temanggung', lonLat: [110.1767, -7.3154] },
  { name: 'Boyolali', lonLat: [110.5966, -7.53] },
  { name: 'Pakem (Sleman)', lonLat: [110.4203, -7.6667] },
  { name: tr('Kota Yogyakarta', 'Yogyakarta City'), lonLat: [110.3695, -7.7956] },
];

/** Parameter Pyle: tebal di kawah (ekstrapolasi) dan laju penipisan. */
export const H0_M = 0.2;
/** k dipilih supaya V = 2h₀/k² = 20 juta m³ (0,02 km³), letusan menengah. */
export const K_PER_M = Math.sqrt((2 * H0_M) / 2e7);

/** Bentuk elips isopach (satuan relatif): setengah sumbu panjang a, pendek b, pusat bergeser c ke hilir. */
const EA = 1,
  EB = 0.42,
  EC = 0.6;
const SQRT_PI_AB = Math.sqrt(Math.PI * EA * EB);

/** Jangkauan domain di sumbu angin, m. */
const S_MIN = -25000,
  S_MAX = 90000,
  T_HALF = 30000;

export interface AshModel {
  proj: Projection;
  vent: Pt;
  bbox: BBox;
  /** Tebal endapan, m. */
  h: (x: number, y: number) => number;
  /** √(luas elips isopach) yang melewati titik itu, m. */
  sqrtArea: (x: number, y: number) => number;
  /** Volume menurut rumus Pyle 2h₀/k², m³. */
  pyleVolume: number;
}

/**
 * Parameter skala R dari elips yang melewati (s, t):
 * ((s − cR)/(aR))² + (t/(bR))² = 1  →  persamaan kuadrat dalam R, ambil akar positif.
 */
function ellipseScale(s: number, t: number): number {
  const b2 = EB * EB;
  const A2 = b2 * (EA * EA - EC * EC);
  const B = s * EC * b2;
  const C = s * s * b2 + t * t * EA * EA;
  return (-B + Math.sqrt(B * B + A2 * C)) / A2;
}

export function buildAshModel(): AshModel {
  const proj = utmFor(MERAPI.vent[0], MERAPI.vent[1]);
  const vent = proj.forward(MERAPI.vent);
  const frame = windFrame(vent, MERAPI.windBearingDeg);
  const sqrtArea = (x: number, y: number) => {
    const [s, t] = frame.toST(x, y);
    return SQRT_PI_AB * ellipseScale(s, t);
  };
  const h = (x: number, y: number) => {
    const [s, t] = frame.toST(x, y);
    const u = SQRT_PI_AB * ellipseScale(s, t);
    // tekstur: lobus lebar searah angin, rata-rata ≈ 1
    const tex = 1 + 0.16 * fbm(s / 14000, t / 7000, 41, 3) + 0.06 * fbm(s / 3000, t / 2500, 43, 2);
    return H0_M * Math.exp(-K_PER_M * u) * tex;
  };
  return {
    proj,
    vent,
    bbox: windBBox(vent, MERAPI.windBearingDeg, S_MIN, S_MAX, -T_HALF, T_HALF),
    h,
    sqrtArea,
    pyleVolume: (2 * H0_M) / (K_PER_M * K_PER_M),
  };
}

/** Tebal rata-rata di lingkaran berjari-jari r sekitar kawah, dan volume kumulatif ∫₀^r 2πr' h̄(r') dr'. */
export function radialProfile(m: AshModel, rMax: number, dr: number, nTheta = 180) {
  const r: number[] = [],
    hMean: number[] = [],
    cum: number[] = [];
  let acc = 0;
  for (let k = 0; k * dr < rMax; k++) {
    const rm = (k + 0.5) * dr; // titik tengah cincin
    let s = 0;
    for (let q = 0; q < nTheta; q++) {
      const a = ((q + 0.5) / nTheta) * 2 * Math.PI;
      s += m.h(m.vent[0] + rm * Math.cos(a), m.vent[1] + rm * Math.sin(a));
    }
    const hm = s / nTheta;
    acc += 2 * Math.PI * rm * hm * dr;
    r.push((k + 1) * dr);
    hMean.push(hm);
    cum.push(acc);
  }
  return { r, hMean, cum, dr };
}

/** Beban abu di atap, kg/m² (= tebal m × massa jenis kg/m³). */
export const ashLoad = (hM: number, rho: number) => hM * rho;
