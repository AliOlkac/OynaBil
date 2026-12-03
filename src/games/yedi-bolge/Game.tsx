"use client";

import { useStageGuard } from "@/games/shared/guard";
import confetti from "canvas-confetti";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight, Check, Flag, Hand, Pause, Play, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AutoAdvance } from "@/components/game/AutoAdvance";
import { DuelQuestion } from "@/components/game/DuelQuestion";
import { GameIntro } from "@/components/game/GameIntro";
import { ReportDialog } from "@/components/game/ReportDialog";
import { Results } from "@/components/game/Results";
import { TimerRing } from "@/components/game/TimerRing";
import { Button } from "@/components/ui/Button";
import { TeamEmblem } from "@/components/ui/TeamEmblem";
import { findUnit } from "@/core/repository";
import { cssColor } from "@/lib/color";
import { clock, usePersistentReducer, useNow } from "@/lib/hooks";
import { memoryScope, useRememberAsked } from "@/lib/memory";
import { dur, ease, spring } from "@/lib/motion";
import { sfx } from "@/lib/sound";
import { yediBolge } from "../registry";
import { optionOrder } from "../shared/duel";
import { useCoach } from "../shared/coach";
import { BOT_SIDE, botRng, isLive, recordMove, rivalMove, useBotAction, useLiveNext, useSolo } from "../shared/solo";
import { TEAM_STYLES } from "../teams";
import type { GameProps, Team } from "../types";
import {
  autoMove,
  createRegions,
  MOVE_LOCK_MS,
  MOVE_MS,
  MOVE_TEXT,
  regionCount,
  regionReducer,
  REGIONS,
  targets,
  WALLS,
  type Move,
  type RegionAction,
  type RegionSettings,
  type RegionState,
} from "./logic";
import { MapScene, type MapTeam } from "./MapScene";

/** Hamlenin gösterisi ve açıklaması okunduktan sonra sıradaki soruya kendiliğinden geçilir. */
const AFTER_MOVE_MS = 5_000;
const AFTER_MISS_MS = 7_000;
/** Kalenin düşüşü ya da son hamle bu kadar izlenir, sonra "Sonuçlar" düğmesi gelir. */
const FINALE_MS = 2_400;

/** Yeniden yüklenen oyunda süre kendiliğinden akmasın. */
function hydrate(s: RegionState): RegionState {
  if (s.phase === "question" && s.deadline !== null) return { ...s, deadline: null, remaining: Math.max(1000, s.deadline - Date.now()) };
  return s;
}

export default function YediBolge({ config, deck, onRestart, solo }: GameProps) {
  const settings = config.settings as unknown as RegionSettings;
  const teams = config.teams.slice(0, 2) as [Team, Team];
  const reducer = useMemo(() => regionReducer(deck), [deck]);
  const [s, dispatch] = usePersistentReducer<RegionState, RegionAction>(config.sessionId, reducer, () => createRegions(teams, settings, config.seed), hydrate);
  const reducedMotion = Boolean(useReducedMotion());
  const [showResults, setShowResults] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [finaleDone, setFinaleDone] = useState(false);

  const q = deck[s.current];
  useRememberAsked(memoryScope(config.subjectId, config.grade, config.section), [s.phase !== "ready" ? q?.id : undefined]);
  const moving = s.phase === "move" && s.moveStart !== null && s.mover !== null;
  const ticking = (s.phase === "question" && s.deadline !== null) || moving;
  const now = useNow(ticking, 200);
  const paused = s.phase === "question" && s.deadline === null && s.remaining !== null;
  // Telefonda (tek oyunculu) süre duraklatılamaz; yeniden açılan maçta süre kendiliğinden sürer.
  useEffect(() => {
    if (solo && paused) dispatch({ type: "resume", now: clock() });
  }, [solo, paused, dispatch]);
  const remaining = s.deadline !== null ? Math.max(0, s.deadline - now) : (s.remaining ?? settings.seconds * 1000);

  // Tek oyunculu modda sağdaki takımı bilgisayar ya da gerçek rakip oynar.
  const botTurn = Boolean(solo) && s.mover === BOT_SIDE;
  const duel = useSolo(solo, {
    seed: config.seed,
    ready: s.phase === "ready",
    start: () => dispatch({ type: "start", now: clock() }),
    done: s.phase === "finished" && showResults,
    result: () => ({ winner: s.winner === null || s.winner === "draw" ? "draw" : s.winner === teams[0].id ? 0 : 1, score: [regionCount(s, 0), regionCount(s, 1)], log: s.log, deck }),
    asking: s.phase === "question" && !paused && s.duel.winner === null && !s.duel.locked[BOT_SIDE],
    openedAt: s.phase === "question" && s.deadline !== null ? s.deadline - settings.seconds * 1000 : null,
    questionKey: String(s.asked),
    question: q,
    answer: (option) => dispatch({ type: "answer", side: BOT_SIDE, option, now: clock() }),
    deadline: s.phase === "question" ? s.deadline : null,
    // Canlı maçta süre iki tarafta da dolunca biter; rakibin süresi bu telefondakinden önce dolmuş olabilir.
    timeout: () => dispatch({ type: "timeout", now: Math.max(clock(), s.deadline ?? 0) }),
  });

  useEffect(() => {
    if (s.phase === "question" && s.deadline !== null && !isLive(solo) && now >= s.deadline) dispatch({ type: "timeout", now: clock() });
  }, [s.phase, s.deadline, now, dispatch, solo]);

  // Rakibin hamlesi: gerçek rakipte kendi seçtiği bölge (bu haritada geçerliyse), yoksa bilgisayarın seçimi.
  const rivalPick = rivalMove(solo, `hamle:${s.asked}`);
  const botPlan = useMemo(() => {
    if (!botTurn || !moving) return null;
    const open = targets(s, BOT_SIDE);
    const recorded = rivalPick && open.find((t) => t.region === rivalPick.v[0]);
    if (recorded && rivalPick) return { region: recorded.region, after: Math.max(MOVE_LOCK_MS, rivalPick.t) };
    if (isLive(solo)) return null;
    const rng = botRng(config.seed, `hamle:${s.asked}`);
    const best = autoMove(s, BOT_SIDE);
    // Bilgisayar çoğunlukla en iyi hamleyi yapar, ara sıra başka bir bölge seçer.
    const region = rng() < 0.25 + 0.6 * solo!.bot.skill ? best.region : open[Math.floor(rng() * open.length)].region;
    return { region, after: 1700 + rng() * 1800 };
  }, [botTurn, moving, s, rivalPick, solo, config.seed]);
  useBotAction(botPlan !== null, `hamle:${s.asked}${isLive(solo) ? ":canli" : ""}`, { at: (s.moveStart ?? 0) + (botPlan?.after ?? 0) }, () => {
    if (botPlan && s.moveStart !== null) dispatch({ type: "move", side: BOT_SIDE, region: botPlan.region, now: s.moveStart + botPlan.after });
  });

  // Oyuncunun hamlesi: haritada bir bölgeye dokunur (tahtada hamle sırası kimdeyse o takım).
  const armed = moving && !botTurn && now - s.moveStart! >= MOVE_LOCK_MS;
  // Öğretici: telefonda ilk hamlelerde el, dokunulacak bölgeyi gösterir.
  const coach = useCoach("yedi-bolge-hamle", Boolean(solo) && armed);
  const pick = useCallback(
    (region: number) => {
      if (s.phase !== "move" || s.mover === null || s.moveStart === null || (solo && s.mover === BOT_SIDE)) return;
      const at = clock();
      if (at - s.moveStart < MOVE_LOCK_MS || !targets(s, s.mover).some((t) => t.region === region)) return;
      coach.done();
      recordMove(solo, `hamle:${s.asked}`, at - s.moveStart, [region]);
      sfx.tap();
      dispatch({ type: "move", side: s.mover, region, now: at });
    },
    [s, solo, dispatch, coach],
  );
  // Süre dolunca en iyi hamle kendiliğinden yapılır (rakibin süresini rakibin telefonu izler).
  useEffect(() => {
    if (!moving || botTurn || s.moveStart === null || s.mover === null) return;
    if (now >= s.moveStart + MOVE_MS) pick(autoMove(s, s.mover).region);
  }, [moving, botTurn, now, s, pick]);

  // Sesler: cevap, hamle ve bitiş.
  const lockedCount = s.duel.locked.filter(Boolean).length;
  const lastLocked = useRef(lockedCount);
  const lastOutcome = useRef(s.outcome);
  useEffect(() => {
    if (lockedCount > lastLocked.current) sfx.wrong();
    lastLocked.current = lockedCount;
  }, [lockedCount]);
  useEffect(() => {
    if (s.outcome === lastOutcome.current) return;
    lastOutcome.current = s.outcome;
    if (s.outcome === "correct") sfx.correct();
    else if (s.outcome === "timeout") sfx.wrong();
  }, [s.outcome]);
  const heard = useRef(s.moves.length);
  useEffect(() => {
    if (s.moves.length <= heard.current) return;
    heard.current = s.moves.length;
    const move = s.moves[s.moves.length - 1];
    const fell = s.phase === "finished" && s.endReason === "kale";
    if (move.kind !== "burc") sfx.launch();
    const id = window.setTimeout(
      () => {
        if (move.kind === "burc") sfx.thud();
        else if (move.kind === "kusat") (fell ? sfx.collapse : () => sfx.hit(30))();
        else if (move.kind === "burc-yik") sfx.hit(18);
        else sfx.cheer();
      },
      move.kind === "burc" ? 150 : 720,
    );
    return () => window.clearTimeout(id);
  }, [s.moves, s.phase, s.endReason]);
  // Telefonda maç bitince sonuç ekranı kendiliğinden gelir (düğmeye basılmasa da).
  useStageGuard(Boolean(solo) && s.phase === "finished" && finaleDone && !showResults, "sonuc", () => setShowResults(true), 3500);
  useEffect(() => {
    if (s.phase !== "finished") return;
    const id = window.setTimeout(
      () => {
        setFinaleDone(true);
        if (s.winner && s.winner !== "draw") {
          sfx.win();
          const style = TEAM_STYLES[teams.find((t) => t.id === s.winner)!.color];
          confetti({ particleCount: 120, spread: 100, startVelocity: 44, origin: { x: 0.5, y: 0.35 }, colors: [style.base, "var(--color-cream)", style.deep].map(cssColor), disableForReducedMotion: true });
        }
      },
      s.moves.length > 0 ? FINALE_MS : 400,
    );
    return () => window.clearTimeout(id);
    // Yalnızca oyun bittiğinde çalışır.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.phase]);

  const next = useCallback(() => dispatch({ type: "next", now: clock() }), [dispatch]);
  // Canlı maçta sıradaki soruya iki oyuncu da geçmek isteyince geçilir: soru iki telefonda birlikte açılır.
  const advance = useLiveNext(solo, String(s.asked), next);

  if (s.phase === "ready") {
    if (solo) return null;
    return (
      <GameIntro
        game={yediBolge}
        teams={teams}
        questionInfo={`${settings.questions} soru${settings.seconds ? `, soru başına ${settings.seconds} saniye` : ""}. İki takıma aynı soru sorulur; ilk bilen takım haritada hamle yapar.`}
        onStart={() => {
          sfx.go();
          dispatch({ type: "start", now: clock() });
        }}
      />
    );
  }

  if (s.phase === "finished" && showResults) {
    if (solo) return null;
    return (
      <Results
        standings={([0, 1] as const)
          .map((i) => {
            const right = s.log.filter((l) => l.teamId === teams[i].id && l.correct).length;
            return { team: teams[i], score: regionCount(s, i), detail: `${right} doğru, ${s.walls[i]} sur` };
          })
          .sort((a, b) => (s.winner === b.team.id ? 1 : s.winner === a.team.id ? -1 : b.score - a.score))}
        scoreLabel="bölge"
        winnerId={s.winner}
        log={s.log}
        deck={deck}
        onRestart={onRestart}
        setupHref={`/kurulum?oyun=${config.gameId}`}
        seenScope={memoryScope(config.subjectId, config.grade, config.section)}
      />
    );
  }

  const expanded = s.phase === "move" || s.phase === "march" || s.phase === "finished";
  const mapTeams = teams.map((t) => ({ base: TEAM_STYLES[t.color].base, deep: TEAM_STYLES[t.color].deep })) as [MapTeam, MapTeam];
  const winnerTeam = s.winner && s.winner !== "draw" ? teams.find((t) => t.id === s.winner)! : null;
  const mover = s.mover !== null ? teams[s.mover] : null;
  const lastMove: Move | undefined = s.moves[s.moves.length - 1];
  const moveLeft = moving ? Math.max(0, Math.ceil((s.moveStart! + MOVE_MS - now) / 1000)) : 0;
  const explanation = q && (
    <p className="min-w-0 flex-1 basis-72 text-lg leading-snug text-cream-dim sm:text-xl">
      <span className="font-semibold text-zumrut">
        <Check className="mr-1 inline size-5" strokeWidth={3} />
        {q.options[q.correctIndex]}.
      </span>{" "}
      {q.explanation}
    </p>
  );

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        className={`stage-scene relative mx-3 min-h-[12rem] shrink-0 overflow-hidden rounded-xl bg-ink-950 shadow-[var(--surface-light)] sm:mx-6 ${expanded ? "h-[calc(100%-15rem)] sm:h-[calc(100%-9rem)]" : "h-[34%] sm:h-[46%]"}`}
        style={{ transition: `height var(--dur-scene) var(--ease-out)` }}
      >
        <MapScene state={s} teams={mapTeams} pickable={armed && s.mover !== null ? targets(s, s.mover) : []} onPick={pick} coachRegion={coach.show && s.mover !== null ? autoMove(s, s.mover).region : null} reducedMotion={reducedMotion} className="pt-12 pb-1 sm:pt-16 yatay:pt-9 yatay:pb-14" />
        <ScoreBar teams={teams} state={s} label={`Soru ${s.asked}/${settings.questions}`} />
        <AnimatePresence>
          {s.phase === "finished" && finaleDone && (
            <motion.div key="winner" className="pointer-events-none absolute inset-x-3 top-[18%] flex justify-center" initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} transition={spring.celebrate}>
              <p className="flex items-center gap-3 rounded-2xl bg-ink-950/85 px-5 py-3 text-center text-2xl font-bold sm:gap-4 sm:px-8 sm:text-5xl" style={{ color: winnerTeam ? TEAM_STYLES[winnerTeam.color].base : "var(--color-cream)" }}>
                {winnerTeam && <TeamEmblem color={winnerTeam.color} className="size-8 shrink-0 sm:size-14" />}
                {winnerTeam ? (s.endReason === "kale" ? `${winnerTeam.name} kaleyi düşürdü!` : `${winnerTeam.name} kazandı!`) : "Berabere!"}
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="stage-panel relative min-h-0 flex-1 overflow-y-auto">
        <AnimatePresence mode="wait" initial={false}>
          {(s.phase === "question" || s.phase === "reveal") && q && (
            <motion.div key={`q-${s.asked}`} className="stage-question flex min-h-full flex-col sm:h-full" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }} transition={{ duration: dur.base, ease }}>
              <DuelQuestion
                question={q}
                teams={teams}
                duel={s.duel}
                orders={[optionOrder(q.id, s.seed, 0, q.options.length), optionOrder(q.id, s.seed, 1, q.options.length)]}
                revealed={s.phase === "reveal"}
                only={solo ? 0 : undefined}
                disabled={paused}
                pending={duel.pending}
                onAnswer={(side, option) => {
                  const apply = () => dispatch({ type: "answer", side, option, now: clock() });
                  if (side === 0) duel.answer(option, apply);
                  else apply();
                }}
                meta={
                  <div className="flex flex-wrap items-center gap-3 text-lg text-ink-300">
                    <span className="tabular font-semibold text-cream">{`Soru ${s.asked}/${settings.questions}`}</span>
                    {findUnit(q.unit) && <span className="truncate">{findUnit(q.unit)!.title}</span>}
                    {s.phase === "question" && <span className="hidden text-base lg:inline">İlk bilen takım haritada hamle yapar; yanlış cevap veren bekler.</span>}
                  </div>
                }
                timer={
                  settings.seconds > 0 &&
                  s.phase === "question" && (
                    <button
                      type="button"
                      onClick={() => !solo && dispatch({ type: paused ? "resume" : "pause", now: clock() })}
                      className="group relative shrink-0 rounded-full"
                      aria-label={paused ? "Süreyi devam ettir" : "Süreyi duraklat"}
                    >
                      <TimerRing remainingMs={remaining} totalMs={settings.seconds * 1000} paused={paused} className="size-20 text-base sm:size-24" />
                      <span className={`absolute -bottom-2 left-1/2 -translate-x-1/2 items-center gap-1 rounded-full bg-ink-800 px-2.5 py-0.5 text-xs font-semibold text-ink-300 ${solo ? "hidden" : "flex"}`}>
                        {paused ? <Play className="size-3 fill-current" /> : <Pause className="size-3 fill-current" />}
                        {paused ? "Devam" : "Duraklat"}
                      </span>
                    </button>
                  )
                }
              />
              {s.phase === "reveal" && (
                <div className="flex flex-wrap items-center gap-3 px-3 pb-3 sm:flex-nowrap sm:gap-5 sm:px-8">
                  <p className="flex shrink-0 items-center gap-2 text-xl font-bold text-mercan">
                    <X className="size-6" strokeWidth={3} /> {s.outcome === "timeout" ? "Süre doldu!" : "İki takım da bilemedi."}
                  </p>
                  <p className="min-w-0 flex-1 basis-72 text-lg leading-snug text-cream-dim">{q.explanation}</p>
                  <ReportButton onClick={() => setReporting(true)} />
                  <AutoAdvance key={`miss-${s.asked}`} duration={AFTER_MISS_MS} onDone={advance.go} live={isLive(solo)} waiting={advance.waiting} label={s.asked >= settings.questions ? "Sonuç" : "Sıradaki soru"} />
                </div>
              )}
            </motion.div>
          )}

          {s.phase === "move" && mover && (
            <motion.section key={`move-${s.asked}`} className="stage-strip flex min-h-full flex-wrap items-center gap-3 px-4 py-3 sm:flex-nowrap sm:gap-6 sm:px-8" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }} transition={{ duration: dur.base, ease }}>
              <TurnBadge team={mover} label="Hamle sırası" />
              {!botTurn && (
                <p className={`tabular grid size-14 shrink-0 place-items-center rounded-full text-3xl font-bold ${moveLeft <= 3 ? "bg-mercan text-ink-950" : "bg-ink-950 text-cream"}`} aria-label={`${moveLeft} saniye`}>
                  {moveLeft}
                </p>
              )}
              <div className="min-w-[14rem] flex-1">
                <p className="flex items-center gap-2 text-lg font-bold sm:text-2xl">
                  {armed && <Hand className="size-7 shrink-0 text-kehribar" />}
                  {botTurn ? "Rakip hamlesini düşünüyor…" : "Haritada parlayan bir bölgeye dokun!"}
                </p>
                <p className="mt-0.5 text-base text-ink-300 sm:text-lg yatay:hidden">Sahipsiz bölgeyi al, rakip bölgeyi fethet, kendi bölgene burç dik ya da rakip kaleyi kuşat.</p>
              </div>
            </motion.section>
          )}

          {(s.phase === "march" || (s.phase === "finished" && lastMove)) && lastMove && (
            <motion.section key={`march-${s.moves.length}`} className="stage-strip flex min-h-full flex-wrap items-center gap-3 px-4 py-3 sm:flex-nowrap sm:gap-6 sm:px-8" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }} transition={{ duration: dur.base, ease }}>
              <MoveBadge move={lastMove} team={teams[lastMove.side]} rival={teams[lastMove.side === 0 ? 1 : 0]} fell={s.endReason === "kale"} />
              {explanation}
              {s.phase === "march" && (
                <>
                  <ReportButton onClick={() => setReporting(true)} />
                  <AutoAdvance key={`move-${s.moves.length}`} duration={AFTER_MOVE_MS} onDone={advance.go} live={isLive(solo)} waiting={advance.waiting} label={s.asked >= settings.questions ? "Sonuç" : "Sıradaki soru"} />
                </>
              )}
              {s.phase === "finished" && finaleDone && (
                <Button variant="primary" size="xl" icon={<ArrowRight className="size-7" />} iconAfter onClick={() => setShowResults(true)} autoFocus>
                  Sonuçlar
                </Button>
              )}
            </motion.section>
          )}

          {s.phase === "finished" && !lastMove && (
            <motion.section key="end" className="stage-strip flex min-h-full flex-wrap items-center justify-center gap-4 px-4 py-3 sm:gap-6 sm:px-8" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: dur.base, ease }}>
              <p className="text-xl text-ink-300 sm:text-2xl">Sorular bitti, kimse hamle yapamadı.</p>
              {finaleDone && (
                <Button variant="primary" size="xl" icon={<ArrowRight className="size-7" />} iconAfter onClick={() => setShowResults(true)} autoFocus>
                  Sonuçlar
                </Button>
              )}
            </motion.section>
          )}
        </AnimatePresence>
      </div>

      <AnimatePresence>{reporting && q && <ReportDialog questionId={q.id} prompt={q.prompt} onClose={() => setReporting(false)} />}</AnimatePresence>
    </div>
  );
}

/** Üst skor çubuğu: takımların bölge sayısı ve kalan surları. */
function ScoreBar({ teams, state, label }: { teams: [Team, Team]; state: RegionState; label: string }) {
  return (
    <div className="pointer-events-none absolute inset-x-2 top-2 flex items-start justify-between gap-2 sm:inset-x-4 sm:top-3 yatay:inset-x-14">
      {([0, 1] as const).map((i) => {
        const style = TEAM_STYLES[teams[i].color];
        return (
          <div key={i} className={`flex min-w-0 items-center gap-2 rounded-full bg-ink-950/85 py-1 pr-3 pl-1.5 sm:gap-3 sm:py-1.5 sm:pr-5 ${i === 1 ? "order-3 flex-row-reverse pr-1.5 pl-3 sm:pr-2 sm:pl-5" : ""}`}>
            <TeamEmblem color={teams[i].color} className="size-7 shrink-0 sm:size-9" />
            <span className="hidden min-w-0 truncate text-lg font-bold sm:block" style={{ color: style.base }}>
              {teams[i].name}
            </span>
            <span className="tabular text-2xl leading-none font-bold sm:text-3xl" style={{ color: style.base }} aria-label={`${regionCount(state, i)} bölge`}>
              {regionCount(state, i)}
            </span>
            <span className="flex gap-0.5" aria-label={`${state.walls[i]} sur`}>
              {Array.from({ length: WALLS }, (_, k) => (
                <span key={k} className="h-4 w-2 rounded-sm sm:h-5 sm:w-2.5" style={{ background: k < state.walls[i] ? style.base : "var(--color-ink-700)" }} />
              ))}
            </span>
          </div>
        );
      })}
      <p className="order-2 rounded-full bg-ink-950/85 px-3 py-1 text-sm font-semibold tracking-wide text-ink-300 sm:text-base">{label}</p>
    </div>
  );
}

function TurnBadge({ team, label }: { team: Team; label: string }) {
  const style = TEAM_STYLES[team.color];
  return (
    <div className="flex shrink-0 items-center gap-3 rounded-lg py-2 pr-5 pl-3" style={{ background: style.soft }}>
      <TeamEmblem color={team.color} className="size-9" />
      <div className="leading-tight">
        <p className="text-sm font-semibold text-ink-300">{label}</p>
        <p className="text-2xl font-bold" style={{ color: style.base }}>
          {team.name}
        </p>
      </div>
    </div>
  );
}

function MoveBadge({ move, team, rival, fell }: { move: Move; team: Team; rival: Team; fell: boolean }) {
  const region = REGIONS[move.region].name;
  const detail =
    move.kind === "kusat"
      ? fell
        ? `${team.name}, ${rival.name} kalesinin son surunu da yıktı.`
        : `${team.name}, ${rival.name} kalesinin bir surunu yıktı.`
      : move.kind === "burc-yik"
        ? `${team.name}, ${region} burcunu yıktı.`
        : move.kind === "burc"
          ? `${team.name}, ${region} bölgesine burç dikti.`
          : `${team.name}, ${region} bölgesini ${MOVE_TEXT[move.kind].verb}.`;
  return (
    <motion.div className="flex shrink-0 items-center gap-3 rounded-xl py-2 pr-6 pl-4 text-ink-950" style={{ background: TEAM_STYLES[team.color].base }} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={spring.celebrate}>
      <span className="leading-tight">
        <span className="block text-3xl font-bold sm:text-4xl">{fell ? "Kale düştü!" : MOVE_TEXT[move.kind].title}</span>
        <span className="block text-base font-semibold opacity-80">{detail}</span>
      </span>
    </motion.div>
  );
}

function ReportButton({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="quiet" size="lg" className="!px-4" icon={<Flag className="size-5" />} onClick={onClick} aria-label="Bu soruda hata bildir">
      <span className="hidden xl:inline">Hata bildir</span>
    </Button>
  );
}
