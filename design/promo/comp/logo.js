// The Contour HQ logo as clean shapes: the app's mark, and the wordmark redrawn letter by letter (532 by 120, as in the app).
const ring = (cx, cy, R, r) => `M${cx - R} ${cy}a${R} ${R} 0 1 1 ${2 * R} 0a${R} ${R} 0 1 1 ${-2 * R} 0ZM${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
export const LETTERS = [
  'M105 43.5A47.6 51.6 0 0 0 59.7 7.9A51.6 51.6 0 1 0 59.7 111.1A47.6 51.6 0 0 0 105.4 74.1L86.6 74.1A29.5 35.3 0 0 1 59.7 94.8A35.3 35.3 0 1 1 59.7 24.2A29.5 35.3 0 0 1 86 43.5Z', ring(149, 74.5, 36.5, 21.1),
  'M195 109.5V70.9A33 33 0 0 1 261 70.9V109.5H244.8V70.9A16.8 16.8 0 0 0 211.2 70.9V109.5Z',
  'M281 20.5H297V39.6H315.3V54.7H297V94.2H315.3V109.5H297A16 16 0 0 1 281 93.5V54.7H267.4V39.6H281Z', ring(358.7, 74.5, 36.5, 21.1),
  'M405.3 39.6V78.5A32.65 32.65 0 0 0 470.6 78.5V39.6H454.6V78.5A16.6 16.6 0 0 1 421.4 78.5V39.6Z', 'M483 109.5V54.7A15 15 0 0 1 498 39.7H523.5V54.7H499.4V109.5Z',
];
export const MARK = ['M6 21c4-8 8-8 10-3s6 5 10-5', 'M6 15c4-6 8-6 10-2s6 4 10-4'];
export const wordmark = (w, color = '#e5e8db') => `<svg class="wm" width="${w}" height="${w * 120 / 532}" viewBox="0 0 532 120" style="overflow:visible;display:block">${LETTERS.map(d => `<path d="${d}" fill="${color}" fill-rule="evenodd"/>`).join('')}</svg>`;
export const mark = (w, color = '#e5e8db', sw = 2) => `<svg class="mk" width="${w}" height="${w * 16 / 24}" viewBox="4 8 24 16" style="overflow:visible;display:block" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${MARK.map(d => `<path d="${d}"/>`).join('')}</svg>`;
