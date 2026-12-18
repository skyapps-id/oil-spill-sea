// Metode integrasi numerik satu dimensi.

export type Method = 'left' | 'mid' | 'trap' | 'simpson';

export const METHOD_LABELS: Record<Method, string> = {
  left: 'Riemann kiri',
  mid: 'Titik tengah',
  trap: 'Trapesium',
  simpson: 'Simpson',
};

/**
 * Hampiran ∫ₐᵇ f(u) du dengan n pias.
 * Simpson butuh n genap; n ganjil dinaikkan satu.
 */
export function integrate(f: (u: number) => number, a: number, b: number, n: number, method: Method): number {
  if (!(n >= 1)) throw new Error('n harus ≥ 1');
  n = Math.floor(n);
  if (method === 'simpson' && n % 2 === 1) n += 1;
  const h = (b - a) / n;
  let sum = 0;
  switch (method) {
    case 'left':
      for (let i = 0; i < n; i++) sum += f(a + i * h);
      return sum * h;
    case 'mid':
      for (let i = 0; i < n; i++) sum += f(a + (i + 0.5) * h);
      return sum * h;
    case 'trap':
      sum = (f(a) + f(b)) / 2;
      for (let i = 1; i < n; i++) sum += f(a + i * h);
      return sum * h;
    case 'simpson':
      sum = f(a) + f(b);
      for (let i = 1; i < n; i++) sum += (i % 2 === 1 ? 4 : 2) * f(a + i * h);
      return (sum * h) / 3;
  }
}

/** Jumlah pias yang benar-benar dipakai (Simpson membulatkan ke genap). */
export function effectiveN(n: number, method: Method): number {
  n = Math.floor(n);
  return method === 'simpson' && n % 2 === 1 ? n + 1 : n;
}
