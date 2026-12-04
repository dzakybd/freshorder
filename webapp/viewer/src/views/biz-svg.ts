/** Shared helpers for the hand-drawn Business charts on the forecast and audit pages. */

/** Draw `build(width)` into `host` at its current width, and again when the width changes. Returns a redraw function. */
export function mountSvg(host: HTMLElement, build: (w: number) => string): () => void {
  let lastW = 0;
  const draw = (force = false) => {
    const w = Math.max(280, Math.floor(host.clientWidth || 640));
    if (!force && w === lastW) return;
    lastW = w;
    host.innerHTML = build(w);
  };
  const ro = new ResizeObserver(() => draw());
  ro.observe(host);
  draw(true);
  return () => draw(true);
}

const glyph = (size: number, d: string): string => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/** Own concept glyphs for day parts (the shared icon set has no moon or horizon sun). */
export const moonIcon = (size = 16): string => glyph(size, "M20 14.5A8 8 0 1 1 9.5 4a6.500 6.500 0 0 0 10.500 10.500z");
export const sunriseIcon = (size = 16): string => glyph(size, "M3 18h18M7 18a5 5 0 0 1 10 0M12 7v3M5 11l1.500 1.500M19 11l-1.500 1.500");
export const sunsetIcon = (size = 16): string => glyph(size, "M3 18h18M7 18a5 5 0 0 1 10 0M8 21.500h8");

/** Place a nested icon (any `icon()` string) at (x, y) with a colour. */
export const iconAt = (svg: string, x: number, y: number, color: string): string => `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})" style="color:${color}">${svg}</g>`;
