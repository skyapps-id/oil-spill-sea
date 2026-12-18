// Grid nilai di atas peta (meter UTM) untuk skenario abu vulkanik dan asap.
// Sel (i, j) berpusat di (x0 + (i + ½)·cell, y0 + (j + ½)·cell); j = 0 di selatan.
// Semua integral luas di sini adalah jumlah Riemann titik tengah: Σ f(pusat sel)·ΔA.

import { contours } from 'd3-contour';
import type { Pt } from '../geo/geometry';

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Grid {
  x0: number;
  y0: number;
  cell: number;
  nx: number;
  ny: number;
  v: Float64Array;
}

/** Sampel f di pusat setiap sel. Kotak diperluas ke kelipatan sel penuh. */
export function sampleGrid(f: (x: number, y: number) => number, b: BBox, cell: number): Grid {
  const nx = Math.max(1, Math.ceil((b.maxX - b.minX) / cell));
  const ny = Math.max(1, Math.ceil((b.maxY - b.minY) / cell));
  const v = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    const y = b.minY + (j + 0.5) * cell;
    for (let i = 0; i < nx; i++) v[i + j * nx] = f(b.minX + (i + 0.5) * cell, y);
  }
  return { x0: b.minX, y0: b.minY, cell, nx, ny, v };
}

export const cellCenter = (g: Grid, i: number, j: number): Pt => [g.x0 + (i + 0.5) * g.cell, g.y0 + (j + 0.5) * g.cell];

export function gridBBox(g: Grid): BBox {
  return { minX: g.x0, minY: g.y0, maxX: g.x0 + g.nx * g.cell, maxY: g.y0 + g.ny * g.cell };
}

/** ∬ f dA ≈ Σ f·ΔA. */
export function gridIntegral(g: Grid): number {
  let s = 0;
  for (let k = 0; k < g.v.length; k++) s += g.v[k];
  return s * g.cell * g.cell;
}

/** Sumbangan tiap kolom (barat → timur) ke integral: Σⱼ v(i,j)·ΔA. Jumlah semuanya = gridIntegral. */
export function columnIntegrals(g: Grid): number[] {
  const out = new Array<number>(g.nx).fill(0);
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) out[i] += g.v[i + j * g.nx];
  const dA = g.cell * g.cell;
  return out.map((s) => s * dA);
}

/** Luas wilayah {f ≥ t} = ∬ 1[f ≥ t] dA. */
export function areaAbove(g: Grid, t: number): number {
  let n = 0;
  for (let k = 0; k < g.v.length; k++) if (g.v[k] >= t) n++;
  return n * g.cell * g.cell;
}

/** ∬ f dA hanya di wilayah {f ≥ t}. */
export function integralAbove(g: Grid, t: number): number {
  let s = 0;
  for (let k = 0; k < g.v.length; k++) if (g.v[k] >= t) s += g.v[k];
  return s * g.cell * g.cell;
}

export function cellsAbove(g: Grid, t: number): number {
  let n = 0;
  for (let k = 0; k < g.v.length; k++) if (g.v[k] >= t) n++;
  return n;
}

/** Nilai sel yang memuat titik (x, y), atau 0 di luar grid. */
export function valueAt(g: Grid, x: number, y: number): number {
  const i = Math.floor((x - g.x0) / g.cell),
    j = Math.floor((y - g.y0) / g.cell);
  if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) return 0;
  return g.v[i + j * g.nx];
}

/**
 * Sumbu searah angin: s = jarak searah angin, t = jarak ke kanan.
 * bearingDeg = arah ke mana angin bertiup, derajat dari utara searah jarum jam.
 */
export function windFrame(origin: Pt, bearingDeg: number) {
  const br = (bearingDeg * Math.PI) / 180;
  const ux = Math.sin(br),
    uy = Math.cos(br);
  const vx = Math.cos(br),
    vy = -Math.sin(br);
  return {
    toST: (x: number, y: number): Pt => {
      const dx = x - origin[0],
        dy = y - origin[1];
      return [dx * ux + dy * uy, dx * vx + dy * vy];
    },
    fromST: (s: number, t: number): Pt => [origin[0] + ux * s + vx * t, origin[1] + uy * s + vy * t],
  };
}

/** Kotak sumbu-UTM yang memuat persegi panjang [s0,s1]×[t0,t1] di sumbu angin. */
export function windBBox(origin: Pt, bearingDeg: number, s0: number, s1: number, t0: number, t1: number): BBox {
  const f = windFrame(origin, bearingDeg);
  const pts = [f.fromST(s0, t0), f.fromST(s0, t1), f.fromST(s1, t0), f.fromST(s1, t1)];
  return {
    minX: Math.min(...pts.map((p) => p[0])),
    minY: Math.min(...pts.map((p) => p[1])),
    maxX: Math.max(...pts.map((p) => p[0])),
    maxY: Math.max(...pts.map((p) => p[1])),
  };
}

/** Garis kontur f = level dalam meter UTM (cincin tertutup), untuk digambar di peta. */
export function contourRings(g: Grid, level: number): Pt[][] {
  const [mp] = contours().size([g.nx, g.ny]).thresholds([level])(Array.from(g.v));
  const out: Pt[][] = [];
  for (const poly of mp.coordinates) {
    for (const ring of poly) {
      if (ring.length < 4) continue;
      out.push(ring.map(([gx, gy]) => [g.x0 + gx * g.cell, g.y0 + gy * g.cell] as Pt));
    }
  }
  return out;
}

/** Lingkaran berjari-jari r sebagai polyline, meter UTM. */
export function circle(center: Pt, r: number, n = 128): Pt[] {
  const pts: Pt[] = [];
  for (let k = 0; k <= n; k++) {
    const a = (k / n) * 2 * Math.PI;
    pts.push([center[0] + r * Math.cos(a), center[1] + r * Math.sin(a)]);
  }
  return pts;
}

/** Regresi linear y = a + b·x (kuadrat terkecil). */
export function linearFit(xs: number[], ys: number[]): { a: number; b: number; r2: number } {
  const n = xs.length;
  const mx = xs.reduce((s, v) => s + v, 0) / n;
  const my = ys.reduce((s, v) => s + v, 0) / n;
  let sxy = 0,
    sxx = 0,
    syy = 0;
  for (let k = 0; k < n; k++) {
    sxy += (xs[k] - mx) * (ys[k] - my);
    sxx += (xs[k] - mx) ** 2;
    syy += (ys[k] - my) ** 2;
  }
  const b = sxy / sxx;
  return { a: my - b * mx, b, r2: syy > 0 ? (sxy * sxy) / (sxx * syy) : 1 };
}
