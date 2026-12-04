/**
 * Isometric drawing kit and the two hand-built scenes of the store view: a street of four stores, and the inside of one
 * store's fresh department. Pure SVG strings, no images and no fonts. Everything drawn here is decoration; every label
 * and number shown next to it comes from the API (see store-scene.ts).
 */

export type V3 = [number, number, number];
export interface Faces {
  top: string;
  left: string;
  right: string;
}

const C = 0.866;
const S = 0.5;

/** Multiply an #rrggbb colour by `f` (below 1 darkens, above 1 lightens towards white). */
export function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(f <= 1 ? v * f : v + (255 - v) * (f - 1)))));
  return `#${ch.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

export const facesOf = (base: string): Faces => ({ top: shade(base, 1.12), left: base, right: shade(base, 0.82) });

export function makeIso(u: number) {
  /** World (x right-down, y left-down, z up) to screen. */
  const P = (x: number, y: number, z: number): [number, number] => [(x - y) * u * C, (x + y) * u * S - z * u];
  const pt = (p: [number, number]): string => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
  const poly = (pts: V3[], fill: string, attrs = ""): string => `<polygon points="${pts.map((p) => pt(P(...p))).join(" ")}" fill="${fill}"${attrs ? ` ${attrs}` : ""}/>`;
  const line = (a: V3, b: V3, stroke: string, w = 1, attrs = ""): string => {
    const [p, q] = [P(...a), P(...b)];
    return `<line x1="${p[0].toFixed(1)}" y1="${p[1].toFixed(1)}" x2="${q[0].toFixed(1)}" y2="${q[1].toFixed(1)}" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round"${attrs ? ` ${attrs}` : ""}/>`;
  };
  /** A box whose near corner is (x+w, y+d, z); only the top, front-left (y max) and front-right (x max) faces are visible. */
  const box = (x: number, y: number, z: number, w: number, d: number, h: number, f: Faces, attrs = ""): string =>
    poly([[x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y + d, z + h]], f.left, attrs) +
    poly([[x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h]], f.right, attrs) +
    poly([[x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]], f.top, attrs);
  const circle = (c: V3, r: number, fill: string, attrs = ""): string => {
    const p = P(...c);
    return `<ellipse cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" rx="${r}" ry="${(r * 0.82).toFixed(1)}" fill="${fill}"${attrs ? ` ${attrs}` : ""}/>`;
  };
  return { P, pt, poly, line, box, circle, u };
}
export type Iso = ReturnType<typeof makeIso>;

/* The street of four stores */

const THEMES = [
  { roof: "#bfe3c6", awning: "#16a34a" },
  { roof: "#b9e1d9", awning: "#0d9488" },
  { roof: "#d6e8b4", awning: "#65a30d" },
  { roof: "#c4e2c0", awning: "#15803d" },
];
const PRODUCE = ["#ef4444", "#f59e0b", "#22c55e", "#84cc16", "#f97316", "#16a34a"];
const LOT = 4.6; // plate edge
const STEP = 5.6; // lot-to-lot distance
const SLAB = 10.8;
const Z0 = 0.45; // building base: slab plus plate

export interface Street {
  svg: string;
  viewBox: [number, number, number, number];
  anchors: [number, number][];
}

/** Four lots on one slab: top, right, left, bottom. `ids` are the store ids carried on each building group. */
export function streetScene(labels: string[], ids: number[], u = 28): Street {
  const g = makeIso(u);
  const { P, poly, line, box, circle } = g;
  const spots: [number, number][] = [[0, 0], [1, 0], [0, 1], [1, 1]];
  let out = `<defs>
    <linearGradient id="iso-glass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e8f6ee"/><stop offset="1" stop-color="#c5e4d2"/></linearGradient>
    <filter id="iso-soft" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="6" stdDeviation="7" flood-color="#0f1f17" flood-opacity="0.22"/></filter>
  </defs>`;
  const slab = box(0, 0, 0, SLAB, SLAB, 0.35, { top: "#d3ddd5", left: "#a9b9ae", right: "#8fa296" });
  out += `<g filter="url(#iso-soft)">${slab}</g>`;
  // Road dashes between the lots
  const mid = STEP * 0.5 + 0.3 + LOT * 0.5 - 0.3;
  const road = (a: V3, b: V3) => line(a, b, "#f7faf7", 2.2, 'stroke-dasharray="9 8" opacity="0.9"');
  out += road([mid, 0.3, 0.36], [mid, SLAB - 0.3, 0.36]) + road([0.3, mid, 0.36], [SLAB - 0.3, mid, 0.36]);

  const anchors: [number, number][] = [];
  const order = [0, 1, 2, 3].filter((i) => i < labels.length);
  for (const i of order) {
    const [gx, gy] = spots[i] as [number, number];
    const ox = 0.6 + gx * STEP;
    const oy = 0.6 + gy * STEP;
    const th = THEMES[i % THEMES.length] as (typeof THEMES)[number];
    const W = (x: number, y: number, z: number): V3 => [ox + x, oy + y, z];
    let b = "";
    // Lot plate and selection ring
    b += box(ox - 0.3, oy - 0.3, 0.35, LOT, LOT, 0.1, { top: "#e9f1e6", left: "#c4d3c8", right: "#aebfb3" });
    b += `<polygon class="lot-ring" data-ring="${ids[i]}" points="${[W(-0.3, -0.3, Z0), W(LOT - 0.3, -0.3, Z0), W(LOT - 0.3, LOT - 0.3, Z0), W(-0.3, LOT - 0.3, Z0)].map((p) => g.pt(P(...p))).join(" ")}" fill="none"/>`;
    // Building body
    const bx = 0.35, by = 0.35, bw = 3.2, bd = 2.3, bh = 1.7;
    const yF = by + bd; // front wall plane
    const xR = bx + bw; // right wall plane
    b += `<g class="bld" data-store="${ids[i]}">`;
    b += box(ox + bx, oy + by, Z0, bw, bd, bh, { top: th.roof, left: "#fbfaf2", right: "#e2e7da" });
    // Roof: parapet inset and rooftop units
    b += poly([W(bx + 0.14, by + 0.14, Z0 + bh), W(xR - 0.14, by + 0.14, Z0 + bh), W(xR - 0.14, yF - 0.14, Z0 + bh), W(bx + 0.14, yF - 0.14, Z0 + bh)], shade(th.roof, 0.93));
    b += box(ox + 0.8, oy + 0.7, Z0 + bh, 0.8, 0.55, 0.28, { top: "#e9eeea", left: "#d4dcd6", right: "#bcc7bf" });
    b += box(ox + 2.0, oy + 0.9, Z0 + bh, 0.55, 0.45, 0.2, { top: "#e9eeea", left: "#d4dcd6", right: "#bcc7bf" });
    // Front wall decoration: wall coords (u along x, v up)
    const F = (uu: number, v: number): V3 => W(bx + uu, yF, Z0 + v);
    b += poly([F(0.12, 1.2), F(bw - 0.12, 1.2), F(bw - 0.12, 1.6), F(0.12, 1.6)], "#14532d");
    const sp = g.P(...F(0.3, 1.2));
    b += `<g transform="translate(${sp[0].toFixed(1)} ${sp[1].toFixed(1)}) matrix(0.866 0.5 0 1 0 0)"><text x="0" y="-${(0.1 * u).toFixed(1)}" font-family="Inter Variable, system-ui, sans-serif" font-weight="800" font-size="${(0.3 * u).toFixed(1)}" fill="#fff" letter-spacing="0.02em">${labels[i]}</text></g>`;
    // Window with shelves inside
    b += poly([F(0.2, 0.1), F(1.95, 0.1), F(1.95, 0.92), F(0.2, 0.92)], "url(#iso-glass)");
    for (const v of [0.42, 0.68]) {
      b += line(F(0.26, v), F(1.89, v), "#8aa596", 1.2);
      for (let k = 0; k < 7; k++) b += circle(F(0.38 + k * 0.23, v + 0.08), 2.1, PRODUCE[(k + i + (v > 0.5 ? 2 : 0)) % PRODUCE.length] as string);
    }
    b += line(F(0.26, 0.2), F(1.89, 0.2), "#8aa596", 1.2);
    for (let k = 0; k < 7; k++) b += circle(F(0.38 + k * 0.23, 0.28), 2.1, PRODUCE[(k * 2 + i) % PRODUCE.length] as string);
    // Door
    b += poly([F(2.25, 0), F(2.95, 0), F(2.95, 0.95), F(2.25, 0.95)], "#d3e8da", 'stroke="#8aa596" stroke-width="1"');
    b += line(F(2.6, 0.02), F(2.6, 0.93), "#8aa596", 1);
    // Awning: stripes sloping out from the wall
    const nS = 8;
    for (let k = 0; k < nS; k++) {
      const a = 0.12 + (k * (bw - 0.24)) / nS;
      const c = 0.12 + ((k + 1) * (bw - 0.24)) / nS;
      b += poly([W(bx + a, yF, Z0 + 1.12), W(bx + c, yF, Z0 + 1.12), W(bx + c, yF + 0.5, Z0 + 0.86), W(bx + a, yF + 0.5, Z0 + 0.86)], k % 2 ? "#ffffff" : th.awning);
    }
    // Right wall: two windows and a green band
    const R = (uu: number, v: number): V3 => W(xR, by + uu, Z0 + v);
    b += poly([R(0.12, 1.12), R(bd - 0.12, 1.12), R(bd - 0.12, 1.26), R(0.12, 1.26)], shade(th.awning, 0.9));
    for (const a of [0.3, 1.25]) b += poly([R(a, 0.3), R(a + 0.75, 0.3), R(a + 0.75, 0.95), R(a, 0.95)], "url(#iso-glass)", 'stroke="#9db5a6" stroke-width="0.8"');
    b += `</g>`;
    // Fresh-produce crates in front of the awning
    for (const [k, cx] of [0.55, 1.25, 1.95].entries()) {
      const cy = yF + 0.62;
      b += box(ox + cx, oy + cy, Z0, 0.55, 0.42, 0.3, { top: "#e8d2a6", left: "#d9b98a", right: "#bf9d6d" });
      for (let t = 0; t < 4; t++) b += circle([ox + cx + 0.14 + (t % 2) * 0.27, oy + cy + 0.12 + Math.floor(t / 2) * 0.2, Z0 + 0.32], 3.2, PRODUCE[(k * 2 + t + i) % PRODUCE.length] as string);
    }
    b += box(ox + 0.9, oy + yF + 0.66, Z0 + 0.3, 0.45, 0.34, 0.26, { top: "#e8d2a6", left: "#d9b98a", right: "#bf9d6d" });
    for (let t = 0; t < 3; t++) b += circle([ox + 1.02 + t * 0.14, oy + yF + 0.82, Z0 + 0.57], 3, PRODUCE[(t + i + 3) % PRODUCE.length] as string);
    // Trees and a bush
    const tree = (tx: number, ty: number) => box(ox + tx, oy + ty, Z0, 0.14, 0.14, 0.5, { top: "#8b6b45", left: "#7a5c3a", right: "#654b2e" }) + circle([ox + tx + 0.07, oy + ty + 0.07, Z0 + 0.95], 15, "#22c55e") + circle([ox + tx + 0.0, oy + ty + 0.0, Z0 + 1.1], 10, "#4ade80");
    b += tree(3.85, 3.2) + tree(3.95, 0.5);
    b += circle([ox + 0.1, oy + 3.7, Z0 + 0.15], 10, "#4ade80") + circle([ox + 0.3, oy + 3.85, Z0 + 0.12], 8, "#22c55e");
    out += b;
    anchors.push(P(ox + bx + bw * 0.5, oy + by + bd * 0.5, Z0 + bh + 0.35));
  }
  const xs = [P(0, SLAB, 0)[0], P(SLAB, 0, 0)[0]];
  const minX = Math.min(...xs) - 16;
  const maxX = Math.max(...xs) + 16;
  const topY = -(Z0 + 2.4) * u - 96; // the pin sits above the back building
  const botY = P(SLAB, SLAB, 0)[1] + 0.35 * u + 100; // room for the pin that hangs below the slab
  return { svg: out, viewBox: [minX, topY, maxX - minX, botY - topY], anchors };
}

/* Inside one store: shelf units, one per category group */

export interface ShelfSpec {
  key: string;
  /** 0..1 position on the colour scale (0 = ran empty least often among the shelves shown). */
  heat: number;
  color: string;
}
export interface Room {
  svg: string;
  viewBox: [number, number, number, number];
  /** Where each shelf's label goes (screen position, same order as the specs). */
  anchors: [number, number][];
  /** A transparent hit polygon per shelf for clicks. */
  count: number;
}

export function roomScene(specs: ShelfSpec[], cols = 4, u = 30): Room {
  const g = makeIso(u);
  const { P, poly, line, box, circle } = g;
  const rows = Math.max(1, Math.ceil(specs.length / cols));
  const sx = 3.3;
  const sy = 2.7;
  const fw = cols * sx + 0.6;
  const fd = rows * sy + 0.6;
  const wallH = 1.9;
  let out = `<defs><filter id="iso-soft2" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="5" stdDeviation="6" flood-color="#0f1f17" flood-opacity="0.2"/></filter></defs>`;
  out += `<g filter="url(#iso-soft2)">${box(0, 0, 0, fw, fd, 0.3, { top: "#e8efe9", left: "#a9b9ae", right: "#8fa296" })}</g>`;
  // Floor tiles
  for (let a = 0; a <= fw; a += 1.2) out += line([a, 0, 0.31], [a, fd, 0.31], "#d7e1d9", 1);
  for (let b = 0; b <= fd; b += 1.2) out += line([0, b, 0.31], [fw, b, 0.31], "#d7e1d9", 1);
  // Back walls with window strips (the two walls behind the shelves)
  out += poly([[0, 0, 0.3], [fw, 0, 0.3], [fw, 0, 0.3 + wallH], [0, 0, 0.3 + wallH]], "#f3f7f3");
  out += poly([[0, 0, 0.3], [0, fd, 0.3], [0, fd, 0.3 + wallH], [0, 0, 0.3 + wallH]], "#e4ece6");
  for (let a = 0.8; a + 1.6 < fw; a += 2.4) out += poly([[a, 0, 1.2], [a + 1.6, 0, 1.2], [a + 1.6, 0, 1.95], [a, 0, 1.95]], "#cfe8da");
  for (let b = 0.8; b + 1.4 < fd; b += 2.4) out += poly([[0, b, 1.2], [0, b + 1.4, 1.2], [0, b + 1.4, 1.95], [0, b, 1.95]], "#bfdcc9");
  out += poly([[0, 0, 0.3], [fw, 0, 0.3], [fw, 0, 0.5], [0, 0, 0.5]], "#16a34a", 'opacity="0.55"') + poly([[0, 0, 0.3], [0, fd, 0.3], [0, fd, 0.5], [0, 0, 0.5]], "#15803d", 'opacity="0.55"');

  const order = specs.map((_, i) => i).sort((a, b) => (Math.floor(a / cols) + (a % cols)) - (Math.floor(b / cols) + (b % cols)));
  const anchors: [number, number][] = new Array(specs.length);
  const sw = 2.0, sd = 0.75, sh = 1.25;
  for (const i of order) {
    const spec = specs[i] as ShelfSpec;
    const x = 0.5 + (i % cols) * sx + 0.2;
    const y = 0.5 + Math.floor(i / cols) * sy + 0.3;
    let s = `<g class="shelf" data-shelf="${spec.key}">`;
    s += box(x, y, 0.3, sw, sd, sh, { top: shade(spec.color, 1.18), left: spec.color, right: shade(spec.color, 0.8) });
    // Tiers on the front face
    const F = (uu: number, v: number): V3 => [x + uu, y + sd, 0.3 + v];
    for (const v of [0.4, 0.82]) s += line(F(0.06, v), F(sw - 0.06, v), "#ffffff", 1.6, 'opacity="0.7"');
    for (const v of [0.14, 0.56, 0.98]) for (let k = 0; k < 8; k++) s += circle(F(0.2 + k * 0.23, v + 0.1), 2.6, "#ffffff", 'opacity="0.55"');
    s += `<polygon class="shelf-hit" points="${[[x, y, 0.3 + sh], [x + sw, y, 0.3 + sh], [x + sw, y + sd, 0.3 + sh], [x + sw, y + sd, 0.3], [x, y + sd, 0.3], [x, y + sd, 0.3 + sh]].map((p) => g.pt(P(...(p as V3)))).join(" ")}" fill="transparent"/>`;
    s += `</g>`;
    out += s;
    anchors[i] = P(x + sw * 0.5, y + sd * 0.5, 0.3 + sh + 0.1);
  }
  const minX = P(0, fd, 0)[0] - 14;
  const maxX = P(fw, 0, 0)[0] + 14;
  const topY = -(0.3 + wallH) * u - 26;
  const botY = P(fw, fd, 0)[1] + 0.3 * u + 14;
  return { svg: out, viewBox: [minX, topY, maxX - minX, botY - topY], anchors, count: specs.length };
}

/** Green (ran empty least) through amber to a warm red (ran empty most), for a 0..1 value. */
export function heatColor(t: number): string {
  const stops: [number, number, number][] = [[134, 208, 154], [245, 196, 81], [229, 115, 99]];
  const x = Math.max(0, Math.min(1, t)) * 2;
  const i = Math.min(1, Math.floor(x));
  const f = x - i;
  const [a, b] = [stops[i] as [number, number, number], stops[i + 1] as [number, number, number]];
  const c = a.map((v, k) => Math.round(v + ((b[k] as number) - v) * f));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}
