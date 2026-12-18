/**
 * Jalankan animasi selama durationMs: onFrame(frac) dipanggil tiap frame dengan frac 0..1,
 * lalu onEnd sekali di akhir. Kembalikan fungsi untuk menghentikannya lebih awal (tanpa onEnd).
 */
export function tween(durationMs: number, onFrame: (frac: number) => void, onEnd?: () => void): () => void {
  let raf = 0;
  const start = performance.now();
  const step = (t: number) => {
    const frac = Math.min(1, (t - start) / durationMs);
    onFrame(frac);
    if (frac < 1) raf = requestAnimationFrame(step);
    else onEnd?.();
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}
