import { useState } from 'react';
import { Droplets } from 'lucide-react';
import { useStudyStore } from '../hooks/useStudyStore';
import { getPlantStage, PLANT_SPECIES_INFO, PLANT_STAGES } from '../lib/plant';
import { PlantSpecies } from '../types';
import { PlantVisual } from './PlantVisual';

export function GardenView() {
  const { plant, dailyStats, sessions, sets, setPlantSpecies, waterPlantNow } = useStudyStore();
  const [watering, setWatering] = useState(false);

  const stageInfo = getPlantStage(plant.xp);
  const speciesKeys = Object.keys(PLANT_SPECIES_INFO) as PlantSpecies[];

  const handleWater = async () => {
    if (watering) return;
    setWatering(true);
    await waterPlantNow();
    window.setTimeout(() => setWatering(false), 900);
  };

  const setTitleById = new Map(sets.map((s) => [s.id, s.title]));

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 py-6 sm:py-10 space-y-8">
      <header>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[var(--ink)]">
          Garden
        </h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">
          Your plant grows with every study session and syncs between phone and laptop.
        </p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Main Conservatory Stage */}
        <section className="lg:col-span-7 flex flex-col justify-between rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-[var(--ink-muted)]">
                {PLANT_SPECIES_INFO[plant.species].label}
              </p>
              <h2 className="mt-0.5 font-display text-2xl font-semibold text-[var(--ink)]">
                {stageInfo.current.name}
              </h2>
              <p className="mt-1 text-sm text-[var(--ink-muted)]">{stageInfo.current.description}</p>
            </div>
            <span className="font-mono-num text-sm font-medium text-[var(--accent)] shrink-0">
              {plant.xp} XP
            </span>
          </div>

          <div className="my-6 flex items-center justify-center">
            <PlantVisual species={plant.species} xp={plant.xp} size="lg" watering={watering} />
          </div>

          <div className="space-y-4">
            <div>
              <div className="flex justify-between text-xs text-[var(--ink-muted)] mb-1.5 font-mono-num">
                <span>{stageInfo.current.name}</span>
                <span>
                  {stageInfo.next
                    ? `${plant.xp} / ${stageInfo.next.minXp} XP to ${stageInfo.next.name}`
                    : 'Maximum stage reached'}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-300"
                  style={{ width: `${Math.round(stageInfo.progress * 100)}%` }}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-4 text-xs font-mono-num text-[var(--ink-muted)]">
                <span>{dailyStats.streak} day streak</span>
                <span aria-hidden="true">·</span>
                <span>{plant.totalWaterings} waterings</span>
              </div>
              <button
                onClick={() => void handleWater()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-4 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer"
              >
                <Droplets className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                Water plant
              </button>
            </div>
          </div>
        </section>

        {/* Right Side: Species Picker + Growth Roadmap */}
        <div className="lg:col-span-5 space-y-6">
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[var(--ink)]">Choose plant species</h3>
            <div className="space-y-2">
              {speciesKeys.map((key) => {
                const active = plant.species === key;
                return (
                  <button
                    key={key}
                    onClick={() => void setPlantSpecies(key)}
                    className={`w-full flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border)] bg-[var(--canvas)] hover:bg-[var(--surface-muted)]'
                    }`}
                  >
                    <div>
                      <p className="text-sm font-medium text-[var(--ink)]">{PLANT_SPECIES_INFO[key].label}</p>
                      <p className="text-xs text-[var(--ink-muted)]">{PLANT_SPECIES_INFO[key].note}</p>
                    </div>
                    {active && <span className="text-xs font-medium text-[var(--accent)]">Active</span>}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[var(--ink)]">Growth stages</h3>
            <ol className="space-y-2.5">
              {PLANT_STAGES.map((st) => {
                const reached = plant.xp >= st.minXp;
                return (
                  <li
                    key={st.stage}
                    className="flex items-center justify-between gap-3 text-sm"
                  >
                    <span className={reached ? 'font-medium text-[var(--ink)]' : 'text-[var(--ink-muted)]'}>
                      {st.name}
                    </span>
                    <span className="font-mono-num text-xs text-[var(--ink-muted)]">
                      {st.minXp} XP
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>
        </div>
      </div>

      {/* Recent Study History */}
      <section className="space-y-3">
        <h2 className="font-display text-xl font-semibold text-[var(--ink)]">Recent sessions</h2>
        {sessions.length === 0 ? (
          <p className="text-sm text-[var(--ink-muted)]">
            Complete a Learn session to start logging growth history.
          </p>
        ) : (
          <div className="divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
            {sessions.slice(0, 10).map((s) => {
              const acc = s.answeredCount > 0 ? Math.round((s.correctCount / s.answeredCount) * 100) : 0;
              return (
                <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 text-sm">
                  <div>
                    <p className="font-medium text-[var(--ink)]">
                      {setTitleById.get(s.setId) ?? 'Study set'}
                    </p>
                    <p className="text-xs text-[var(--ink-muted)] capitalize">
                      {s.goal} · {new Date(s.completedAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="font-mono-num text-xs text-[var(--ink-muted)]">
                    {s.answeredCount} cards · {acc}% · <span className="text-[var(--accent)]">+{s.xpEarned} XP</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
