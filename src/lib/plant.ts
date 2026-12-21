import { PlantSpecies } from '../types';

export interface PlantStageInfo {
  stage: number; // 0..6
  name: string;
  minXp: number;
  maxXp: number;
  description: string;
}

export const PLANT_STAGES: PlantStageInfo[] = [
  { stage: 0, name: 'Seed', minXp: 0, maxXp: 40, description: 'Planted and ready for your first session.' },
  { stage: 1, name: 'Sprout', minXp: 40, maxXp: 120, description: 'First tender shoots reaching toward the light.' },
  { stage: 2, name: 'Seedling', minXp: 120, maxXp: 260, description: 'Steady daily practice builds strong roots.' },
  { stage: 3, name: 'Sapling', minXp: 260, maxXp: 480, description: 'Unfurling new leaves with every reviewed set.' },
  { stage: 4, name: 'Budding', minXp: 480, maxXp: 800, description: 'Deep recall habits are starting to bloom.' },
  { stage: 5, name: 'Blooming', minXp: 800, maxXp: 1250, description: 'Vibrant canopy nourished by consistent streaks.' },
  { stage: 6, name: 'Flourishing', minXp: 1250, maxXp: 2000, description: 'Full conservatory growth — keep watering daily.' },
];

export const PLANT_SPECIES_INFO: Record<PlantSpecies, { label: string; note: string }> = {
  monstera: { label: 'Monstera', note: 'Broad sculpted leaves with calm symmetry' },
  fern: { label: 'Boston Fern', note: 'Feathered arching fronds that love steady care' },
  bonsai: { label: 'Pine Bonsai', note: 'Patient, balanced silhouette for deep focus' },
  lavender: { label: 'Lavender', note: 'Quiet flowering stems that brighten review days' },
};

export function getPlantStage(xp: number): {
  current: PlantStageInfo;
  next: PlantStageInfo | null;
  progress: number; // 0..1
} {
  let idx = 0;
  for (let i = PLANT_STAGES.length - 1; i >= 0; i--) {
    if (xp >= PLANT_STAGES[i].minXp) {
      idx = i;
      break;
    }
  }
  const current = PLANT_STAGES[idx];
  const next = idx < PLANT_STAGES.length - 1 ? PLANT_STAGES[idx + 1] : null;
  if (!next) {
    return { current, next: null, progress: 1 };
  }
  const span = Math.max(1, next.minXp - current.minXp);
  const progress = Math.max(0, Math.min(1, (xp - current.minXp) / span));
  return { current, next, progress };
}
