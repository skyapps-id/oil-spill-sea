import { describe, expect, it } from 'vitest';
import {
  bearing,
  boomFlux,
  boomLeakFraction,
  centroids,
  classesArea,
  classesVolume,
  gridMoments,
  leakExact,
  leakTrapezoid,
  massTon,
  patchMoments,
  addMoments,
  ZERO_MOMENTS,
  transect,
} from './applications';
import type { Grid } from './riemann2d';
import { buildScenario } from '../data/simulatedSpill';
import { buildPatches, patchVolume } from '../data/patches';
import { utmFor } from '../geo/projection';

const scenario = buildScenario();
const proj = utmFor(scenario.source[0], scenario.source[1]);
const patches = buildPatches(scenario.spill, proj);

describe('massa', () => {
  it('1 m³ minyak 0,85 kg/L = 0,85 ton', () => {
    expect(massTon(1, 0.85)).toBeCloseTo(0.85, 12);
  });
});

describe('volume sebagian kelas', () => {
  it('semua kelas = volume total, luas semua kelas = luas permukaan', () => {
    const all = new Set([1, 2, 3, 4]);
    const vTot = patches.reduce((s, p) => s + patchVolume(p), 0);
    expect(classesVolume(patches, all)).toBeCloseTo(vTot, 6);
    expect(classesArea(patches, all)).toBeCloseTo(
      patches.reduce((s, p) => s + p.area, 0),
      3,
    );
  });
  it('kelas tebal saja lebih kecil dari total', () => {
    const thick = classesVolume(patches, new Set([3, 4]));
    expect(thick).toBeGreaterThan(0);
    expect(thick).toBeLessThan(classesVolume(patches, new Set([1, 2, 3, 4])));
  });
});

describe('titik pusat', () => {
  const grid = (h: number[][]): Grid => {
    const nx = h.length,
      ny = h[0].length;
    const a = new Float64Array(nx * ny);
    h.forEach((col, i) => col.forEach((v, j) => (a[i * ny + j] = v)));
    return { x0: 0, y0: 0, cell: 10, nx, ny, h: a };
  };
  it('tebal rata → pusat berbobot = pusat bentuk = tengah', () => {
    const c = centroids(gridMoments(grid([[1, 1], [1, 1]])));
    expect(c.weighted[0]).toBeCloseTo(10);
    expect(c.weighted[1]).toBeCloseTo(10);
    expect(c.geometric[0]).toBeCloseTo(10);
  });
  it('kolom kanan 3× lebih tebal → pusat berbobot bergeser ke kanan', () => {
    const c = centroids(gridMoments(grid([[1, 1], [3, 3]])));
    // x = (5·1 + 15·3) / 4 = 12,5
    expect(c.weighted[0]).toBeCloseTo(12.5);
    expect(c.geometric[0]).toBeCloseTo(10);
  });
  it('slick utama: pusat berbobot lebih dekat ke kapal daripada pusat bentuk', () => {
    const m = patchMoments(patches[0]);
    const c = centroids(m);
    const src = proj.forward(scenario.source);
    const d = (p: number[]) => Math.hypot(p[0] - src[0], p[1] - src[1]);
    expect(d(c.weighted)).toBeLessThan(d(c.geometric));
    // momen bisa dijumlahkan antar patch
    expect(addMoments(ZERO_MOMENTS, m).m0).toBeCloseTo(m.m0);
    // m0 dari grid ≈ volume acuan
    expect(Math.abs(m.m0 / patchVolume(patches[0]) - 1)).toBeLessThan(0.01);
  });
});

describe('total bocoran', () => {
  it('trapesium konvergen ke rumus eksak', () => {
    const exact = leakExact(24, 80, 8);
    expect(exact).toBeCloseTo(80 * 8 * (1 - Math.exp(-3)), 9);
    const e6 = Math.abs(leakTrapezoid(24, 80, 8, 6) - exact);
    const e1 = Math.abs(leakTrapezoid(24, 80, 8, 1) - exact);
    expect(e1).toBeLessThan(e6 / 20); // galat trapesium ∝ Δt²
    expect(leakTrapezoid(24, 80, 8, 1)).toBeGreaterThan(exact); // kurva cekung ke atas → trapesium kelebihan
  });
  it('T panjang sekali → mendekati Q₀τ (integral tak wajar)', () => {
    expect(leakExact(1e4, 80, 8)).toBeCloseTo(640, 9);
  });
});

describe('fluks boom', () => {
  it('tebal rata: F = h·u·panjang', () => {
    const tr = { s: Float64Array.from([-15, -5, 5, 15]), h: new Float64Array(4).fill(1e-4), ds: 10 };
    const f = boomFlux(tr, 0, 10, 0.2);
    expect(f.section).toBeCloseTo(4e-3);
    expect(f.toBoom).toBeCloseTo(1e-4 * 0.2 * 20);
    expect(f.aroundEnds).toBeCloseTo(1e-4 * 0.2 * 20);
    expect(f.held).toBeCloseTo(f.toBoom); // 0,2 m/s < 0,35 → tertahan semua
  });
  it('kebocoran boom naik dari 0 (≤0,35 m/s) ke 1 (≥0,7 m/s)', () => {
    expect(boomLeakFraction(0.3)).toBe(0);
    expect(boomLeakFraction(0.525)).toBeCloseTo(0.5);
    expect(boomLeakFraction(1)).toBe(1);
  });
  it('garis melintang slick utama memotong minyak', () => {
    const src = proj.forward(scenario.source);
    const br = (scenario.driftBearingDeg * Math.PI) / 180;
    const c: [number, number] = [src[0] + Math.sin(br) * 3000, src[1] + Math.cos(br) * 3000];
    const tr = transect(patches, c, [Math.cos(br), -Math.sin(br)], 3000, 10);
    const f = boomFlux(tr, 0, 3000, 0.3);
    expect(f.section).toBeGreaterThan(0);
  });
});

describe('arah', () => {
  it('ke utara = 0°, ke timur = 90°', () => {
    expect(bearing([0, 0], [0, 1]).deg).toBeCloseTo(0);
    expect(bearing([0, 0], [1, 0]).name).toBe('timur');
    expect(bearing([0, 0], [1, 1]).name).toBe('timur laut');
  });
});
