import { Code2, Lock, Mail, MessageSquarePlus, ShieldCheck, X } from 'lucide-react';
import { useEffect } from 'react';

interface TermsModalProps {
  open: boolean;
  onClose: () => void;
  dark: boolean;
}

export const COLUMNFOLIO_GITHUB_URL = 'https://github.com/abhishm23/ColumnFolio';
export const COLUMNFOLIO_ISSUES_URL = 'https://github.com/abhishm23/ColumnFolio/issues';
export const COLUMNFOLIO_CONTACT_EMAIL = 'rulefolio@proton.me';
export const COLUMNFOLIO_ON_DEVICE_BADGE = '100% On-Device · Zero Server Upload';
export const COLUMNFOLIO_ZERO_LIABILITY_FOOTER =
  'Generated Locally in ColumnFolio (Diagnostic Draft — Not a Statutory Audit). Open-source educational & research MIT utility, zero backend/AI, as-is ₹0 liability — verify figures independently before business or portal use.';

export function TermsModal({ open, onClose, dark }: TermsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const surfaceCls = dark
    ? 'border-[#c8a464]/28 bg-[#1a1816] text-[#f4efe6]'
    : 'border-[#8f6a2a]/25 bg-[#ffffff] text-[#181512]';
  const insetCls = dark
    ? 'border-[#c8a464]/18 bg-[#121110] text-[#f4efe6]'
    : 'border-[#8f6a2a]/18 bg-[#f5f1e8] text-[#181512]';
  const mutedCls = dark ? 'text-[#b7afa2]' : 'text-[#4a453e]';
  const brassCls = dark ? 'text-[#c8a464]' : 'text-[#8f6a2a]';

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4"
      role="presentation"
      onClick={onClose}
    >
      <div
        aria-hidden="true"
        className="fixed inset-0 bg-black/65 backdrop-blur-[2px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="columnfolio-terms-title"
        onClick={(e) => e.stopPropagation()}
        className={`relative z-10 max-h-[88vh] w-full max-w-[720px] overflow-y-auto rounded-xl border p-5 sm:p-6 text-xs leading-relaxed ${surfaceCls}`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-current/12 pb-3.5">
          <div>
            <div
              className={`inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.06em] ${brassCls}`}
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>MIT Open-Source · Browser-Local Privacy &amp; Zero-Liability Terms</span>
            </div>
            <h2
              id="columnfolio-terms-title"
              className="mt-1 font-serif text-2xl leading-tight"
            >
              ColumnFolio Terms, On-Device Privacy &amp; MIT License
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close terms and privacy dialog"
            onClick={onClose}
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition-colors hover:opacity-80 ${insetCls}`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className={`mt-4 flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 ${insetCls}`}>
          <Lock className={`mt-0.5 h-4 w-4 shrink-0 ${brassCls}`} />
          <div>
            <strong>{COLUMNFOLIO_ON_DEVICE_BADGE}.</strong> Every CSV, TSV, JSON, and{' '}
            <span className="font-mono">.xlsx</span> parse, Web Worker profile, 3D WebGL topology,
            and HTML/SQL/XLSX export executes strictly inside your own browser tab. Toggle Airplane
            Mode or inspect <span className="font-mono">DevTools → Network</span> to confirm zero
            outbound uploads.
          </div>
        </div>

        <div className="mt-4 space-y-4">
          <section className="space-y-1">
            <h3 className="font-serif text-lg">1. 100% Browser-Local Privacy &amp; Cache</h3>
            <p className={mutedCls}>
              ColumnFolio runs with zero backend servers, zero databases, zero login accounts, zero
              AI or LLM calls, and zero analytics cookies. Uploaded files remain in browser memory.
              Theme preferences, customization settings, and recent local snapshots persist solely
              inside your browser&apos;s <span className="font-mono">localStorage</span> and can be
              backed up to JSON or wiped anytime via{' '}
              <strong>Saved in Browser → Clear Browser Cache</strong>.
            </p>
          </section>

          <section className="space-y-1 border-t border-current/10 pt-3.5">
            <h3 className="font-serif text-lg">
              2. MIT Open-Source Utility (&ldquo;As-Is&rdquo;, ₹0 Liability)
            </h3>
            <p className={mutedCls}>
              Released free of charge under the <strong>MIT License</strong> (Copyright (c) 2026
              ColumnFolio Contributors). Provided strictly on an &ldquo;AS-IS&rdquo; and
              &ldquo;AS-AVAILABLE&rdquo; basis without warranties of any kind. Maximum aggregate
              liability for any claim arising from using ColumnFolio or its exported HTML, SQL,
              CSV, or XLSX files is strictly <strong>₹0.00 (Zero Rupees)</strong>.
            </p>
          </section>

          <section className="space-y-1 border-t border-current/10 pt-3.5">
            <h3 className="font-serif text-lg">3. Diagnostic Draft — Not a Statutory Audit</h3>
            <p className={mutedCls}>
              ColumnFolio performs deterministic arithmetic and columnar rule profiling only. It is
              not a Chartered Accountancy service, statutory audit, tax certification, or financial
              advice. Independently verify figures, formulas, and SQL verification outputs before
              operational or regulatory use.
            </p>
          </section>

          <section className="space-y-1 border-t border-current/10 pt-3.5">
            <h3 className="font-serif text-lg">4. Macro-Free Security &amp; CWE-1236 Guardrails</h3>
            <p className={mutedCls}>
              Client-side <span className="font-mono">.xlsx</span> handling uses MIT-licensed{' '}
              <span className="font-mono">fflate</span> decompression reading cell values only
              (VBA macros are ignored) and applies CWE-1236 formula-injection sanitization across
              CSV and macro-free XLSX exports.
            </p>
          </section>

          <section className="space-y-1 border-t border-current/10 pt-3.5">
            <h3 className="font-serif text-lg">5. Open-Source Contact &amp; Suggestions</h3>
            <p className={mutedCls}>
              Suggestions, edge-case samples, and bug reports are welcome directly at{' '}
              <a
                href={`mailto:${COLUMNFOLIO_CONTACT_EMAIL}?subject=${encodeURIComponent('ColumnFolio Suggestion / Feedback')}`}
                className={`font-mono underline ${brassCls}`}
              >
                {COLUMNFOLIO_CONTACT_EMAIL}
              </a>{' '}
              or via{' '}
              <a
                href={COLUMNFOLIO_GITHUB_URL}
                target="_blank"
                rel="noopener noreferrer"
                className={`font-mono underline ${brassCls}`}
              >
                {COLUMNFOLIO_GITHUB_URL}
              </a>{' '}
              (no GitHub account required for email feedback).
            </p>
          </section>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2.5 border-t border-current/12 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`mailto:${COLUMNFOLIO_CONTACT_EMAIL}?subject=${encodeURIComponent('ColumnFolio Feedback / Issue')}`}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 font-mono text-[11px] font-medium transition-opacity hover:opacity-85 ${insetCls} ${brassCls}`}
            >
              <Mail className="h-3.5 w-3.5 shrink-0" />
              <span>{COLUMNFOLIO_CONTACT_EMAIL}</span>
            </a>
            <a
              href={COLUMNFOLIO_ISSUES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-[11px] font-medium transition-opacity hover:opacity-85 ${insetCls} ${mutedCls}`}
            >
              <MessageSquarePlus className="h-3.5 w-3.5 shrink-0" />
              <span>Suggest Improvement</span>
            </a>
            <a
              href={COLUMNFOLIO_GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 font-mono text-[11px] font-medium transition-opacity hover:opacity-85 ${insetCls} ${mutedCls}`}
            >
              <Code2 className="h-3.5 w-3.5 shrink-0" />
              <span>GitHub (MIT)</span>
            </a>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`inline-flex h-8 items-center rounded-md px-4 text-[11px] font-semibold transition-opacity hover:opacity-90 ${
              dark ? 'bg-[#c8a464] text-[#121110]' : 'bg-[#181512] text-[#faf7f2]'
            }`}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
