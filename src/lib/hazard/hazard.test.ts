import { describe, expect, it } from 'vitest';
import { ASH_PLACES, buildAshModel, H0_M, K_PER_M, radialProfile } from './ash';
import { areaAbove, gridIntegral, linearFit, sampleGrid, windFrame } from './grid';
import {
  BLOCK,
  buildFireModel,
  burnGrid,
  conditionsAt,
  concAt,
  crosswindAnalytic,
  crosswindProfile,
  ispuOf,
  sigmaZEff,
  sourcesFromBurn,
  SZ0,
} from './smoke';

const ash = buildAshModel();
const fine = sampleGrid(ash.h, ash.bbox, 250);

describe('grid', () => {
  it('integral fungsi konstan = nilai × luas', () => {
    const g = sampleGrid(() => 2, { minX: 0, minY: 0, maxX: 1000, maxY: 500 }, 100);
    expect(gridIntegral(g)).toBeCloseTo(2 * 1000 * 500, 6);
    expect(areaAbove(g, 1)).toBe(500000);
  });

  it('sumbu angin: s searah angin, t ke kanan', () => {
    const f = windFrame([0, 0], 90); // angin ke timur
    const [s, t] = f.toST(100, -20);
    expect(s).toBeCloseTo(100, 9);
    expect(t).toBeCloseTo(20, 9); // selatan = kanan bila menghadap timur
    expect(f.fromST(s, t)[0]).toBeCloseTo(100, 9);
  });

  it('regresi linear menemukan garis yang tepat', () => {
    const r = linearFit([0, 1, 2, 3], [1, 3, 5, 7]);
    expect(r.a).toBeCloseTo(1, 9);
    expect(r.b).toBeCloseTo(2, 9);
    expect(r.r2).toBeCloseTo(1, 9);
  });
});

describe('abu vulkanik', () => {
  it('jumlah Riemann mendekati rumus Pyle 2h₀/k² (selisih < 1 %)', () => {
    expect(Math.abs(gridIntegral(fine) / ash.pyleVolume - 1)).toBeLessThan(0.01);
  });

  it('sel kecil lebih akurat daripada sel besar', () => {
    const v = gridIntegral(fine);
    const e16 = Math.abs(gridIntegral(sampleGrid(ash.h, ash.bbox, 16000)) - v);
    const e2 = Math.abs(gridIntegral(sampleGrid(ash.h, ash.bbox, 2000)) - v);
    expect(e2).toBeLessThan(e16 / 5);
  });

  it('pencocokan isopach menemukan kembali k dan volume', () => {
    const levels = [1, 2, 5, 10, 20, 50, 100];
    const fit = linearFit(
      levels.map((mm) => Math.sqrt(areaAbove(fine, mm / 1000))),
      levels.map((mm) => Math.log(mm / 1000)),
    );
    const k = -fit.b;
    expect(Math.abs(k / K_PER_M - 1)).toBeLessThan(0.08);
    const v = (2 * Math.exp(fit.a)) / (k * k);
    expect(Math.abs(v / gridIntegral(fine) - 1)).toBeLessThan(0.08);
  });

  it('integral polar memberi total yang sama dengan grid kartesius', () => {
    const p = radialProfile(ash, 90000, 500);
    expect(Math.abs(p.cum[p.cum.length - 1] / gridIntegral(fine) - 1)).toBeLessThan(0.01);
  });

  it('abu menebal ke arah angin (barat), tipis melawan angin', () => {
    const at = (name: string) => {
      const p = ASH_PLACES.find((q) => q.name === name)!;
      const [x, y] = ash.proj.forward(p.lonLat);
      return ash.h(x, y);
    };
    expect(at('Muntilan')).toBeGreaterThan(at('Boyolali') * 20);
    expect(ash.h(ash.vent[0], ash.vent[1])).toBeGreaterThan(H0_M * 0.7);
  });
});

describe('asap kebakaran gambut', () => {
  const fire = buildFireModel();
  const burn = burnGrid(fire, 100);

  it('laju emisi total = ρ·EF·∬d dA / T', () => {
    const src = sourcesFromBurn(burn, 100, 15, 60);
    const q = src.reduce((s, p) => s + p.q, 0);
    expect(q).toBeCloseTo((100 * 15 * gridIntegral(burn)) / (60 * 86400), 6);
  });

  it('integral melintang numerik = rumus Gauss', () => {
    const src = sourcesFromBurn(burn, 100, 15, 60);
    const w = { u: 3.5, bearingDeg: 330, stab: 'C' as const };
    const num = crosswindProfile(src, w, fire.center, 30000, 40000, 100).integral;
    const ana = crosswindAnalytic(src, w, fire.center, 30000);
    expect(Math.abs(num / ana - 1)).toBeLessThan(0.005);
  });

  it('kekekalan massa: u·∫c dy·σz√(π/2) = Q untuk satu sumber', () => {
    const q = 1000; // g/s
    const src = [{ x: 0, y: 0, q }];
    const w = { u: 2, bearingDeg: 0, stab: 'D' as const };
    const s = 3000;
    const prof = crosswindProfile(src, w, [0, 0], s, 5000, 5);
    const sz = sigmaZEff('D', s + BLOCK / 2, SZ0);
    const flux = (w.u * prof.integral * sz * Math.sqrt(Math.PI / 2)) / 1e6; // µg → g
    expect(flux).toBeCloseTo(q, 0);
  });

  it('tidak ada asap di hulu api', () => {
    const src = [{ x: 0, y: 0, q: 1000 }];
    expect(concAt(src, { u: 2, bearingDeg: 0, stab: 'C' }, 0, -5000)).toBe(0);
  });

  it('pengali emisi harian rata-rata 1, malam lebih stabil daripada siang', () => {
    let s = 0;
    for (let k = 0; k < 240; k++) s += conditionsAt(k / 10, 330).fire;
    expect(s / 240).toBeCloseTo(1, 2);
    expect(conditionsAt(2, 330).stab).toBe('E');
    expect(conditionsAt(12, 330).stab).toBe('B');
  });

  it('kategori ISPU PM2.5', () => {
    expect(ispuOf(10).name).toBe('Baik');
    expect(ispuOf(40).name).toBe('Sedang');
    expect(ispuOf(100).name).toBe('Tidak sehat');
    expect(ispuOf(200).name).toBe('Sangat tidak sehat');
    expect(ispuOf(400).name).toBe('Berbahaya');
  });
});
