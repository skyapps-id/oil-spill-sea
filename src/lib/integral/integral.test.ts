import { describe, expect, it } from 'vitest';
import { integrate, type Method } from './numeric';
import { crossSection, exactVolume, type Model1D } from './model1d';
import { columnSums, gridVolume, rasterize } from './riemann2d';
import { m3ToBarrel, m3ToLiter, umToM } from './units';

const P: Model1D = { L: 8000, w0: 300, k: 0.25, h0: umToM(150), lambda: 2500 };

describe('model 1D', () => {
  it('solusi eksak sama dengan integral numerik sangat halus', () => {
    const num = integrate((u) => crossSection(P, u), 0, P.L, 20000, 'simpson');
    expect(exactVolume(P)).toBeCloseTo(num, 6);
  });

  it('k = 0 menjadi w₀·h₀·λ(1 − e^(−L/λ))', () => {
    const p = { ...P, k: 0 };
    expect(exactVolume(p)).toBeCloseTo(p.w0 * p.h0 * p.lambda * (1 - Math.exp(-p.L / p.lambda)), 9);
  });
});

describe('metode numerik', () => {
  const exact = exactVolume(P);
  const err = (m: Method, n: number) => Math.abs(integrate((u) => crossSection(P, u), 0, P.L, n, m) - exact);

  it('galat mengecil saat n naik, dengan orde yang sesuai', () => {
    // Riemann kiri orde 1: n ×2 → galat ≈ /2
    expect(err('left', 40) / err('left', 80)).toBeCloseTo(2, 0);
    // titik tengah dan trapesium orde 2: n ×2 → galat ≈ /4
    expect(err('mid', 40) / err('mid', 80)).toBeCloseTo(4, 0);
    expect(err('trap', 40) / err('trap', 80)).toBeCloseTo(4, 0);
    // Simpson orde 4: n ×2 → galat ≈ /16
    expect(err('simpson', 20) / err('simpson', 40)).toBeGreaterThan(14);
  });

  it('Simpson eksak untuk polinom pangkat 3', () => {
    expect(integrate((x) => x ** 3 - 2 * x, 0, 2, 2, 'simpson')).toBeCloseTo(0, 12);
  });

  it('Simpson membulatkan n ganjil ke genap', () => {
    expect(integrate((x) => x * x, 0, 3, 3, 'simpson')).toBeCloseTo(9, 12);
  });
});

describe('jumlah Riemann 2D', () => {
  it('lingkaran tebal seragam mendekati π r² h', () => {
    const r = 1000;
    const h = umToM(100);
    const bbox = { minX: -r, minY: -r, maxX: r, maxY: r };
    const g = rasterize(bbox, 10, (x, y) => (x * x + y * y <= r * r ? h : 0));
    expect(gridVolume(g) / (Math.PI * r * r * h)).toBeCloseTo(1, 3);
  });

  it('Σ S(xᵢ)·Δx sama dengan jumlah semua sel × luas sel', () => {
    const g = rasterize({ minX: 0, minY: 0, maxX: 100, maxY: 50 }, 10, (x, y) => x + y);
    const S = columnSums(g);
    expect(S.length).toBe(10);
    let all = 0;
    for (const v of g.h) all += v;
    expect(gridVolume(g)).toBeCloseTo(all * 100, 9);
  });
});

describe('satuan', () => {
  it('1 m³ = 1.000 L ≈ 6,29 barel', () => {
    expect(m3ToLiter(1)).toBe(1000);
    expect(m3ToBarrel(1)).toBeCloseTo(6.29, 2);
  });
});
