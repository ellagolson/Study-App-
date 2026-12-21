import { useState } from 'react';
import { Download, Share, PlusSquare, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        onClick={() => {
          void install();
        }}
        className={`inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          compact ? 'text-xs px-3 min-h-[38px]' : ''
        }`}
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        Install app
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            compact ? 'text-xs px-3 min-h-[38px]' : ''
          }`}
        >
          <PlusSquare className="h-4 w-4" aria-hidden="true" />
          Add to iPhone
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 pb-safe">
              <div className="flex items-start justify-between gap-4">
                <h3 className="font-display text-xl font-semibold">Install on iPhone</h3>
                <button
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close instructions"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-2 text-sm text-[var(--ink-muted)] leading-relaxed">
                Keep Study on your home screen with offline cards and full-screen focus:
              </p>
              <ol className="mt-4 space-y-3 text-sm text-[var(--ink)]">
                <li className="flex items-start gap-3">
                  <span className="font-mono-num mt-0.5 text-xs text-[var(--ink-muted)]">01</span>
                  <span>
                    Tap the <Share className="inline h-4 w-4 mx-0.5 -mt-0.5" aria-hidden="true" /> <strong>Share</strong> button in Safari.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="font-mono-num mt-0.5 text-xs text-[var(--ink-muted)]">02</span>
                  <span>
                    Scroll down and choose <strong>Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="font-mono-num mt-0.5 text-xs text-[var(--ink-muted)]">03</span>
                  <span>
                    Tap <strong>Add</strong>. Sign in with Google inside the installed app to sync automatically.
                  </span>
                </li>
              </ol>
              <button
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 min-h-[44px] w-full rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
