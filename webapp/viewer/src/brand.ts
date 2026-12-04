/**
 * The logo: a crate seen from the front (store ops) with a leaf rising out of it (fresh). Ids carry a suffix so the SVG
 * can be inlined several times on one page.
 */
export function logoSvg(size = 28, suffix = "a"): string {
  return `<svg class="logo" viewBox="0 0 32 32" width="${size}" height="${size}" role="img" aria-label="freshorder logo" xmlns="http://www.w3.org/2000/svg">
  <defs><linearGradient id="lg-g-${suffix}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22c55e"/><stop offset="1" stop-color="#15803d"/></linearGradient></defs>
  <rect width="32" height="32" rx="8" fill="#0f1f17"/>
  <path d="M16.2 16.5C15.6 11.4 18.4 7.6 24.6 6.6c.5 6-2.6 9.6-8.4 9.9Z" fill="url(#lg-g-${suffix})"/>
  <path d="M16.2 16.5c1.6-3 3.6-5 6.2-6.6" fill="none" stroke="#0f1f17" stroke-width="1.1" stroke-linecap="round"/>
  <path d="M15.6 15.6C13.8 12.6 10.9 11.4 7.6 12c.2 3.4 3.3 5.2 8 3.6Z" fill="#4ade80" fill-opacity=".85"/>
  <rect x="6.5" y="17.2" width="19" height="8.6" rx="1.8" fill="none" stroke="#e8f5ec" stroke-width="1.6"/>
  <path d="M6.8 21.5h18.4M12.7 17.6v7.9M19.3 17.6v7.9" stroke="#e8f5ec" stroke-width="1.2" stroke-opacity=".55"/>
</svg>`;
}
