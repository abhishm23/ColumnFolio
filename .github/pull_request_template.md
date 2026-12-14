## Summary
<!-- Briefly explain what this change adds, fixes, or clarifies. -->

## Checklist
- [ ] Keeps execution 100% browser-local (zero external `fetch()`, zero backend/AI calls, strict `connect-src 'self'` CSP)
- [ ] Deterministic calculations and Web Worker parsing keep the UI responsive
- [ ] Tabular and HTML exports preserve CWE-1236 sanitization & macro-free `.xlsx` guarantees
- [ ] Verified `npm run lint`, `npm test`, and `npm run build`
