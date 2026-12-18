<script lang="ts">
  // Angka besar yang bergulir halus ke nilai baru (misal saat slider ukuran sel digeser).
  // instant = true saat animasi integral berjalan: angka langsung mengikuti tiap bingkai.
  import { Tween } from 'svelte/motion';
  import { cubicOut } from 'svelte/easing';
  import { untrack } from 'svelte';

  let {
    value,
    format,
    instant = false,
  }: { value: number; format: (v: number) => string; instant?: boolean } = $props();

  const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const t = new Tween(untrack(() => value), { duration: 450, easing: cubicOut });
  $effect(() => {
    const v = value;
    // nilai tak hingga/NaN tidak bisa ditween: langsung tampilkan
    t.set(v, { duration: instant || reduce || !Number.isFinite(v) || !Number.isFinite(t.current) ? 0 : 450 });
  });
</script>

{format(t.current)}
