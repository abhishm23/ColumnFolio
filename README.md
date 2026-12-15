# ColumnFolio

**Open-source educational and research workbench for 100% browser-local columnar dataset profiling, deterministic accounting & operations math, 3D spatial topology, and offline interactive dashboard exports.**

[![License: MIT](https://img.shields.io/badge/License-MIT-C8A464.svg)](./LICENSE)

**Live Workbench:** [https://columnfolio.pages.dev](https://columnfolio.pages.dev)  
**Source & Issues:** [https://github.com/abhishm23/ColumnFolio](https://github.com/abhishm23/ColumnFolio)  
**Direct Suggestions & Feedback:** [rulefolio@proton.me](mailto:rulefolio@proton.me)

---

## Why ColumnFolio Exists

ColumnFolio is an open educational and engineering research project exploring how far deterministic browser-local columnar analytics can go using pure TypeScript, Web Workers, and an in-memory WebAssembly linear-memory kernel — with **zero servers, zero uploads, zero logins, zero AI hallucinations, and zero monetization**.

Everything executes inside your own browser tab:

- **100% Client-Side & Airplane-Mode Ready:** Once loaded, disconnect Wi-Fi and every parser, profiler, chart, 3D plot, and exporter continues operating with **0 outbound network requests** (`connect-src 'self'`).
- **Web Worker + WebAssembly Columnar Kernel:** Large `.csv`, `.tsv`, `.json`, `.txt`, and macro-free `.xlsx` files parse and profile asynchronously off the main thread (`Float64Array` + single-pass Welford statistics) so the interface stays responsive.
- **Zero-Login Browser Persistence:** Theme preferences, cockpit configuration, and local workspace backups live strictly inside `window.localStorage` with 1-click JSON Export, Restore, and Clear Browser Cache controls.
- **Open Source (MIT) & Zero Monetization:** Free forever with no ads, no trackers, and no accounts.

---

## Key Capabilities

- **Executive Overview:** Deterministic KPI strip, Variance Bridge waterfall, Horizon Time-Series, Pareto 80/20 concentration, and interactive Three.js 3D Spatial Topology with graceful WebGL fallback.
- **Schema Atlas:** Automatic 9-code column storage & numeric behavior classification (`K`, `S`, `D`, `T`, `N`, `M`, `Q`, `R`, `B`) with distribution telemetry and sample previews.
- **Ledger & Rules Engine:** Live rule-based diagnostic scanner, multi-threaded WebAssembly benchmark runner, and raw tabular inspector.
- **Cockpit & Offline Exports:** Dual-theme customization (Archival Noir Dark & Library Parchment Light), standalone offline Interactive HTML dashboard pack, CWE-1236-safe `.csv` & macro-free `.xlsx` (via MIT `fflate`), and SQL evidence pack export.

---

## Run Locally or Self-Host

Requires **Node.js 20+** and **npm**.

```bash
git clone https://github.com/abhishm23/ColumnFolio.git
cd ColumnFolio
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Verification & Static Build (`dist/`)

On Linux / macOS:

```bash
npm run lint
npm test
npm run build
npm run preview
```

On Windows PowerShell 5.1:

```powershell
npm run lint; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm test; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm run build; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm run preview
```

`npm run build` emits a static HTML/CSS/JS bundle into `dist/` (including Cloudflare Pages headers from [`public/_headers`](./public/_headers)), ready for free static hosting on Cloudflare Pages, GitHub Pages, Netlify, or any static file server.

---

## Suggesting Improvements & Contributing

Feedback from users, students, accountants, analysts, and developers is always welcome:

- **Email directly:** Send ideas, bug reports, or edge-case samples to **[rulefolio@proton.me](mailto:rulefolio@proton.me)** (no GitHub account required).
- **Support & Issue Templates:** See [.github/SUPPORT.md](./.github/SUPPORT.md) or choose an issue template at [github.com/abhishm23/ColumnFolio/issues/new/choose](https://github.com/abhishm23/ColumnFolio/issues/new/choose).
- **GitHub Issues & PRs:** Read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a pull request.

---

## Educational Disclaimer & Non-Affiliation

ColumnFolio is provided free of charge under the [MIT License](./LICENSE) on an **"AS-IS"** basis for educational, research, and local diagnostic drafting purposes (`₹0` liability). It is **not** a Chartered Accountancy firm, statutory audit service, or tax filing portal — verify all figures, classifications, and schemas independently before business or regulatory use.
