// Skala warna untuk raster medan (abu, kedalaman gambut, asap).

export type RGBA = [number, number, number, number];

/** Interpolasi linear di antara titik henti; at harus naik. Di bawah titik pertama → transparan. */
export function ramp(stops: { at: number; c: RGBA }[]): (v: number) => RGBA {
  return (v) => {
    if (!(v >= stops[0].at)) return [0, 0, 0, 0];
    for (let k = 1; k < stops.length; k++) {
      if (v <= stops[k].at) {
        const a = stops[k - 1],
          b = stops[k];
        const f = (v - a.at) / (b.at - a.at);
        return [0, 1, 2, 3].map((i) => a.c[i] + (b.c[i] - a.c[i]) * f) as RGBA;
      }
    }
    return stops[stops.length - 1].c;
  };
}

const log10 = (v: number) => (v > 0 ? Math.log10(v) : -Infinity);

/** Tebal abu (m): abu-abu muda tipis → krem → cokelat tebal, skala log. */
export const ashColor = (() => {
  const r = ramp([
    { at: log10(0.1), c: [150, 155, 160, 0.1] },
    { at: log10(1), c: [190, 192, 195, 0.32] },
    { at: log10(10), c: [214, 200, 172, 0.52] },
    { at: log10(50), c: [196, 160, 112, 0.68] },
    { at: log10(200), c: [150, 104, 62, 0.82] },
  ]);
  return (hM: number) => r(log10(hM * 1000));
})();

/** Kedalaman gambut terbakar (m): jingga dangkal → merah → merah tua. */
export const burnColor = ramp([
  { at: 0.005, c: [255, 160, 70, 0.5] },
  { at: 0.15, c: [240, 110, 50, 0.7] },
  { at: 0.35, c: [205, 55, 38, 0.82] },
  { at: 0.6, c: [120, 22, 22, 0.92] },
]);

/** Konsentrasi asap (µg/m³): kabut putih tipis → abu kecokelatan pekat, skala log. */
export const smokeColor = (() => {
  const r = ramp([
    { at: log10(5), c: [200, 200, 200, 0] },
    { at: log10(15), c: [205, 205, 205, 0.1] },
    { at: log10(55), c: [212, 210, 204, 0.26] },
    { at: log10(150), c: [210, 200, 180, 0.42] },
    { at: log10(250), c: [200, 184, 156, 0.54] },
    { at: log10(1000), c: [180, 160, 128, 0.72] },
  ]);
  return (c: number) => r(log10(c));
})();

export const rgbaCss = ([r, g, b, a]: RGBA) => `rgba(${r | 0},${g | 0},${b | 0},${a.toFixed(2)})`;
