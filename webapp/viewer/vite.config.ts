import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Connect, Plugin } from "vite";
import { defineConfig } from "vite";

const here = fileURLToPath(new URL(".", import.meta.url));
const webDir = resolve(here, "../data");

const MIME: Record<string, string> = {
  ".json": "application/json",
  ".csv": "text/csv; charset=utf-8",
  ".pdf": "application/pdf",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".md": "text/markdown; charset=utf-8",
};

/**
 * Serves ../data (webapp/data) at /web/ for `vite dev` and `vite preview`, as Caddy does in production.
 * Nothing is copied: the build never touches webapp/data.
 */
function serveDocsWeb(): Plugin {
  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    const url = (req.url ?? "").split("?")[0] ?? "";
    if (!url.startsWith("/web/")) return next();
    const rel = decodeURIComponent(url.slice(5));
    const file = normalize(join(webDir, rel));
    if (!file.startsWith(webDir + sep) || !existsSync(file) || !statSync(file).isFile()) return next();
    res.setHeader("Content-Type", MIME[extname(file)] ?? "application/octet-stream");
    createReadStream(file).pipe(res);
  };
  return {
    name: "serve-webapp-data",
    configureServer: (server) => void server.middlewares.use(middleware),
    configurePreviewServer: (server) => void server.middlewares.use(middleware),
  };
}

/**
 * Each app has its own title and social-preview tags, but one bundle. The build writes demo.html and indo.html next to
 * index.html (same scripts, other meta); Caddy and `vite preview` answer /demo/* and /indo/* with them. `vite dev`
 * serves index.html for both (the app sets document.title itself).
 */
const APP_META = {
  demo: {
    title: "Fresh Ordering Console · 4 fresh stores, public FreshRetailNet-50K data",
    description: "A store-ops console for fresh ordering: a stockout audit, quantile forecasts, today's orders with the reason for each, and a day-by-day replay of eight ordering policies. Built on public FreshRetailNet-50K data (CC BY 4.0).",
    ogTitle: "Fresh Ordering Console · 4 fresh stores, public data",
    ogDescription: "Audit, forecast, order and replay for 647 fresh series in 4 stores. Public FreshRetailNet-50K data, presented as a client extract.",
    siteName: "Fresh Ordering Console",
  },
  indo: {
    title: "freshorder · Indonesia: fresh retail market research and simulation",
    description: "Fresh retail in Indonesia: market size and channels, the Ramadan and Lebaran demand calendar, food prices by region, a simulation of four ordering rules and a first pilot plan. Every fact has a source.",
    ogTitle: "Fresh retail in Indonesia · market research and simulation",
    ogDescription: "Market size, the Ramadan and Lebaran calendar, regional prices, an ordering simulation and a pilot plan, with a source for every fact.",
    siteName: "freshorder · Indonesia",
  },
} as const;
type AppKey = keyof typeof APP_META;
const attr = (s: string): string => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

function withMeta(html: string, app: AppKey): string {
  const m = APP_META[app];
  const swap = (re: RegExp, to: string): void => void (html = html.replace(re, to));
  swap(/<title>[^<]*<\/title>/, `<title>${attr(m.title)}</title>`);
  swap(/(<meta name="description" content=")[^"]*"/, `$1${attr(m.description)}"`);
  swap(/(<meta property="og:title" content=")[^"]*"/, `$1${attr(m.ogTitle)}"`);
  swap(/(<meta property="og:description" content=")[^"]*"/, `$1${attr(m.ogDescription)}"`);
  swap(/(<meta property="og:site_name" content=")[^"]*"/, `$1${attr(m.siteName)}"`);
  swap(/(<link rel="canonical" href="[^"]*?)\/"/, `$1/${app}/overview"`);
  swap(/(<meta property="og:url" content="[^"]*?)\/"/, `$1/${app}/overview"`);
  return html;
}

const appOf = (url: string): AppKey | null => /^\/(demo|indo)(\/|$)/.exec(url.split("?")[0] ?? "")?.[1] as AppKey | null;

function appPages(): Plugin {
  return {
    name: "app-pages",
    enforce: "post",
    generateBundle: {
      order: "post",
      handler(_o, bundle) {
        const index = bundle["index.html"];
        if (!index || index.type !== "asset") return;
        for (const app of Object.keys(APP_META) as AppKey[]) this.emitFile({ type: "asset", fileName: `${app}.html`, source: withMeta(String(index.source), app) });
      },
    },
    configurePreviewServer(server) {
      const dist = resolve(here, server.config.build.outDir);
      server.middlewares.use((req, _res, next) => {
        const app = appOf(req.url ?? "");
        if (app && existsSync(join(dist, `${app}.html`))) req.url = `/${app}.html`;
        next();
      });
    },
  };
}

// The API (webapp/api/) runs on :8320 in development (`make api`); same-origin /api in production. VITE_API_PORT overrides.
const apiProxy = { "/api": { target: `http://127.0.0.1:${process.env["VITE_API_PORT"] ?? "8320"}`, changeOrigin: true } };

export default defineConfig({
  // Absolute assets so /demo/overview and /indo/pages load them; the mock build is relative and routes by hash.
  base: process.env["VITE_MOCK"] === "1" ? "./" : "/",
  plugins: [serveDocsWeb(), appPages()],
  server: { proxy: apiProxy },
  preview: { proxy: apiProxy },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
  },
});
