/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// base './' supaya hasil build bisa di-host di subfolder (GitHub Pages).
export default defineConfig({
  base: './',
  plugins: [svelte()],
  // Dua halaman, satu per bahasa: / (Indonesia) dan /en/ (Inggris), supaya masing-masing
  // punya URL, judul, dan deskripsi sendiri untuk mesin pencari.
  build: {
    rollupOptions: {
      input: {
        id: new URL('./index.html', import.meta.url).pathname,
        en: new URL('./en/index.html', import.meta.url).pathname,
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
  },
});
