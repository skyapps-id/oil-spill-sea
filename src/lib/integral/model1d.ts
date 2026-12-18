// Model kontinu sepanjang arah drift:
//   lebar  w(u) = w₀ + k·u
//   tebal  h(u) = h₀·e^(−u/λ)
//   V = ∫₀ᴸ w(u)·h(u) du
// Semua besaran dalam meter (h₀ juga dalam meter).

export interface Model1D {
  /** Panjang tumpahan sepanjang arah drift, m. */
  L: number;
  /** Lebar di sumber, m. */
  w0: number;
  /** Laju pelebaran, m per m. */
  k: number;
  /** Tebal di sumber, m. */
  h0: number;
  /** Panjang peluruhan tebal, m. */
  lambda: number;
}

export const width = (p: Model1D, u: number): number => p.w0 + p.k * u;
export const thickness = (p: Model1D, u: number): number => p.h0 * Math.exp(-u / p.lambda);
/** Luas penampang melintang S(u) = w(u)·h(u), m². */
export const crossSection = (p: Model1D, u: number): number => width(p, u) * thickness(p, u);

/**
 * Solusi eksak lewat integral parsial:
 *   ∫₀ᴸ e^(−u/λ) du   = λ(1 − e^(−L/λ))
 *   ∫₀ᴸ u·e^(−u/λ) du = λ² − e^(−L/λ)(λL + λ²)
 */
export function exactVolume(p: Model1D): number {
  const { L, w0, k, h0, lambda: l } = p;
  const e = Math.exp(-L / l);
  return h0 * (w0 * l * (1 - e) + k * (l * l - e * (l * L + l * l)));
}
