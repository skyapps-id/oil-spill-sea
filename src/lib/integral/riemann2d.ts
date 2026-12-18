// Integral ganda V = ∬_R h(x,y) dA dihampiri dengan jumlah Riemann 2D.
// Mengikuti Fubini: hitung dulu S(xᵢ) = Σⱼ h(xᵢ,yⱼ)·Δy per kolom,
// lalu V ≈ Σᵢ S(xᵢ)·Δx.

import type { BBox } from '../geo/geometry';

export interface Grid {
  /** Pojok kiri bawah grid, m. */
  x0: number;
  y0: number;
  /** Ukuran sel, m. */
  cell: number;
  nx: number;
  ny: number;
  /** Ketebalan di titik tengah sel, m. Indeks [i * ny + j], i = kolom (x), j = baris (y). */
  h: Float64Array;
}

/** Sampel h di titik tengah tiap sel yang menutupi bbox. */
export function rasterize(bbox: BBox, cell: number, thicknessAt: (x: number, y: number) => number): Grid {
  if (!(cell > 0)) throw new Error('Ukuran sel harus > 0');
  const nx = Math.max(1, Math.ceil((bbox.maxX - bbox.minX) / cell));
  const ny = Math.max(1, Math.ceil((bbox.maxY - bbox.minY) / cell));
  const h = new Float64Array(nx * ny);
  for (let i = 0; i < nx; i++) {
    const x = bbox.minX + (i + 0.5) * cell;
    for (let j = 0; j < ny; j++) {
      h[i * ny + j] = thicknessAt(x, bbox.minY + (j + 0.5) * cell);
    }
  }
  return { x0: bbox.minX, y0: bbox.minY, cell, nx, ny, h };
}

/** S(xᵢ) = Σⱼ h(xᵢ,yⱼ)·Δy untuk tiap kolom, m². */
export function columnSums(g: Grid): Float64Array {
  const S = new Float64Array(g.nx);
  for (let i = 0; i < g.nx; i++) {
    let s = 0;
    for (let j = 0; j < g.ny; j++) s += g.h[i * g.ny + j];
    S[i] = s * g.cell;
  }
  return S;
}

/** V ≈ Σᵢ S(xᵢ)·Δx, m³. */
export function gridVolume(g: Grid): number {
  const S = columnSums(g);
  let v = 0;
  for (let i = 0; i < S.length; i++) v += S[i];
  return v * g.cell;
}

/** Jumlah sel yang berisi minyak (h > 0). */
export function wetCells(g: Grid): number {
  let n = 0;
  for (let k = 0; k < g.h.length; k++) if (g.h[k] > 0) n++;
  return n;
}
