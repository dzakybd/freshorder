# Fresh Ordering Console (viewer)

Vite + strict TypeScript, no framework (same stack as s2change). Two apps on one domain, one bundle, path routes (History API), each deep-linkable:

- `/` is a landing page with a card for each app.
- `/demo/<page>` is the ordering console: the table below (read `#/x` as `/demo/x`).
- `/indo/<page>` is the Indonesia market analysis: `overview`, `market`, `calendar`, `prices`, `simulation`, `pilot`, `sources`. It reads `web/indonesia.json`, not the API.
- Old hash URLs (`/#/orders?series=3`, `/#/indonesia`, `/#/agent`) redirect to the paths and keep their query. `?mode=`, `?mock` and `?data=` ride along on every navigation.
- The mock build (`npm run build:mock`) cannot rely on a server rewrite, so it keeps the same paths in the hash (`#/demo/orders`).
- `vite dev` and `vite preview` fall back to `index.html` (preview: `demo.html` / `indo.html`, which differ in title and social tags); Caddy does the same, see `webapp/deploy/Caddyfile.freshorder`.

| Route | Shows |
|---|---|
| `#/overview` | KPI tiles with bootstrap CIs, fill-rate vs waste frontier, matched comparison, annualising calculator, store table, store brief |
| `#/audit?store=&series=` | Stockout claim box, 1.07x evidence, zero days, demand classes, hour x day stockout heatmap, observed vs recovered demand per series, uncensoring test, what the extract lacks |
| `#/forecast?series=&model=&h=` | Quantile fan (p05-p95, p10-p90, p50) against recovered demand and observed sales, coverage, crossing example |
| `#/orders?store=&series=` | Day-80 orders (sortable); `series` opens the "Why this order" drawer with the expected-profit curve |
| `#/replay?view=policies\|series\|sensitivity\|pilot` | Policy table + paired CIs, per-series ledger for a policy pair, shelf life x margin heatmap, simulated pilot DiD |
| `#/stock?series=` | Synthetic stock-reliability study (permanent SYNTHETIC banner) |
| `#/report`, `#/database`, `#/downloads` | Copied from s2change: report.md (marked + Mermaid + KaTeX), schema/ERD/paged tables, file catalogue |

**Modes.** The header toggle switches between Business (default: plain-language names, one-sentence headline, three KPI tiles, a "What this means for you" box, technical detail behind "How is this calculated?") and Analyst (the full technical console). The choice is kept in `?mode=analyst` (in the query, so it survives navigation) and in localStorage; the URL wins. Business copy is built from API fields by templates in `src/plain.ts`; `src/glossary.ts` gives dotted-underline tooltips for terms like fill rate and shelf life in both modes.

`?agent=1` on any route opens the agent side panel (bottom sheet on phones); the agent's `navigate` actions switch tab.

```bash
npm install
npm run dev:mock        # VITE_MOCK=1: every endpoint served from fixtures/api/*.json
npm run dev             # proxies /api to 127.0.0.1:8320 (VITE_API_PORT overrides), serves ../data at /web/
npm run typecheck && npm run build:site   # dist-site/ for Caddy, data at /web/
npm run screenshots     # with a mock dev server on :5179; writes screenshots/<route>-<width>.png
```

Mock mode is `VITE_MOCK=1` at build/dev time or `?mock` in the URL (`?mock=429`, `?mock=error` for chat failures).
One example series stands in for every series id; fixture values marked `_fixture` are shown with an "Example values" note.
If `webapp/data` has no report or downloads.json, mock mode falls back to `fixtures/web/`.

Types are the frozen contract in `src/types.ts` (docs/api-contract.md). Every figure on screen comes from an API
field; derived numbers (relative waste change, sensitivity gains, the calculator) are computed in the view and labelled.
