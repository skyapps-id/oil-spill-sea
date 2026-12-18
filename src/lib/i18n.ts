// Dua bahasa: Indonesia (/) dan Inggris (/en/).
//
// Bahasa ditentukan oleh halaman HTML yang dimuat (<html lang="id"> atau lang="en"),
// jadi tiap bahasa punya URL sendiri yang bisa diindeks mesin pencari. Ganti bahasa =
// pindah ke URL bahasa lain, sehingga LANG cukup konstanta (tidak perlu reaktif).
//
// Pemakaian:
//   tr('Volume abu', 'Ash volume')           teks pendek, juga template literal
//   {#if EN} …markup Inggris… {:else} …markup Indonesia… {/if}   paragraf bermarkup

export type Lang = 'id' | 'en';

export const LANG: Lang =
  typeof document !== 'undefined' && document.documentElement.lang.startsWith('en') ? 'en' : 'id';
export const EN = LANG === 'en';
/** Locale untuk Intl.NumberFormat: 311.166,5 (id) vs 311,166.5 (en). */
export const LOCALE = EN ? 'en-US' : 'id-ID';

/** Pilih teks sesuai bahasa halaman. */
export function tr(id: string, en: string): string {
  return EN ? en : id;
}

/** URL halaman yang sama dalam bahasa lain (hash skenario ikut dibawa). */
export function otherLangUrl(): string {
  const { pathname, hash, search } = location;
  const path = EN
    ? pathname.replace(/en\/(index\.html)?$/, '')
    : pathname.replace(/index\.html$/, '').replace(/\/?$/, '/') + 'en/';
  return path + search + hash;
}

/** Alamat situs publik, untuk tautan kanonis dan hreflang. */
export const SITE_URL = 'https://integral.skyapps.id';

/** Pembuat aplikasi, tampil di header dan layar pembuka. */
export const AUTHOR = { name: 'Aji Indra Jaya', linkedin: 'https://www.linkedin.com/in/aji-indra-jaya/' };
