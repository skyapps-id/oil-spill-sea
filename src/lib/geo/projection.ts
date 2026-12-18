// Proyeksi lintang-bujur (WGS84) ⇄ UTM dalam meter.
// Luas dan volume harus dihitung di sini, bukan dalam derajat.
//
// Implementasi Transverse Mercator dengan deret Krüger orde n³
// (rumus di artikel Wikipedia "Universal Transverse Mercator coordinate system").
// Akurasinya di bawah 1 mm di dalam zona, dan diuji terhadap proj4.
// Dipakai sebagai pengganti proj4 supaya bundle tetap kecil.

import type { Pt } from './geometry';

const a = 6378137; // sumbu panjang WGS84, m
const f = 1 / 298.257223563;
const k0 = 0.9996;
const E0 = 500000;

const n = f / (2 - f);
const n2 = n * n,
  n3 = n2 * n;
const A = (a / (1 + n)) * (1 + n2 / 4 + (n2 * n2) / 64);
const alpha = [n / 2 - (2 * n2) / 3 + (5 * n3) / 16, (13 * n2) / 48 - (3 * n3) / 5, (61 * n3) / 240];
const beta = [n / 2 - (2 * n2) / 3 + (37 * n3) / 96, n2 / 48 + n3 / 15, (17 * n3) / 480];
const delta = [2 * n - (2 * n2) / 3 - 2 * n3, (7 * n2) / 3 - (8 * n3) / 5, (56 * n3) / 15];
const c = (2 * Math.sqrt(n)) / (1 + n);
const RAD = Math.PI / 180;

/** Zona UTM dari bujur, 1–60. */
export function utmZone(lon: number): number {
  return Math.floor((lon + 180) / 6) + 1;
}

export interface Projection {
  zone: number;
  south: boolean;
  /** [lon, lat] → [x, y] meter */
  forward: (lonLat: Pt) => Pt;
  /** [x, y] meter → [lon, lat] */
  inverse: (xy: Pt) => Pt;
}

export function utmFor(lon: number, lat: number): Projection {
  const zone = utmZone(lon);
  const south = lat < 0;
  const lon0 = (zone * 6 - 183) * RAD;
  const N0 = south ? 10000000 : 0;

  const forward = ([lonDeg, latDeg]: Pt): Pt => {
    const phi = latDeg * RAD;
    const dl = lonDeg * RAD - lon0;
    const s = Math.sin(phi);
    const t = Math.sinh(Math.atanh(s) - c * Math.atanh(c * s));
    const xi = Math.atan2(t, Math.cos(dl));
    const eta = Math.atanh(Math.sin(dl) / Math.sqrt(1 + t * t));
    let E = eta,
      N = xi;
    for (let j = 1; j <= 3; j++) {
      E += alpha[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
      N += alpha[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    }
    return [E0 + k0 * A * E, N0 + k0 * A * N];
  };

  const inverse = ([x, y]: Pt): Pt => {
    const xi = (y - N0) / (k0 * A);
    const eta = (x - E0) / (k0 * A);
    let xp = xi,
      ep = eta;
    for (let j = 1; j <= 3; j++) {
      xp -= beta[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
      ep -= beta[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
    }
    const chi = Math.asin(Math.sin(xp) / Math.cosh(ep));
    let phi = chi;
    for (let j = 1; j <= 3; j++) phi += delta[j - 1] * Math.sin(2 * j * chi);
    const lam = lon0 + Math.atan2(Math.sinh(ep), Math.cos(xp));
    return [lam / RAD, phi / RAD];
  };

  return { zone, south, forward, inverse };
}
