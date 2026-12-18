// Noise 2D deterministik (value noise + fBm) untuk membuat medan ketebalan
// yang tampak alami. Tidak perlu akurat secara fisika, cukup halus dan berulang
// sama untuk seed yang sama.

function hash(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296; // [0, 1)
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Value noise halus, keluaran kira-kira [−1, 1]. */
export function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x),
    iy = Math.floor(y);
  const fx = fade(x - ix),
    fy = fade(y - iy);
  const a = hash(ix, iy, seed),
    b = hash(ix + 1, iy, seed),
    c = hash(ix, iy + 1, seed),
    d = hash(ix + 1, iy + 1, seed);
  const v = a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  return v * 2 - 1;
}

/** Fractional Brownian motion: jumlah beberapa oktaf noise, keluaran kira-kira [−1, 1]. */
export function fbm(x: number, y: number, seed: number, octaves = 4, gain = 0.5): number {
  let sum = 0,
    amp = 1,
    norm = 0,
    f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x * f, y * f, seed + o * 1013);
    norm += amp;
    amp *= gain;
    f *= 2.03;
  }
  return sum / norm;
}
