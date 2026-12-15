# Contributing to ColumnFolio

Thanks for helping improve ColumnFolio! Whether you use the workbench for tabular analysis or inspect the TypeScript and WebAssembly engine for research, suggestions and pull requests are always welcome.

## Two Ways to Suggest Improvements

1. **Email directly (no GitHub account needed):** Send your suggestion, bug report, or sample dataset edge case to **[rulefolio@proton.me](mailto:rulefolio@proton.me)**.
2. **Open a GitHub Issue or Pull Request:** Share clear reproduction steps, expected vs. actual behavior, and viewport/theme details (see [.github/SUPPORT.md](./.github/SUPPORT.md) and our `.github/ISSUE_TEMPLATE/` forms).

## Core Project Principles

Before modifying code or proposing an addition, please keep these rules intact:

1. **100% Browser-Local (Zero Backend / Zero AI / Zero Uploads):** Never add external API `fetch()` calls, LLM integrations, telemetry/analytics trackers, external font/script CDNs, logins, or remote storage. Strict `connect-src 'self'` and `font-src 'self' data:` CSP must remain intact.
2. **Deterministic Math & Performance:** Calculations must remain deterministic (`Float64Array` / fixed-point safe) and heavy parsing/scans must execute cleanly inside Web Workers without freezing the UI thread.
3. **Security & Macro-Free Exports:** Never use `eval()` or `new Function()`. Read raw cell values only (ignore macros in `.xlsm`) and pass all tabular cell exports through CWE-1236 formula-injection sanitization.
4. **Neutral Diagnostic Copy:** Outputs are local diagnostic drafts, never statutory audits or legal accusations. Keep independent-verification and zero-liability notices clear.
5. **Dual-Theme & Mobile Support:** Ensure UI and chart changes render cleanly in both Archival Noir Dark and Library Parchment Light themes at desktop (`1440px`) and mobile (`390px`) with zero horizontal overflow.

## Local Development Checks

Run all checks before submitting a pull request:

```bash
npm run lint
npm test
npm run build
```

On Windows PowerShell 5.1:

```powershell
npm run lint; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm test; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm run build; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
```
