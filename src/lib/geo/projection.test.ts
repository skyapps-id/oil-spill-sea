import { describe, expect, it } from 'vitest';
import proj4 from 'proj4';
import { utmFor, utmZone } from './projection';
import type { Pt } from './geometry';

// Titik uji di beberapa lokasi Indonesia, termasuk dekat tepi zona.
const POINTS: Pt[] = [
  [106.82, -5.985], // Teluk Jakarta
  [115.43, -8.15], // Selat Bali
  [116.78, -1.25], // Teluk Balikpapan
  [101.99, 0.5], // dekat tepi barat zona 48, utara khatulistiwa
  [140.7, -2.53], // Jayapura
];

describe('UTM tanpa proj4', () => {
  it('zona benar', () => {
    expect(utmZone(106.82)).toBe(48);
    expect(utmZone(115.43)).toBe(50);
  });

  for (const p of POINTS) {
    it(`sama dengan proj4 hingga < 1 mm di ${p.join(', ')}`, () => {
      const u = utmFor(p[0], p[1]);
      const def = `+proj=utm +zone=${u.zone}${u.south ? ' +south' : ''} +datum=WGS84 +units=m +no_defs`;
      const ref = proj4('EPSG:4326', def).forward(p) as Pt;
      const got = u.forward(p);
      expect(Math.abs(got[0] - ref[0])).toBeLessThan(1e-3);
      expect(Math.abs(got[1] - ref[1])).toBeLessThan(1e-3);

      const back = u.inverse(got);
      // 1e-8 derajat ≈ 1 mm
      expect(Math.abs(back[0] - p[0])).toBeLessThan(1e-8);
      expect(Math.abs(back[1] - p[1])).toBeLessThan(1e-8);
    });
  }
});
