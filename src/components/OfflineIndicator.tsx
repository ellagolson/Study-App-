import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 left-4 md:bottom-5 z-40 inline-flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs font-medium text-[var(--warn)] shadow-sm"
    >
      <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
      <span>Offline — changes save locally and sync when back online</span>
    </div>
  );
}
