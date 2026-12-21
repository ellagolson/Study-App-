import { useRef, useState } from 'react';
import { Cloud, Download, FileUp, LogOut, Moon, Sun, Monitor, Upload } from 'lucide-react';
import { useStudyStore } from '../hooks/useStudyStore';
import { FIREBASE_AUTH_DOMAIN, isIOSStandalonePWA } from '../lib/firebase';
import { downloadBackupFile } from '../lib/storage';
import { getStrictnessSummary } from '../lib/grading';
import { GradingStrictness, ThemeMode } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  onOpenDocImport: () => void;
}

export function SettingsView({ onOpenDocImport }: SettingsViewProps) {
  const {
    user,
    preferences,
    syncError,
    loginWithGoogle,
    logout,
    updatePreferences,
    getSnapshot,
    importBackupJson,
  } = useStudyStore();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busyAuth, setBusyAuth] = useState(false);

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>, mode: 'merge' | 'replace') => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await importBackupJson(text, mode);
      setStatusMsg(`Imported ${res.sets} sets and ${res.cards} cards.`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Could not parse backup file.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 py-6 sm:py-10 space-y-8">
      <header>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[var(--ink)]">
          Settings
        </h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">
          Sync account, appearance, default study options, and backups.
        </p>
      </header>

      {/* Account & Cloud Sync */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[var(--ink)]">Google sync</h2>
            <p className="mt-1 text-sm text-[var(--ink-muted)]">
              {user
                ? `Signed in as ${user.displayName ? `${user.displayName} (${user.email})` : user.email}`
                : 'Sign in with Google to sync sets, progress, and your plant between iPhone and laptop with offline persistence.'}
            </p>
          </div>
          {user?.photoURL && (
            <img
              src={user.photoURL}
              alt={user.displayName || 'Account avatar'}
              referrerPolicy="no-referrer"
              className="h-11 w-11 rounded-full border border-[var(--border)] shrink-0 object-cover"
            />
          )}
        </div>

        {syncError && (
          <p className="rounded-xl bg-[var(--warn-soft)] px-3.5 py-2.5 text-xs text-[var(--warn)]">
            {syncError}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          {user ? (
            <button
              onClick={() => void logout()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[var(--border)] px-4 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sign out
            </button>
          ) : (
            <>
              <button
                disabled={busyAuth}
                onClick={() => {
                  setBusyAuth(true);
                  void loginWithGoogle(false)
                    .catch(() => {})
                    .finally(() => setBusyAuth(false));
                }}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[var(--accent)] px-5 text-sm font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
              >
                <Cloud className="h-4 w-4" aria-hidden="true" />
                {busyAuth ? 'Signing in…' : 'Sign in with Google'}
              </button>
              <button
                disabled={busyAuth}
                onClick={() => {
                  setBusyAuth(true);
                  void loginWithGoogle(true)
                    .catch(() => {})
                    .finally(() => setBusyAuth(false));
                }}
                className="inline-flex min-h-[44px] items-center rounded-xl border border-[var(--border)] px-4 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                Use redirect sign-in (iPhone home screen)
              </button>
            </>
          )}
        </div>

        <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
          {isIOSStandalonePWA()
            ? 'Detected installed iPhone app — redirect sign-in is enabled automatically for reliable login.'
            : 'If you host this app on GitHub Pages, add your github.io domain under Firebase Console → Authentication → Settings → Authorized domains so Google sign-in works seamlessly on iPhone and laptop.'}{' '}
          Auth domain: <span className="font-mono-num">{FIREBASE_AUTH_DOMAIN}</span>
        </p>
      </section>

      {/* Install PWA */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[var(--ink)]">Install Study</h2>
          <p className="mt-0.5 text-sm text-[var(--ink-muted)]">
            Add Study to your iPhone home screen or laptop dock for full-screen offline study.
          </p>
        </div>
        <PWAInstallButton />
      </section>

      {/* Appearance */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 space-y-3">
        <h2 className="font-display text-lg font-semibold text-[var(--ink)]">Appearance</h2>
        <div className="grid grid-cols-3 gap-2 rounded-xl bg-[var(--surface-muted)] p-1">
          {(
            [
              { id: 'light', label: 'Light', icon: Sun },
              { id: 'dark', label: 'Dark', icon: Moon },
              { id: 'system', label: 'System', icon: Monitor },
            ] as Array<{ id: ThemeMode; label: string; icon: typeof Sun }>
          ).map((item) => {
            const Icon = item.icon;
            const active = preferences.theme === item.id;
            return (
              <button
                key={item.id}
                onClick={() => void updatePreferences({ theme: item.id })}
                className={`inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Default Learn Preferences */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 space-y-5">
        <h2 className="font-display text-lg font-semibold text-[var(--ink)]">Default Learn options</h2>

        <div>
          <span className="block text-xs font-medium text-[var(--ink-muted)] mb-2">Grading strictness</span>
          <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[var(--surface-muted)] p-1">
            {(['relaxed', 'moderate', 'strict'] as GradingStrictness[]).map((level) => (
              <button
                key={level}
                onClick={() => void updatePreferences({ strictness: level })}
                className={`min-h-[40px] rounded-lg text-xs font-medium capitalize cursor-pointer ${
                  preferences.strictness === level
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                    : 'text-[var(--ink-muted)]'
                }`}
              >
                {level}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-[var(--ink-muted)]">{getStrictnessSummary(preferences.strictness)}</p>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-[var(--border)] pt-4">
          <div>
            <p className="text-sm font-medium text-[var(--ink)]">Retype on miss</p>
            <p className="text-xs text-[var(--ink-muted)]">Practice missed answers before moving on</p>
          </div>
          <input
            type="checkbox"
            aria-label="Toggle default retype on miss"
            checked={preferences.retypeEnabled}
            onChange={(e) => void updatePreferences({ retypeEnabled: e.target.checked })}
            className="h-5 w-5 accent-[var(--accent)] cursor-pointer"
          />
        </div>
      </section>

      {/* Create Cards from Slides or Documents */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[var(--ink)]">Import from slides or documents</h2>
          <p className="mt-1 text-sm text-[var(--ink-muted)] leading-relaxed">
            Upload PowerPoint (.pptx), PDF (.pdf), Word (.docx), or notes (.txt, .md, .csv) to draft flashcards on your device offline — or with Gemini via your free Cloudflare Worker proxy.
          </p>
        </div>
        <button
          onClick={onOpenDocImport}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[var(--accent)] px-5 text-sm font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors cursor-pointer"
        >
          <FileUp className="h-4 w-4" aria-hidden="true" />
          Upload slides or study docs
        </button>
      </section>

      {/* Export / Import Backup */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[var(--ink)]">Backup & restore</h2>
          <p className="mt-0.5 text-sm text-[var(--ink-muted)]">
            Download a JSON file containing all sets, cards, progress, plant state, and preferences.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => downloadBackupFile(getSnapshot())}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-4 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Export JSON backup
          </button>
          <button
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-4 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            Import & merge backup
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              void handleImport(e, 'merge');
            }}
          />
        </div>

        {statusMsg && <p className="text-xs font-medium text-[var(--accent)]">{statusMsg}</p>}
      </section>
    </div>
  );
}
