import { describe, expect, it } from 'vitest';
import { buildScenario } from './simulatedSpill';
import {
  breakdown,
  buildPatches,
  classAt,
  patchVolume,
  rasterizeSelection,
  selectionArea,
  selectionBBox,
  selectionField,
  selectionVolume,
  thicknessField,
} from './patches';
import { utmFor } from '../geo/projection';
import { gridVolume, rasterize } from '../integral/riemann2d';
import { pointInShape } from './patches';

const scenario = buildScenario();
const proj = utmFor(scenario.source[0], scenario.source[1]);
const patches = buildPatches(scenario.spill, proj);

describe('skenario simulasi', () => {
  it('Teluk Jakarta jatuh di UTM zona 48S', () => {
    expect(proj.zone).toBe(48);
    expect(proj.south).toBe(true);
  });

  it('punya 3 patch dan semua fitur berlabel simulasi', () => {
    expect(patches.map((p) => p.id)).toEqual(['A', 'B', 'C']);
    expect(scenario.spill.features.every((f) => f.properties.simulated)).toBe(true);
  });

  it('kelas tebal berada di dalam kelas tipis (kontur {h ≥ batas} bersarang)', () => {
    for (const p of patches) {
      for (let k = 1; k < p.rings.length; k++) {
        let total = 0,
          outside = 0;
        for (const ring of p.rings[k].rings)
          for (const [x, y] of ring) {
            total++;
            if (!pointInShape(x, y, p.rings[k - 1].rings)) outside++;
          }
        // toleransi kecil untuk sel pelana (saddle) pada algoritma kontur
        expect(outside / total).toBeLessThan(0.005);
        expect(p.rings[k].area).toBeLessThan(p.rings[k - 1].area);
      }
    }
  });

  it('bentuknya alami: ada pecahan atau lubang, bukan satu poligon mulus', () => {
    const A = patches[0];
    const pieces = A.rings.reduce((n, r) => n + r.rings.length, 0);
    expect(pieces).toBeGreaterThan(A.rings.length);
  });
});

describe('volume patch', () => {
  const A = patches[0];

  it('jumlah Riemann 2D konvergen ke volume dari luas poligon', () => {
    const exact = patchVolume(A);
    const coarse = gridVolume(rasterize(A.bbox, 200, thicknessField(A)));
    const fine = gridVolume(rasterize(A.bbox, 25, thicknessField(A)));
    expect(Math.abs(fine - exact)).toBeLessThan(Math.abs(coarse - exact) + 1e-9);
    expect(fine / exact).toBeCloseTo(1, 2);
  });

  it('min ≤ nominal, dan max tak terbatas bila ada kelas kontinu', () => {
    expect(patchVolume(A, 'min')).toBeLessThanOrEqual(patchVolume(A, 'nominal'));
    expect(patchVolume(A, 'max')).toBe(Infinity);
    const C = patches[2];
    expect(Number.isFinite(patchVolume(C, 'max'))).toBe(true);
  });

  it('luas eksklusif per kelas berjumlah luas patch', () => {
    const sum = breakdown(A).reduce((s, b) => s + b.exclusiveArea, 0);
    expect(sum).toBeCloseTo(A.area, 6);
  });

  it('rasterisasi scanline sama dengan uji titik-per-sel', () => {
    for (const id of [null, 4, 2]) {
      const slow = rasterize(selectionBBox(A, id), 150, selectionField(A, id));
      const fast = rasterizeSelection(A, id, 150);
      expect([fast.nx, fast.ny]).toEqual([slow.nx, slow.ny]);
      let diff = 0;
      for (let k = 0; k < slow.h.length; k++) if (slow.h[k] !== fast.h[k]) diff++;
      expect(diff).toBe(0);
    }
  });

  it('seleksi satu kelas: Riemann konvergen ke luas eksklusif × tebal kelas', () => {
    for (const id of [4, 3, 1]) {
      const exact = selectionVolume(A, id);
      expect(gridVolume(rasterizeSelection(A, id, 10)) / exact).toBeCloseTo(1, 1);
    }
  });

  it('jumlah volume semua kelas = volume seluruh patch', () => {
    const sum = A.rings.reduce((s, r) => s + selectionVolume(A, r.cls.id), 0);
    expect(sum).toBeCloseTo(selectionVolume(A, null), 9);
    expect(selectionArea(A, 4)).toBeCloseTo(A.rings[3].area, 9);
  });

  it('bbox kelas hitam lebih kecil dari bbox patch', () => {
    const b = selectionBBox(A, 4);
    expect(b.maxX - b.minX).toBeLessThan(A.bbox.maxX - A.bbox.minX);
  });

  it('minyak paling tebal ada dekat kapal, luar bbox tidak ada minyak', () => {
    const [sx, sy] = proj.forward(scenario.source);
    const black = A.rings.find((r) => r.cls.id === 4)!;
    for (const ring of black.rings) for (const [x, y] of ring) expect(Math.hypot(x - sx, y - sy)).toBeLessThan(2500);
    expect(classAt(A, A.bbox.minX - 10, A.bbox.minY - 10)).toBeNull();
  });
});
