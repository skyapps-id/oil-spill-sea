<script lang="ts">
  // "Penjelasan langkah demi langkah" dengan dua gaya, sama seperti di tab Volume di peta (minyak):
  // Ringkas (bawaan) untuk alur singkat, Detail (rumus) untuk hitungan lengkap dengan angka.
  // Isi tiap gaya diberikan sebagai snippet berisi <li>; nomor langkah dibuat otomatis.
  import type { Snippet } from 'svelte';
  import { tr } from '../lib/i18n';

  let { ringkas, detail }: { ringkas: Snippet; detail: Snippet } = $props();
  let mode = $state<'ringkas' | 'detail'>('ringkas');
</script>

<div class="guide">
  <h3>{tr('Penjelasan langkah demi langkah', 'Step-by-step explanation')}</h3>
  <div class="pills" role="tablist" aria-label={tr('Gaya penjelasan', 'Explanation style')}>
    <button role="tab" aria-selected={mode === 'ringkas'} class:on={mode === 'ringkas'} onclick={() => (mode = 'ringkas')}>
      {tr('Ringkas', 'Summary')}
    </button>
    <button role="tab" aria-selected={mode === 'detail'} class:on={mode === 'detail'} onclick={() => (mode = 'detail')}>
      {tr('Detail (rumus)', 'Detail (formulas)')}
    </button>
  </div>
  {#if mode === 'ringkas'}
    <ol class="guide-steps">{@render ringkas()}</ol>
  {:else}
    <ol class="guide-steps detail">{@render detail()}</ol>
  {/if}
</div>
