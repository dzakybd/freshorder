/** Small stroked icons (24-unit grid) for the store view, the KPI cards and the order journey. */
const PATHS: Record<string, string> = {
  basket: "M4 9h16l-1.6 9.2a1.5 1.5 0 0 1-1.5 1.3H7.1a1.5 1.5 0 0 1-1.5-1.3zM8 9l3-5M16 9l-3-5",
  shelf: "M4 4v16M20 4v16M4 9h16M4 15h16M7 6.5h3M13 12h4M7 18h3",
  leaf: "M5 19c0-8 5-13 14-14 0 9-5 14-13 14M5 19c2-4 5-7 9-9",
  full: "M4 20V9l8-5 8 5v11M9 20v-6h6v6",
  box: "M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5zM3.5 7.5 12 12l8.5-4.5M12 12v9",
  cart: "M3 4h2.5l2 11h10.5l2-8H7M9.5 20h.01M16.5 20h.01",
  trash: "M5 7h14M10 4h4M7 7l1 13h8l1-13M10 11v6M14 11v6",
  alert: "M12 4 3 20h18zM12 10v4.5M12 17.2v.1",
  clock: "M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 7v5l3 2",
  check: "M4 12.5l5 5L20 6.5",
  clip: "M8 4h8v3H8zM6 5.5h-0.5A1.5 1.5 0 0 0 4 7v12.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V7a1.5 1.5 0 0 0-1.5-1.5H18M8 12h8M8 16h5",
  chat: "M4 5h16v11H9l-5 4z",
  back: "M15 5l-7 7 7 7",
  store: "M4 10 5.5 4h13L20 10M4 10v10h16V10M4 10c0 1.7 1.3 3 2.7 3S9.3 11.7 9.3 10c0 1.7 1.3 3 2.7 3s2.7-1.3 2.7-3c0 1.7 1.3 3 2.7 3S20 11.7 20 10M10 20v-4h4v4",
};

export const icon = (name: keyof typeof PATHS | string, size = 18): string =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path d="${PATHS[name] ?? ""}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
