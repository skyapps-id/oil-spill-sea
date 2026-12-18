<script lang="ts">
  // Grafik S(x): satu batang per kolom grid, dari barat ke timur. Luas di bawah grafik = integralnya.
  // Saat animasi sapuan berjalan, kolom yang sudah dijumlahkan biru, kolom terakhir kuning, sisanya redup.
  import { fmtSig } from '../lib/integral/units';
  import { tr } from '../lib/i18n';

  let {
    values,
    shown = null,
    unit,
    label,
  }: {
    /** S(xᵢ) per kolom. */
    values: number[];
    /** Banyak kolom yang sudah dijumlahkan; null = tidak sedang animasi. */
    shown?: number | null;
    unit: string;
    /** aria-label, misalnya "Gambar 7". */
    label: string;
  } = $props();

  const W = 400,
    H = 160,
    P = { l: 44, r: 8, t: 24, b: 22 };
  const max = $derived(Math.max(...values, 1e-12));
  const bw = $derived((W - P.l - P.r) / values.length);
  const y = (v: number) => H - P.b - (v / max) * (H - P.t - P.b);
  const fill = (i: number) => {
    if (shown === null) return '#4a90b8';
    if (i === shown - 1) return '#f2c94c';
    return i < shown ? '#4a90b8' : '#4a90b833';
  };
</script>

<svg viewBox="0 0 {W} {H}" class="chart" role="img" aria-label={label}>
  <line x1={P.l} x2={W - P.r} y1={y(max)} y2={y(max)} class="gridline" />
  <text x={P.l - 4} y={y(max) + 3} text-anchor="end">{fmtSig(max, 2)}</text>
  <text x={P.l - 4} y={y(0) + 3} text-anchor="end">0</text>
  {#each values as v, i (i)}
    {#if v > 0}
      <rect x={P.l + i * bw} y={y(v)} width={Math.max(0.6, bw - (bw > 4 ? 1 : 0))} height={y(0) - y(v)} fill={fill(i)} />
    {/if}
  {/each}
  <line x1={P.l} x2={W - P.r} y1={y(0)} y2={y(0)} class="axis" />
  <line x1={P.l} x2={P.l} y1={P.t} y2={y(0)} class="axis" />
  <text x={P.l} y={H - 6}>{tr('barat', 'west')}</text>
  <text x={W - P.r} y={H - 6} text-anchor="end">{tr('timur', 'east')} · x →</text>
  <text x={4} y={10}>S(x), {unit}</text>
</svg>
