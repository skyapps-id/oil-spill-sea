// Mengubah GeoJSON tumpahan menjadi "patch" yang siap dihitung dalam meter.

import type { FeatureCollection, MultiPolygon } from 'geojson';
import { classById, thicknessUm, type ThicknessClass, type ThicknessVariant } from '../integral/bonn';
import { umToM } from '../integral/units';
import { pointInRing, ringArea, ringBBox, type BBox, type Ring } from '../geo/geometry';
import type { Grid } from '../integral/riemann2d';
import type { Projection } from '../geo/projection';
import type { SpillProps } from './simulatedSpill';

export interface ClassRing {
  cls: ThicknessClass;
  /**
   * Semua ring (luar dan lubang, dari semua pecahan) dalam meter UTM.
   * Uji titik-dalam memakai aturan genap-ganjil atas semua ring sekaligus.
   */
  rings: Ring[];
  /** Luas himpunan {h ≥ batas kelas}, termasuk kelas lebih tebal di dalamnya, m². */
  area: number;
}

/** Titik di dalam bentuk kelas (genap-ganjil atas semua ring: pecahan dan lubang). */
export function pointInShape(x: number, y: number, rings: Ring[]): boolean {
  let inside = false;
  for (const r of rings) if (pointInRing(x, y, r)) inside = !inside;
  return inside;
}

function ringsBBox(rings: Ring[]): BBox {
  return rings.map(ringBBox).reduce(unionBBox);
}

export interface Patch {
  id: string;
  name: string;
  /** Diurutkan dari kelas paling tipis ke paling tebal. */
  rings: ClassRing[];
  bbox: BBox;
  /** Luas permukaan yang tertutup minyak, m². */
  area: number;
}

export function buildPatches(fc: FeatureCollection<MultiPolygon, SpillProps>, proj: Projection): Patch[] {
  const byId = new Map<string, Patch>();
  for (const f of fc.features) {
    const { patchId, patchName, classId } = f.properties;
    const rings: Ring[] = [];
    let area = 0;
    for (const poly of f.geometry.coordinates) {
      poly.forEach((ring, k) => {
        const r = ring.map((p) => proj.forward([p[0], p[1]]));
        rings.push(r);
        // ring pertama = batas luar, sisanya = lubang
        area += k === 0 ? ringArea(r) : -ringArea(r);
      });
    }
    let patch = byId.get(patchId);
    if (!patch) {
      patch = { id: patchId, name: patchName, rings: [], bbox: ringsBBox(rings), area: 0 };
      byId.set(patchId, patch);
    }
    patch.rings.push({ cls: classById(classId), rings, area });
  }
  for (const p of byId.values()) {
    p.rings.sort((a, b) => a.cls.minUm - b.cls.minUm);
    p.bbox = ringsBBox(p.rings.flatMap((r) => r.rings));
    p.area = p.rings[0].area;
  }
  return [...byId.values()];
}

function unionBBox(a: BBox, b: BBox): BBox {
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

/** Kelas paling tebal yang memuat titik (x, y), atau null bila di luar minyak. */
export function classAt(p: Patch, x: number, y: number): ThicknessClass | null {
  for (let k = p.rings.length - 1; k >= 0; k--) {
    if (pointInShape(x, y, p.rings[k].rings)) return p.rings[k].cls;
  }
  return null;
}

/** Fungsi ketebalan h(x, y) dalam meter untuk satu varian. */
export function thicknessField(p: Patch, variant: ThicknessVariant = 'nominal') {
  return (x: number, y: number): number => {
    const c = classAt(p, x, y);
    return c ? umToM(thicknessUm(c, variant)) : 0;
  };
}

export interface ClassBreakdown {
  cls: ThicknessClass;
  /** Luas yang kelas tertebalnya adalah kelas ini, m². */
  exclusiveArea: number;
  volumeMin: number;
  volumeNominal: number;
  /** Infinity bila kelas tidak punya batas atas. */
  volumeMax: number;
}

/**
 * Volume "eksak" dari luas poligon: karena kelas bersarang ({h ≥ batas}),
 *   V = Σₖ (Aₖ − Aₖ₊₁) · hₖ
 * Nilai ini menjadi acuan untuk menilai galat jumlah Riemann.
 */
export function breakdown(p: Patch): ClassBreakdown[] {
  return p.rings.map((r, k) => {
    const inner = p.rings[k + 1]?.area ?? 0;
    const exclusiveArea = r.area - inner;
    const vol = (v: ThicknessVariant) => exclusiveArea * umToM(thicknessUm(r.cls, v));
    return {
      cls: r.cls,
      exclusiveArea,
      volumeMin: vol('min'),
      volumeNominal: vol('nominal'),
      volumeMax: vol('max'),
    };
  });
}

// ---- Seleksi: seluruh patch, atau hanya satu kelas ketebalan ----
// classId = null → seluruh patch. Selain itu → hanya wilayah yang kelas
// tertebalnya adalah kelas itu (misal hanya area hitam pekat).

/** Bbox wilayah seleksi, m. */
export function selectionBBox(p: Patch, classId: number | null): BBox {
  if (classId === null) return p.bbox;
  const r = p.rings.find((q) => q.cls.id === classId);
  return r ? ringsBBox(r.rings) : p.bbox;
}

/** h(x, y) dalam meter, nol di luar wilayah seleksi. */
export function selectionField(p: Patch, classId: number | null, variant: ThicknessVariant = 'nominal') {
  if (classId === null) return thicknessField(p, variant);
  const r = p.rings.find((q) => q.cls.id === classId);
  const h = r ? umToM(thicknessUm(r.cls, variant)) : 0;
  return (x: number, y: number): number => (classAt(p, x, y)?.id === classId ? h : 0);
}

/**
 * Rasterisasi cepat dengan scanline: untuk tiap kolom, hitung sekali titik potong
 * garis x = xᵢ dengan tiap ring, lalu tiap sel cukup dicek terhadap interval itu.
 * Hasilnya sama dengan rasterize(selectionBBox, cell, selectionField), tapi
 * O(kolom × verteks + sel) alih-alih O(sel × verteks).
 */
export function rasterizeSelection(
  p: Patch,
  classId: number | null,
  cell: number,
  variant: ThicknessVariant = 'nominal',
): Grid {
  const bbox = selectionBBox(p, classId);
  const nx = Math.max(1, Math.ceil((bbox.maxX - bbox.minX) / cell));
  const ny = Math.max(1, Math.ceil((bbox.maxY - bbox.minY) / cell));
  const h = new Float64Array(nx * ny);
  const hk = p.rings.map((r) => umToM(thicknessUm(r.cls, variant)));
  const crossings: number[] = [];

  for (let i = 0; i < nx; i++) {
    const x = bbox.minX + (i + 0.5) * cell;
    // kelas tertebal per sel di kolom ini (indeks ring, −1 = tanpa minyak)
    const best = new Int8Array(ny).fill(-1);
    for (let k = 0; k < p.rings.length; k++) {
      crossings.length = 0;
      // semua ring kelas ini sekaligus: pasangan titik potong = interval di dalam (genap-ganjil)
      for (const ring of p.rings[k].rings) {
        for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
          const [xa, ya] = ring[a];
          const [xb, yb] = ring[b];
          if (xa > x !== xb > x) crossings.push(ya + ((x - xa) * (yb - ya)) / (xb - xa));
        }
      }
      crossings.sort((u, v) => u - v);
      for (let c = 0; c + 1 < crossings.length; c += 2) {
        const j0 = Math.max(0, Math.ceil((crossings[c] - bbox.minY) / cell - 0.5));
        const j1 = Math.min(ny - 1, Math.floor((crossings[c + 1] - bbox.minY) / cell - 0.5));
        for (let j = j0; j <= j1; j++) best[j] = k;
      }
    }
    for (let j = 0; j < ny; j++) {
      const k = best[j];
      if (k < 0) continue;
      if (classId === null) h[i * ny + j] = hk[k];
      else if (p.rings[k].cls.id === classId) h[i * ny + j] = hk[k];
    }
  }
  return { x0: bbox.minX, y0: bbox.minY, cell, nx, ny, h };
}

/** Volume acuan wilayah seleksi dari luas poligon, m³. */
export function selectionVolume(p: Patch, classId: number | null, variant: ThicknessVariant = 'nominal'): number {
  if (classId === null) return patchVolume(p, variant);
  const b = breakdown(p).find((q) => q.cls.id === classId);
  if (!b) return 0;
  return variant === 'min' ? b.volumeMin : variant === 'max' ? b.volumeMax : b.volumeNominal;
}

/** Luas wilayah seleksi, m². */
export function selectionArea(p: Patch, classId: number | null): number {
  if (classId === null) return p.area;
  return breakdown(p).find((q) => q.cls.id === classId)?.exclusiveArea ?? 0;
}

export function patchVolume(p: Patch, variant: ThicknessVariant = 'nominal'): number {
  return breakdown(p).reduce(
    (s, b) => s + (variant === 'min' ? b.volumeMin : variant === 'max' ? b.volumeMax : b.volumeNominal),
    0,
  );
}
