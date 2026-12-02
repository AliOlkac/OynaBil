"use client";

import { AnimatePresence, motion } from "motion/react";
import { Pointer } from "lucide-react";
import { MOVE_TEXT, REGIONS, type Move, type MoveKind, type RegionState } from "./logic";
import { MAP_VIEW, REGION_PATHS } from "./map";

/**
 * Yedi Bölge sahnesi: Türkiye haritası (çizim). Bölgeler sahibinin rengini alır, kalelerde kalan surlar,
 * burçlu bölgelerde burç görünür. Hamle sırası gelen takım seçebileceği bölgeleri parlak kesikli çerçeveyle
 * görür ve bölgeye dokunur. Hamle, ordunun yürüdüğü bir ok ve hedefte açılan halka ile canlandırılır.
 * Sürekli hareket yalnızca hamle anındadır; soru sırasında harita durağandır.
 */

/** Bölge etiketlerinin ve yapıların yeri (harita koordinatı). */
const ANCHOR: Record<string, [number, number]> = {
  marmara: [196, 268],
  ege: [196, 408],
  akdeniz: [405, 500],
  "ic-anadolu": [448, 372],
  karadeniz: [560, 236],
  "dogu-anadolu": [838, 318],
  guneydogu: [770, 452],
};

const SHORT: Record<string, string> = { "ic-anadolu": "İç Anadolu", "dogu-anadolu": "Doğu Anadolu", guneydogu: "Güneydoğu" };
const ACTION: Record<MoveKind, string> = { al: "AL", fethet: "FETHET", "burc-yik": "BURCU YIK", kusat: "KUŞAT", burc: "BURÇ DİK" };

export type MapTeam = { base: string; deep: string };

const NEUTRAL = "var(--color-cream-dim)";
const INK = "var(--color-ink-950)";

export function MapScene({
  state,
  teams,
  pickable,
  onPick,
  reducedMotion,
  className = "",
  coachRegion = null,
}: {
  /** Öğretici: elin gösterdiği bölge (ilk hamlelerde). */
  coachRegion?: number | null;
  /** Haritanın sahne içindeki yeri (üst skor çubuğu ve alt şerit için boşluk). */
  className?: string;
  state: Pick<RegionState, "owner" | "fort" | "walls" | "homes" | "moves" | "phase" | "winner" | "endReason" | "teams">;
  teams: [MapTeam, MapTeam];
  /** Oyuncunun şu an dokunabileceği bölgeler (hamle sırası ondaysa). */
  pickable: readonly { region: number; kind: MoveKind }[];
  onPick: (region: number) => void;
  reducedMotion: boolean;
}) {
  const last: Move | undefined = state.moves[state.moves.length - 1];
  const marching = last && (state.phase === "march" || state.phase === "finished") ? last : null;
  const fallen = state.phase === "finished" && state.endReason === "kale" ? (state.walls[0] === 0 ? 0 : 1) : null;
  const fill = (r: number) => (state.owner[r] === null ? NEUTRAL : teams[state.owner[r]!].base);
  const t = reducedMotion ? 0.01 : 1;

  return (
    <div className="absolute inset-0 bg-[radial-gradient(120%_90%_at_50%_30%,var(--color-ink-700),var(--color-ink-950))]">
      <svg
        viewBox={`${MAP_VIEW.x} ${MAP_VIEW.y} ${MAP_VIEW.w} ${MAP_VIEW.h}`}
        preserveAspectRatio="xMidYMid meet"
        className={`absolute inset-0 h-full w-full ${className}`}
        role="img"
        aria-label="Türkiye haritası: yedi bölge"
      >
        <defs>
          {REGIONS.map((r) => (
            <path key={r.id} id={`bolge-${r.id}`} d={REGION_PATHS[r.id]} />
          ))}
        </defs>

        {/* Deniz: sakin dalga çizgileri */}
        <g stroke="var(--color-ink-600)" strokeWidth={2.5} strokeLinecap="round" fill="none" opacity={0.5}>
          {[
            [70, 180],
            [300, 170],
            [640, 160],
            [930, 190],
            [90, 520],
            [250, 575],
            [560, 580],
            [900, 560],
            [60, 340],
          ].map(([x, y], i) => (
            <path key={i} d={`M${x} ${y} q9 -8 18 0 t18 0 t18 0`} />
          ))}
        </g>

        {/* Gölge ve kıyı çizgisi */}
        <g transform="translate(0 7)" opacity={0.55}>
          {REGIONS.map((r) => (
            <use key={r.id} href={`#bolge-${r.id}`} fill={INK} stroke={INK} strokeWidth={6} strokeLinejoin="round" />
          ))}
        </g>

        {/* Bölgeler: önce koyu çerçeve, üstüne dolgu (il sınırları görünmez, bölge sınırları kalır) */}
        {REGIONS.map((r, i) => (
          <g key={r.id}>
            <use href={`#bolge-${r.id}`} fill={INK} stroke={INK} strokeWidth={5} strokeLinejoin="round" />
            <use href={`#bolge-${r.id}`} strokeWidth={1.6} strokeLinejoin="round" style={{ fill: fill(i), stroke: fill(i), transition: `fill ${0.7 * t}s var(--ease-out), stroke ${0.7 * t}s var(--ease-out)` }} />
          </g>
        ))}

        {/* Seçilebilir bölgeler */}
        {pickable.map(({ region, kind }) => {
          const r = REGIONS[region];
          return (
            <g key={r.id} role="button" tabIndex={0} aria-label={`${r.name}: ${ACTION[kind].toLocaleLowerCase("tr")}`} className="cursor-pointer outline-none" onClick={() => onPick(region)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onPick(region)}>
              <use href={`#bolge-${r.id}`} fill="var(--color-cream)" stroke="none" className={reducedMotion ? "opacity-25" : "animate-pulse opacity-30"} />
              <use href={`#bolge-${r.id}`} fill="none" stroke="var(--color-cream)" strokeWidth={4} strokeDasharray="10 8" strokeLinejoin="round" />
            </g>
          );
        })}

        {/* Etiketler, kaleler, burçlar */}
        {REGIONS.map((r, i) => {
          const [x, y] = ANCHOR[r.id];
          const homeOf: 0 | 1 | null = i === state.homes[0] ? 0 : i === state.homes[1] ? 1 : null;
          const pick = pickable.find((p) => p.region === i);
          return (
            <g key={r.id} pointerEvents="none">
              {homeOf !== null && (
                <motion.g
                  initial={false}
                  animate={fallen === homeOf ? { rotate: x < 500 ? -24 : 24, y: 26, opacity: 0.35 } : marching?.kind === "kusat" && marching.region === i ? { x: [0, -5, 5, -3, 3, 0] } : { x: 0, rotate: 0, y: 0, opacity: 1 }}
                  transition={{ duration: (fallen === homeOf ? 1.1 : 0.5) * t, delay: fallen === homeOf || marching?.kind === "kusat" ? 0.75 * t : 0 }}
                  style={{ transformOrigin: `${x}px ${y}px` }}
                >
                  <Castle x={x} y={y - 34} team={teams[homeOf]} walls={state.walls[homeOf]} />
                </motion.g>
              )}
              <AnimatePresence>
                {state.fort[i] && (
                  <motion.g key="burc" initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.3, opacity: 0, y: 14 }} transition={{ type: "spring", stiffness: 420, damping: 18, delay: 0.7 * t }} style={{ transformOrigin: `${x}px ${y - 30}px` }}>
                    <Fort x={x} y={y - 30} team={teams[state.owner[i] ?? 0]} />
                  </motion.g>
                )}
              </AnimatePresence>
              <text x={x} y={y + 6} textAnchor="middle" fontSize={21} fontWeight={800} fill={INK} stroke="var(--color-cream)" strokeOpacity={0.5} strokeWidth={3.5} paintOrder="stroke" style={{ letterSpacing: "0.02em" }}>
                {SHORT[r.id] ?? r.name}
              </text>
              {pick && (
                <g>
                  <rect x={x - 52} y={y + 14} width={104} height={24} rx={12} fill={INK} />
                  <text x={x} y={y + 31} textAnchor="middle" fontSize={14} fontWeight={800} fill="var(--color-cream)" style={{ letterSpacing: "0.08em" }}>
                    {ACTION[pick.kind]}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Öğretici: dokunulacak bölgeyi gösteren el */}
        {coachRegion !== null && (
          <motion.g pointerEvents="none" animate={reducedMotion ? {} : { y: [0, -12, 0], scale: [1, 0.9, 1] }} transition={{ duration: 1.1, repeat: Infinity, ease: "easeInOut" }} style={{ transformOrigin: `${ANCHOR[REGIONS[coachRegion].id][0]}px ${ANCHOR[REGIONS[coachRegion].id][1]}px` }}>
            <Pointer x={ANCHOR[REGIONS[coachRegion].id][0] - 10} y={ANCHOR[REGIONS[coachRegion].id][1] + 34} width={58} height={58} fill="var(--color-cream)" color="var(--color-ink-950)" strokeWidth={1.6} />
          </motion.g>
        )}

        {/* Hamle: ordunun yürüdüğü ok ve hedefte açılan halka */}
        <AnimatePresence>
          {marching && (
            <motion.g key={`hamle-${state.moves.length}`} pointerEvents="none" exit={{ opacity: 0 }} transition={{ duration: 0.3 * t }}>
              <March move={marching} team={teams[marching.side]} t={t} title={fallen !== null ? "Kale düştü!" : MOVE_TEXT[marching.kind].title} />
            </motion.g>
          )}
        </AnimatePresence>
      </svg>
    </div>
  );
}

function March({ move, team, t, title }: { move: Move; team: MapTeam; t: number; title: string }) {
  const [x1, y1] = ANCHOR[REGIONS[move.from].id];
  const [x2, y2] = ANCHOR[REGIONS[move.region].id];
  const same = move.from === move.region;
  // Yay: iki bölgenin ortasından yukarı doğru hafif kavis.
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2 - Math.hypot(x2 - x1, y2 - y1) * 0.22;
  const d = `M${x1} ${y1 - 12} Q${mx} ${my} ${x2} ${y2 - 12}`;
  return (
    <>
      {!same && (
        <>
          <motion.path d={d} fill="none" stroke={INK} strokeWidth={11} strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.7 * t, ease: "easeOut" }} />
          <motion.path d={d} fill="none" stroke={team.base} strokeWidth={6} strokeLinecap="round" strokeDasharray="2 12" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.7 * t, ease: "easeOut" }} />
        </>
      )}
      {[0, 0.18].map((delay) => (
        <motion.circle
          key={delay}
          cx={x2}
          cy={y2 - 12}
          fill="none"
          stroke="var(--color-cream)"
          strokeWidth={5}
          initial={{ r: 6, opacity: 0 }}
          animate={{ r: [6, 62], opacity: [0.95, 0] }}
          transition={{ duration: 0.8 * t, delay: (same ? 0.1 : 0.7) * t + delay * t, ease: "easeOut" }}
        />
      ))}
      <motion.g initial={{ opacity: 0, y: 12, scale: 0.7 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: "spring", stiffness: 380, damping: 20, delay: (same ? 0.2 : 0.8) * t }} style={{ transformOrigin: `${x2}px ${y2 - 74}px` }}>
        <rect x={x2 - 96} y={y2 - 92} width={192} height={36} rx={18} fill={INK} stroke={team.base} strokeWidth={3} />
        <text x={x2} y={y2 - 67} textAnchor="middle" fontSize={20} fontWeight={800} fill={team.base}>
          {title}
        </text>
      </motion.g>
    </>
  );
}

/** Kale: üç burçlu sur; sağlam surlar takım renginde, yıkılanlar soluk. */
function Castle({ x, y, team, walls }: { x: number; y: number; team: MapTeam; walls: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse cx={0} cy={21} rx={38} ry={7} fill={INK} opacity={0.35} />
      {[-1, 0, 1].map((k, i) => {
        const up = i < walls;
        const h = k === 0 ? 40 : 30;
        return (
          <g key={k} transform={`translate(${k * 22} 0)`} opacity={up ? 1 : 0.28}>
            <path d={`M-10 20 V${20 - h} h5 v5 h3 v-5 h4 v5 h3 v-5 h5 V20 Z`} fill={up ? "var(--color-cream)" : "var(--color-ink-400)"} stroke={INK} strokeWidth={3} strokeLinejoin="round" />
            <rect x={-3} y={20 - h + 14} width={6} height={9} rx={3} fill={INK} />
          </g>
        );
      })}
      <path d="M-5 20 v-11 a5 5 0 0 1 10 0 v11 Z" fill={INK} />
      <path d={`M0 -20 v-22 l17 7 l-17 7`} fill={team.deep} stroke={INK} strokeWidth={2.5} strokeLinejoin="round" />
    </g>
  );
}

/** Burç: tek kule ve kalkan. */
function Fort({ x, y, team }: { x: number; y: number; team: MapTeam }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <path d="M-11 14 V-12 h5 v5 h4 v-5 h4 v5 h4 v-5 h5 V14 Z" fill={team.deep} stroke={INK} strokeWidth={3} strokeLinejoin="round" />
      <path d="M0 -4 l7 3 v5 c0 4 -3 7 -7 9 c-4 -2 -7 -5 -7 -9 v-5 Z" fill="var(--color-cream)" stroke={INK} strokeWidth={2} strokeLinejoin="round" />
    </g>
  );
}
