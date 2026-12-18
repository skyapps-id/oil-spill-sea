// Kapal tanker tampak atas (SVG) untuk penanda sumber kebocoran.
// Haluan di atas (y = 0) pada viewBox 40 × 160; diputar sesuai arah haluan.

const SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 160" preserveAspectRatio="xMidYMid meet">
  <defs>
    <linearGradient id="tk-deck" x1="0" x2="1" y1="0" y2="0">
      <stop offset="0" stop-color="#22463a"/>
      <stop offset="0.5" stop-color="#3f7560"/>
      <stop offset="1" stop-color="#22463a"/>
    </linearGradient>
    <linearGradient id="tk-house" x1="0" x2="1" y1="0" y2="0">
      <stop offset="0" stop-color="#cfd5d8"/>
      <stop offset="0.5" stop-color="#ffffff"/>
      <stop offset="1" stop-color="#c3cacd"/>
    </linearGradient>
  </defs>

  <!-- lambung (cat antifouling merah terlihat di tepi) -->
  <path d="M20 0 C29 12 36 28 36 46 L36 151 Q36 158 29 159 L11 159 Q4 158 4 151 L4 46 C4 28 11 12 20 0 Z"
        fill="#6e231c" stroke="#160b09" stroke-width="0.8"/>
  <!-- dek -->
  <path d="M20 3.5 C27.5 14 33.5 29 33.5 46 L33.5 150 Q33.5 155.5 28 156 L12 156 Q6.5 155.5 6.5 150 L6.5 46 C6.5 29 12.5 14 20 3.5 Z"
        fill="url(#tk-deck)"/>

  <!-- haluan: forecastle, winch, rantai jangkar -->
  <path d="M20 5 C26 14 30.5 22 31.5 30 L8.5 30 C9.5 22 14 14 20 5 Z" fill="#4c8a70" stroke="#1d3a30" stroke-width="0.5"/>
  <circle cx="15" cy="22" r="1.6" fill="#2b2b2b"/><circle cx="25" cy="22" r="1.6" fill="#2b2b2b"/>
  <path d="M15 22 L17.5 13 M25 22 L22.5 13" stroke="#777" stroke-width="0.6"/>
  <rect x="17" y="25" width="6" height="2.5" fill="#d9d9d9"/>

  <!-- catwalk tengah dan pipa muatan -->
  <rect x="19.2" y="30" width="1.6" height="86" fill="#d8d6c8"/>
  <g stroke="#d6bf5c" stroke-width="0.7" fill="none">
    <path d="M14.5 31 V115"/><path d="M25.5 31 V115"/><path d="M12 31 V115" opacity="0.6"/><path d="M28 31 V115" opacity="0.6"/>
  </g>

  <!-- tutup tangki muatan -->
  <g fill="#2a5546" stroke="#a9b6ae" stroke-width="0.45">
    <circle cx="10" cy="38" r="1.3"/><circle cx="30" cy="38" r="1.3"/>
    <circle cx="10" cy="52" r="1.3"/><circle cx="30" cy="52" r="1.3"/>
    <circle cx="10" cy="88" r="1.3"/><circle cx="30" cy="88" r="1.3"/>
    <circle cx="10" cy="102" r="1.3"/><circle cx="30" cy="102" r="1.3"/>
  </g>

  <!-- manifold dan crane di tengah kapal -->
  <g stroke="#e0c561" stroke-width="1" fill="none">
    <path d="M7.5 66 H32.5"/><path d="M7.5 70 H32.5"/><path d="M7.5 74 H32.5"/>
  </g>
  <rect x="17" y="63" width="6" height="14" rx="1" fill="#e6e6e0" stroke="#555" stroke-width="0.4"/>
  <circle cx="11" cy="80" r="1.8" fill="#e8b23a" stroke="#333" stroke-width="0.4"/>
  <path d="M11 80 L5.5 72" stroke="#e8b23a" stroke-width="1.1"/>
  <circle cx="29" cy="60" r="1.8" fill="#e8b23a" stroke="#333" stroke-width="0.4"/>
  <path d="M29 60 L34.5 68" stroke="#e8b23a" stroke-width="1.1"/>

  <!-- anjungan di buritan -->
  <rect x="4" y="119" width="32" height="3.2" fill="#e9ecee" stroke="#666" stroke-width="0.4"/>
  <rect x="8" y="118" width="24" height="26" rx="1" fill="url(#tk-house)" stroke="#6b7378" stroke-width="0.5"/>
  <rect x="10" y="121" width="20" height="1.6" fill="#24343e"/>
  <rect x="11" y="126" width="18" height="12" rx="0.5" fill="#dfe3e5" stroke="#9aa3a8" stroke-width="0.4"/>
  <circle cx="16" cy="131" r="0.9" fill="#8a949a"/><circle cx="24" cy="131" r="0.9" fill="#8a949a"/>
  <!-- sekoci -->
  <rect x="4.6" y="127" width="3" height="9" rx="1.5" fill="#f07c1a" stroke="#7a3a08" stroke-width="0.4"/>
  <rect x="32.4" y="127" width="3" height="9" rx="1.5" fill="#f07c1a" stroke="#7a3a08" stroke-width="0.4"/>
  <!-- cerobong -->
  <rect x="15" y="140" width="10" height="9" rx="1.5" fill="#1f1f1f"/>
  <rect x="15" y="143" width="10" height="2.4" fill="#c4372b"/>
  <ellipse cx="20" cy="147" rx="2.5" ry="1.2" fill="#000"/>
</svg>`;

/** Panjang tanker sungguhan yang digambar, m. */
export const SHIP_LENGTH_M = 250;

/**
 * Gambar kapal (PNG data URL) dalam kotak persegi, haluan diputar headingDeg, dengan bayangan
 * supaya terbaca di laut gelap. Dipasang sebagai sumber gambar MapLibre yang menempel di peta,
 * jadi ukurannya ikut zoom secara halus seperti tumpahannya. Kapal mengisi panjang kotak.
 */
export async function shipImageUrl(headingDeg: number, sizePx = 512): Promise<string> {
  const pad = 24;
  const inner = sizePx - 2 * pad;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${inner}" height="${inner}" viewBox="0 0 160 160">` +
    `<g transform="rotate(${headingDeg} 80 80)"><g transform="translate(60 0)">` +
    SVG.replace('<svg ', '<svg width="40" height="160" ') +
    `</g></g></svg>`;
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  const cv = document.createElement('canvas');
  cv.width = cv.height = sizePx;
  const ctx = cv.getContext('2d')!;
  ctx.shadowColor = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur = 8;
  ctx.drawImage(img, pad, pad, inner, inner);
  ctx.shadowColor = 'rgba(255,255,255,0.35)';
  ctx.shadowBlur = 14;
  ctx.drawImage(img, pad, pad, inner, inner);
  return cv.toDataURL('image/png');
}

/** Padding kosong di tepi gambar kapal, sebagai pecahan sisi (untuk menghitung sudut gambar). */
export const SHIP_IMAGE_PAD = 24 / 512;
