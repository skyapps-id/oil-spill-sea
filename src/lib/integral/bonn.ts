// Kelas ketebalan minyak berdasarkan Bonn Agreement Oil Appearance Code.
// Kode 1 (sheen) dan 2 (rainbow) digabung menjadi satu kelas "kilau",
// sama seperti di prototipe.

import { tr } from '../i18n';

export interface ThicknessClass {
  id: number;
  name: string;
  /** Batas bawah ketebalan, µm. */
  minUm: number;
  /** Batas atas ketebalan, µm. null = tidak ada batas atas. */
  maxUm: number | null;
  /** Ketebalan wakil yang dipakai untuk satu angka volume, µm. */
  nominalUm: number;
  color: string;
}

export const THICKNESS_CLASSES: readonly ThicknessClass[] = [
  // Warna meniru penampakan di citra: kilau keperakan, metalik abu-abu kebiruan,
  // warna asli cokelat sampai hitam.
  { id: 1, name: tr('Kilau (sheen/pelangi)', 'Sheen (silver/rainbow)'), minUm: 0.04, maxUm: 5, nominalUm: 2.5, color: '#b9c6cf' },
  { id: 2, name: tr('Metalik', 'Metallic'), minUm: 5, maxUm: 50, nominalUm: 27.5, color: '#6f7d8c' },
  { id: 3, name: tr('Warna asli tidak kontinu', 'Discontinuous true colour'), minUm: 50, maxUm: 200, nominalUm: 125, color: '#5a3b22' },
  // Kelas kontinu tidak punya batas atas; batas bawahnya dipakai sebagai nilai wakil (konservatif).
  { id: 4, name: tr('Warna asli kontinu', 'Continuous true colour'), minUm: 200, maxUm: null, nominalUm: 200, color: '#17110c' },
];

export type ThicknessVariant = 'min' | 'nominal' | 'max';

export function classById(id: number): ThicknessClass {
  const c = THICKNESS_CLASSES.find((k) => k.id === id);
  if (!c) throw new Error(`Kelas ketebalan tidak dikenal: ${id}`);
  return c;
}

/** Ketebalan kelas dalam µm untuk varian tertentu. Kelas tanpa batas atas → Infinity untuk 'max'. */
export function thicknessUm(c: ThicknessClass, variant: ThicknessVariant): number {
  if (variant === 'min') return c.minUm;
  if (variant === 'max') return c.maxUm ?? Infinity;
  return c.nominalUm;
}
