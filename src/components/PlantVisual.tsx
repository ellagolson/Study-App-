import { PlantSpecies } from '../types';
import { getPlantStage } from '../lib/plant';

interface PlantVisualProps {
  species: PlantSpecies;
  xp: number;
  size?: 'sm' | 'md' | 'lg';
  watering?: boolean;
}

export function PlantVisual({ species, xp, size = 'md', watering = false }: PlantVisualProps) {
  const { current } = getPlantStage(xp);
  const stage = current.stage; // 0..6

  const dims =
    size === 'sm' ? 'w-20 h-20' : size === 'lg' ? 'w-60 h-60 sm:w-72 sm:h-72' : 'w-36 h-36';

  const palette =
    species === 'lavender'
      ? { stem: '#4B6B52', leafA: '#6E8F73', leafB: '#4D7054', bloom: '#7C6FB0', bloomSoft: '#A99ED2' }
      : species === 'fern'
        ? { stem: '#2D6A4F', leafA: '#40916C', leafB: '#2D6A4F', bloom: '#74C69D', bloomSoft: '#95D5B2' }
        : species === 'bonsai'
          ? { stem: '#6E5341', leafA: '#245843', leafB: '#1B4332', bloom: '#4F772D', bloomSoft: '#7BA05B' }
          : { stem: '#255E4A', leafA: '#2D7A5E', leafB: '#1B5E4A', bloom: '#52A382', bloomSoft: '#88C4AA' };

  return (
    <div className={`relative flex items-end justify-center select-none ${dims}`} aria-label={`Study plant stage: ${current.name}`}>
      <svg viewBox="0 0 180 180" className="w-full h-full overflow-visible" role="img" aria-hidden="true">
        {/* Soft floor shadow */}
        <ellipse cx="90" cy="164" rx="44" ry="6" fill="currentColor" className="text-black/8 dark:text-black/35" />

        {/* Ceramic pot */}
        <path d="M56 122 L124 122 L114 160 Q112 164 106 164 L74 164 Q68 164 66 160 Z" fill="#D5CCC2" className="dark:fill-[#49433D]" />
        <path d="M51 116 Q51 112 56 112 L124 112 Q129 112 129 116 L127 124 L53 124 Z" fill="#C4B9AD" className="dark:fill-[#5A524A]" />
        {/* Pot rim highlight */}
        <rect x="54" y="114" width="72" height="2.5" rx="1.25" fill="#E6DFD6" className="dark:fill-[#6E645B]" opacity="0.7" />
        {/* Soil */}
        <ellipse cx="90" cy="113" rx="34" ry="4.5" fill="#4A3C31" />

        {/* Watering droplets when active */}
        {watering && (
          <g>
            <circle cx="78" cy="52" r="3.2" fill="#4FA3D1" className="water-droplet" />
            <circle cx="94" cy="40" r="2.8" fill="#4FA3D1" className="water-droplet" style={{ animationDelay: '120ms' }} />
            <circle cx="104" cy="56" r="2.6" fill="#4FA3D1" className="water-droplet" style={{ animationDelay: '220ms' }} />
          </g>
        )}

        {/* Living plant body */}
        <g className="plant-sway">
          {stage === 0 && (
            <g>
              <ellipse cx="90" cy="110" rx="8" ry="5" fill="#8C6D51" />
              <path d="M90 108 Q92 100 96 99" stroke={palette.leafA} strokeWidth="2.5" strokeLinecap="round" fill="none" />
            </g>
          )}

          {stage >= 1 && species === 'bonsai' && (
            <g>
              {/* Curved bonsai trunk */}
              <path
                d={`M90 112 Q${stage >= 3 ? '78 92 94 74' : '84 100 90 88'} ${stage >= 4 ? 'T98 48' : ''}`}
                stroke={palette.stem}
                strokeWidth={stage >= 4 ? 9 : stage >= 2 ? 6.5 : 4}
                strokeLinecap="round"
                fill="none"
              />
              {stage >= 2 && (
                <path d="M88 86 Q68 82 58 74" stroke={palette.stem} strokeWidth="4" strokeLinecap="round" fill="none" />
              )}
              {stage >= 3 && (
                <path d="M94 74 Q112 70 124 62" stroke={palette.stem} strokeWidth="3.5" strokeLinecap="round" fill="none" />
              )}
              {/* Foliage pads */}
              <ellipse cx="90" cy={stage >= 4 ? 62 : 84} rx={stage >= 4 ? 22 : 13} ry={stage >= 4 ? 10 : 6} fill={palette.leafA} />
              {stage >= 2 && <ellipse cx="58" cy="72" rx={stage >= 5 ? 20 : 14} ry="8" fill={palette.leafB} />}
              {stage >= 3 && <ellipse cx="122" cy="60" rx={stage >= 5 ? 22 : 15} ry="8.5" fill={palette.leafA} />}
              {stage >= 4 && <ellipse cx="98" cy="42" rx={stage >= 6 ? 28 : 20} ry="11" fill={palette.leafB} />}
              {stage >= 5 && <ellipse cx="76" cy="50" rx="18" ry="8" fill={palette.bloom} opacity="0.85" />}
              {stage >= 6 && <ellipse cx="114" cy="44" rx="16" ry="7" fill={palette.bloomSoft} opacity="0.8" />}
            </g>
          )}

          {stage >= 1 && species === 'lavender' && (
            <g>
              {Array.from({ length: Math.min(7, stage + 1) }).map((_, i) => {
                const count = Math.min(7, stage + 1);
                const offset = (i - (count - 1) / 2) * 11;
                const height = 24 + stage * 9 + (i % 2 === 0 ? 8 : 0);
                const topX = 90 + offset * 1.45;
                const topY = 112 - height;
                return (
                  <g key={i}>
                    <path
                      d={`M90 112 Q${90 + offset * 0.6} ${112 - height * 0.55} ${topX} ${topY}`}
                      stroke={palette.stem}
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      fill="none"
                    />
                    {/* Basal leaves */}
                    <ellipse
                      cx={90 + offset * 0.45}
                      cy={102}
                      rx="3"
                      ry="9"
                      transform={`rotate(${offset * 2} ${90 + offset * 0.45} 102)`}
                      fill={palette.leafA}
                    />
                    {stage >= 3 && (
                      <g>
                        <ellipse cx={topX} cy={topY} rx="4.2" ry="7" fill={palette.bloom} />
                        {stage >= 4 && <ellipse cx={topX - 2} cy={topY + 9} rx="3.4" ry="4.5" fill={palette.bloomSoft} />}
                        {stage >= 5 && <ellipse cx={topX + 2.5} cy={topY + 14} rx="3" ry="4" fill={palette.bloom} />}
                        {stage >= 6 && <circle cx={topX} cy={topY - 6} r="2.6" fill={palette.bloomSoft} />}
                      </g>
                    )}
                  </g>
                );
              })}
            </g>
          )}

          {stage >= 1 && species === 'fern' && (
            <g>
              {Array.from({ length: Math.min(9, stage + 2) }).map((_, i) => {
                const count = Math.min(9, stage + 2);
                const spread = (i - (count - 1) / 2) * 0.34;
                const len = 28 + stage * 9 + (i % 2) * 6;
                const endX = 90 + Math.sin(spread) * len * 1.15;
                const endY = 110 - Math.cos(spread) * len * 0.92;
                const ctrlX = 90 + Math.sin(spread) * len * 0.5;
                const ctrlY = 112 - len * 0.78;
                return (
                  <g key={i}>
                    <path
                      d={`M90 112 Q${ctrlX} ${ctrlY} ${endX} ${endY}`}
                      stroke={palette.stem}
                      strokeWidth="2.2"
                      fill="none"
                      strokeLinecap="round"
                    />
                    {Array.from({ length: Math.min(5, stage + 1) }).map((__, k) => {
                      const t = 0.28 + (k / 5) * 0.65;
                      const px = (1 - t) * (1 - t) * 90 + 2 * (1 - t) * t * ctrlX + t * t * endX;
                      const py = (1 - t) * (1 - t) * 112 + 2 * (1 - t) * t * ctrlY + t * t * endY;
                      const r = (1 - t * 0.55) * (size === 'sm' ? 7 : 6.2);
                      return (
                        <ellipse
                          key={k}
                          cx={px}
                          cy={py}
                          rx={r}
                          ry={r * 0.45}
                          transform={`rotate(${spread * 55} ${px} ${py})`}
                          fill={k % 2 === 0 ? palette.leafA : palette.leafB}
                        />
                      );
                    })}
                  </g>
                );
              })}
            </g>
          )}

          {stage >= 1 && species === 'monstera' && (
            <g>
              {/* Primary stem */}
              <path
                d={`M90 112 Q88 ${100 - stage * 5} 90 ${90 - stage * 6}`}
                stroke={palette.stem}
                strokeWidth="3.2"
                strokeLinecap="round"
                fill="none"
              />
              {/* Stage 1+ leaves */}
              <path d="M90 98 Q74 90 66 78" stroke={palette.stem} strokeWidth="2.4" fill="none" strokeLinecap="round" />
              <ellipse cx={64} cy={76} rx={10 + stage * 1.4} ry={6.5 + stage * 0.9} transform="rotate(-32 64 76)" fill={palette.leafA} />

              {stage >= 2 && (
                <>
                  <path d="M90 94 Q108 86 116 72" stroke={palette.stem} strokeWidth="2.5" fill="none" strokeLinecap="round" />
                  <ellipse cx={116} cy={70} rx={11 + stage * 1.5} ry={7 + stage} transform="rotate(30 116 70)" fill={palette.leafB} />
                </>
              )}

              {stage >= 3 && (
                <>
                  <path d="M90 82 Q82 64 74 52" stroke={palette.stem} strokeWidth="2.5" fill="none" strokeLinecap="round" />
                  <path
                    d="M72 52 C56 48 52 34 62 28 C72 22 86 30 82 44 C80 50 76 53 72 52 Z"
                    fill={palette.leafB}
                  />
                  {/* Monstera slit */}
                  <path d="M62 39 L70 40" stroke="var(--surface)" strokeWidth="2" strokeLinecap="round" />
                </>
              )}

              {stage >= 4 && (
                <>
                  <path d="M90 78 Q106 60 114 46" stroke={palette.stem} strokeWidth="2.6" fill="none" strokeLinecap="round" />
                  <path
                    d="M112 46 C128 42 134 28 122 22 C110 16 98 26 102 40 C104 45 108 47 112 46 Z"
                    fill={palette.leafA}
                  />
                  <path d="M123 32 L114 34" stroke="var(--surface)" strokeWidth="2" strokeLinecap="round" />
                </>
              )}

              {stage >= 5 && (
                <>
                  <path d="M90 72 Q90 48 90 34" stroke={palette.stem} strokeWidth="2.8" fill="none" strokeLinecap="round" />
                  <path
                    d="M90 36 C74 30 74 14 90 12 C106 14 106 30 90 36 Z"
                    fill={palette.leafB}
                  />
                  <path d="M81 22 L87 24" stroke="var(--surface)" strokeWidth="1.8" strokeLinecap="round" />
                  <path d="M99 22 L93 24" stroke="var(--surface)" strokeWidth="1.8" strokeLinecap="round" />
                </>
              )}

              {stage >= 6 && (
                <g>
                  <circle cx="90" cy="40" r="4.5" fill={palette.bloomSoft} />
                  <path d="M52 54 Q44 46 38 48" stroke={palette.bloom} strokeWidth="2.2" fill="none" strokeLinecap="round" />
                  <ellipse cx="40" cy="52" rx="11" ry="6.5" transform="rotate(-18 40 52)" fill={palette.bloom} />
                  <ellipse cx="136" cy="50" rx="11" ry="6.5" transform="rotate(20 136 50)" fill={palette.bloom} />
                </g>
              )}
            </g>
          )}
        </g>
      </svg>
    </div>
  );
}
