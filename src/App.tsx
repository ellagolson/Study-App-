import { useCallback, useEffect, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GardenView } from './components/GardenView';
import { Header, NavTab } from './components/Header';
import { ImportDocsModal } from './components/ImportDocsModal';
import { LearnSessionView, SessionResultSummary } from './components/LearnSessionView';
import { LearnSetupView } from './components/LearnSetupView';
import { LibraryView } from './components/LibraryView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { SessionSummaryView } from './components/SessionSummaryView';
import { SetDetailView } from './components/SetDetailView';
import { SetFormModal } from './components/SetFormModal';
import { SettingsView } from './components/SettingsView';
import { StudyProvider, useStudyStore } from './hooks/useStudyStore';
import { LearnSessionConfig, StudySet } from './types';

type RouteView =
  | { name: 'library' }
  | { name: 'set'; setId: string }
  | { name: 'learn-setup'; setId?: string | null }
  | { name: 'learn-session'; config: LearnSessionConfig; onlyCardIds?: string[] }
  | { name: 'summary'; summary: SessionResultSummary }
  | { name: 'garden' }
  | { name: 'settings' };

function StudyShell() {
  const { sets, createSet, updateSet, addCardsBulk } = useStudyStore();
  const [route, setRoute] = useState<RouteView>({ name: 'library' });
  const [showSetModal, setShowSetModal] = useState(false);
  const [editingSet, setEditingSet] = useState<StudySet | null>(null);
  const [docImportOpen, setDocImportOpen] = useState(false);
  const [docImportSetId, setDocImportSetId] = useState<string | null>(null);

  // Sync top-level hash for bookmarkable/reload-safe GitHub Pages navigation
  useEffect(() => {
    const syncFromHash = () => {
      const h = window.location.hash.replace(/^#/, '');
      if (h === '/garden') setRoute({ name: 'garden' });
      else if (h === '/settings') setRoute({ name: 'settings' });
      else if (h === '/learn') setRoute({ name: 'learn-setup' });
      else if (h.startsWith('/set/')) {
        const sid = h.slice(5);
        if (sid) setRoute({ name: 'set', setId: sid });
      }
    };
    syncFromHash();
    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, []);

  const navigateTab = useCallback((tab: NavTab) => {
    if (tab === 'library') {
      window.location.hash = '#/';
      setRoute({ name: 'library' });
    } else if (tab === 'learn') {
      window.location.hash = '#/learn';
      setRoute({ name: 'learn-setup', setId: null });
    } else if (tab === 'garden') {
      window.location.hash = '#/garden';
      setRoute({ name: 'garden' });
    } else {
      window.location.hash = '#/settings';
      setRoute({ name: 'settings' });
    }
    window.scrollTo({ top: 0 });
  }, []);

  const openSet = useCallback((setId: string) => {
    window.location.hash = `#/set/${setId}`;
    setRoute({ name: 'set', setId });
    window.scrollTo({ top: 0 });
  }, []);

  const openLearnSetup = useCallback((setId?: string | null) => {
    window.location.hash = '#/learn';
    setRoute({ name: 'learn-setup', setId });
    window.scrollTo({ top: 0 });
  }, []);

  const activeTab: NavTab =
    route.name === 'garden'
      ? 'garden'
      : route.name === 'settings'
        ? 'settings'
        : route.name === 'learn-setup' || route.name === 'learn-session' || route.name === 'summary'
          ? 'learn'
          : 'library';

  const hideChrome = route.name === 'learn-session';

  return (
    <div className="min-h-dvh flex flex-col bg-[var(--canvas)] text-[var(--ink)]">
      {!hideChrome && (
        <Header
          activeTab={activeTab}
          onNavigate={navigateTab}
          onCreateSet={() => {
            setEditingSet(null);
            setShowSetModal(true);
          }}
        />
      )}

      <main className={hideChrome ? 'flex-1' : 'flex-1 pb-20 md:pb-8'}>
        {route.name === 'library' && (
          <LibraryView
            onOpenSet={openSet}
            onStartLearn={(sid) => openLearnSetup(sid)}
            onOpenGarden={() => navigateTab('garden')}
            onOpenCreateModal={() => {
              setEditingSet(null);
              setShowSetModal(true);
            }}
            onOpenDocImport={() => {
              setDocImportSetId(null);
              setDocImportOpen(true);
            }}
          />
        )}

        {route.name === 'set' && (
          <SetDetailView
            setId={route.setId}
            onBack={() => navigateTab('library')}
            onStartLearn={(sid) => openLearnSetup(sid)}
            onEditSetMeta={(sid) => {
              const target = sets.find((s) => s.id === sid) ?? null;
              setEditingSet(target);
              setShowSetModal(true);
            }}
            onOpenDocImport={(sid) => {
              setDocImportSetId(sid);
              setDocImportOpen(true);
            }}
          />
        )}

        {route.name === 'learn-setup' && (
          <LearnSetupView
            initialSetId={route.setId}
            onBack={() => (route.setId ? openSet(route.setId) : navigateTab('library'))}
            onOpenSet={openSet}
            onStartSession={(config) => {
              setRoute({ name: 'learn-session', config });
              window.scrollTo({ top: 0 });
            }}
          />
        )}

        {route.name === 'learn-session' && (
          <LearnSessionView
            config={route.config}
            onlyCardIds={route.onlyCardIds}
            onExit={() => openLearnSetup(route.config.setId)}
            onComplete={(summary) => {
              setRoute({ name: 'summary', summary });
              window.scrollTo({ top: 0 });
            }}
          />
        )}

        {route.name === 'summary' && (
          <SessionSummaryView
            summary={route.summary}
            onContinue={() => openLearnSetup(route.summary.setId)}
            onReviewMissed={() => {
              setRoute({
                name: 'learn-session',
                config: route.summary.config,
                onlyCardIds: route.summary.missedCardIds,
              });
              window.scrollTo({ top: 0 });
            }}
            onOpenSet={() => openSet(route.summary.setId)}
            onOpenGarden={() => navigateTab('garden')}
          />
        )}

        {route.name === 'garden' && <GardenView />}
        {route.name === 'settings' && (
          <SettingsView
            onOpenDocImport={() => {
              setDocImportSetId(null);
              setDocImportOpen(true);
            }}
          />
        )}
      </main>

      <OfflineIndicator />

      <SetFormModal
        open={showSetModal}
        editingSet={editingSet}
        onClose={() => {
          setShowSetModal(false);
          setEditingSet(null);
        }}
        onSave={async (data) => {
          if (editingSet) {
            await updateSet(editingSet.id, data);
          } else {
            const created = await createSet(data);
            openSet(created.id);
          }
        }}
      />

      <ImportDocsModal
        open={docImportOpen}
        sets={sets}
        defaultSetId={docImportSetId}
        onClose={() => setDocImportOpen(false)}
        onCommit={async ({ targetSetId, newSetTitle, newSetExamDate, cards }) => {
          let destId = targetSetId;
          if (!destId) {
            const created = await createSet({
              title: newSetTitle,
              description: 'Generated from uploaded study documents.',
              examDate: newSetExamDate,
            });
            destId = created.id;
          }
          await addCardsBulk(destId, cards);
          openSet(destId);
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <StudyProvider>
        <StudyShell />
      </StudyProvider>
    </ErrorBoundary>
  );
}
