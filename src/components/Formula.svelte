<script lang="ts">
  // Merender TeX dengan KaTeX. KaTeX dan CSS-nya baru diunduh saat komponen ini tampil.
  let { tex, display = true }: { tex: string; display?: boolean } = $props();
  let el: HTMLElement;

  $effect(() => {
    const src = tex;
    let cancelled = false;
    Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([mod]) => {
      if (!cancelled) mod.default.render(src, el, { displayMode: display, throwOnError: false });
    });
    return () => {
      cancelled = true;
    };
  });
</script>

<span class="formula" class:block={display} bind:this={el}>{tex}</span>

<style>
  /* rumus sebaris yang lebih panjang dari layar digeser sendiri, tidak melebarkan halaman */
  .formula:not(.block) {
    display: inline-block;
    max-width: 100%;
    overflow-x: auto;
    overflow-y: hidden;
    vertical-align: middle;
    padding: 2px 0;
  }
  .formula.block {
    max-width: 100%;
    display: block;
    overflow-x: auto;
    padding: 4px 0;
  }
</style>
