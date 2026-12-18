// Gambar tambahan di peta dari panel Penerapan, dalam koordinat meter UTM.

import type { Pt } from '../geo/geometry';

export type Annotation =
  | { kind: 'point'; at: Pt; color: string; label: string; hollow?: boolean }
  | { kind: 'line'; pts: Pt[]; color: string; weight: number; dash?: string; label?: string }
  /** Teks kecil tanpa titik, misalnya label garis kontur "10 mm". */
  | { kind: 'label'; at: Pt; text: string; color?: string };
