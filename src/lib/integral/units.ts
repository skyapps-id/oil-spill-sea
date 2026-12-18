// Konversi satuan yang dipakai di seluruh aplikasi.

export const UM_TO_M = 1e-6;
export const M3_TO_LITER = 1000;
/** 1 barel minyak = 158,987 L, jadi 1 m³ ≈ 6,29 barel. */
export const LITER_PER_BARREL = 158.987;
export const LITER_PER_DRUM = 200;

export const umToM = (um: number): number => um * UM_TO_M;
export const m3ToLiter = (m3: number): number => m3 * M3_TO_LITER;
export const m3ToBarrel = (m3: number): number => m3ToLiter(m3) / LITER_PER_BARREL;
export const m3ToDrum = (m3: number): number => m3ToLiter(m3) / LITER_PER_DRUM;

const nf = (digits: number) =>
  new Intl.NumberFormat('id-ID', { maximumFractionDigits: digits, minimumFractionDigits: 0 });

/** Format angka gaya Indonesia (titik ribuan, koma desimal). */
export function fmt(value: number, digits = 0): string {
  if (!Number.isFinite(value)) return '—';
  return nf(digits).format(value);
}

/** Format angka dengan jumlah angka penting tetap, berguna untuk galat. */
export function fmtSig(value: number, sig = 3): string {
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return '0';
  return new Intl.NumberFormat('id-ID', { maximumSignificantDigits: sig }).format(value);
}

export function fmtArea(m2: number): string {
  return m2 >= 1e6 ? `${fmt(m2 / 1e6, 2)} km²` : `${fmt(m2, 0)} m²`;
}
