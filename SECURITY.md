# Security Policy

## Threat Model & Privacy Guarantee

ColumnFolio is a **100% static client-side web application** with zero backend servers, zero databases, and zero remote file uploads.

- **Strict CSP & Zero Network Data Transfer:** Production builds enforce `connect-src 'self'`, `object-src 'none'`, zero external font/script CDNs, and no `eval()` / `new Function()`.
- **Spreadsheet Handling:** Input `.xlsx`/`.xlsm` parsing reads raw cell values only (ignoring VBA macros), and all `.csv` and `.xlsx` exports pass through CWE-1236 formula-injection sanitization while preserving legitimate signed numeric literals.
- **Local HTML Export Escaping:** Standalone offline HTML dashboard packs escape untrusted cell strings and serialize configuration cleanly without `eval()`.
- **Browser Storage:** Optional preferences and workspace backups live strictly inside the user's own `window.localStorage` and can be cleared anytime from **Saved in Browser -> Clear Browser Cache**.

## Reporting a Vulnerability

If you discover a cross-site scripting (XSS), formula-injection bypass, parsing crash, or other security issue:

1. **Do not** disclose exploit details in a public issue first.
2. Email **[rulefolio@proton.me](mailto:rulefolio@proton.me)** with reproduction steps and sample input.
3. You will receive an acknowledgment and fix timeline as soon as the report is reproduced.
