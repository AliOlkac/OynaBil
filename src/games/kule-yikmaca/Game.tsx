"use client";

import { Coach, useCoach } from "../shared/coach";
import { BOT_SIDE, isLive, moveValue, recordMove, rivalMove, useBotAction, useLiveNext, useSolo } from "../shared/solo";
import { botShot } from "./bot";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight, Check, Flag, Flame, Hand, Pause, Play, X } from "lucide-react";
import { AutoAdvance } from "@/components/game/AutoAdvance";
import { DuelQuestion } from "@/components/game/DuelQuestion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GameIntro } from "@/components/game/GameIntro";
import { ReportDialog } from "@/components/game/ReportDialog";
import { Results } from "@/components/game/Results";
import { TimerRing } from "@/components/game/TimerRing";
import { Button } from "@/components/ui/Button";
import { TeamEmblem } from "@/components/ui/TeamEmblem";
import { findUnit } from "@/core/repository";
import { clock, usePersistentReducer, useNow } from "@/lib/hooks";
import { memoryScope, useRememberAsked } from "@/lib/memory";
import { dur, ease, spring } from "@/lib/motion";
import { sfx } from "@/lib/sound";
import { kuleYikmaca } from "../registry";
import { optionOrder } from "../shared/duel";
import { TEAM_STYLES } from "../teams";
import type { GameProps, Team } from "../types";
import {
  AIM_LOCK_MS,
  ammoFor,
  clampLaunch,
  MIN_PULL,
  type Launch,
  BANDS,
  createSiege,
  damageFor,
  dealt,
  roundOf,
  shotsPerTeam,
  siegeReducer,
  totalQuestions,
  TOWER_HP,
  windOf,
  ZONE_LABEL,
  type SiegeAction,
  type SiegeSettings,
  type SiegeState,
} from "./logic";
import type { ArtTeam } from "./scene/art";
import { yOf } from "./scene/geometry";
import type { RulerSpec, SceneInput } from "./scene/SiegeScene";
import { preloadSiegeStage, SiegeStage } from "./scene3d/SiegeStage";
import { TURN_WINDOW_MS, TurnCountdown, useStageGuard } from "@/games/shared/guard";

/** İsabetten sonra sıradaki soruya kendiliğinden geçiş; açıklama okunur. */
const AFTER_SHOT_MS = 5_000;
/** İki takım da bilemediğinde açıklama daha uzun kalır. */
const AFTER_MISS_MS = 7_000;

/**
 * Yeniden yüklenen oyunda soru süresi kendiliğinden akmaz; öğretmen "Devam" der.
 * Sıralı turların olduğu eski sürümden kalmış bir kayıt yeni oyunla değiştirilir.
 */
function hydrate(s: SiegeState, fresh: () => SiegeState): SiegeState {
  if (!s.duel || !Array.isArray(s.misfireAt)) return fresh();
  if (s.phase === "question" && s.deadline !== null) return { ...s, deadline: null, remaining: Math.max(1000, s.deadline - Date.now()) };
  return s;
}

export default function KuleYikmaca({ config, deck, onRestart, solo }: GameProps) {
  const settings = config.settings as unknown as SiegeSettings;
  const teams = config.teams.slice(0, 2) as [Team, Team];
  const reducer = useMemo(() => siegeReducer(deck), [deck]);
  const fresh = () => createSiege(teams, settings, config.seed);
  const [s, dispatch] = usePersistentReducer<SiegeState, SiegeAction>(config.sessionId, reducer, fresh, (saved) => hydrate(saved, fresh));
  const reducedMotion = Boolean(useReducedMotion());

  // Sahne isabet anını bildirene kadar hasar çubuklara yansımaz.
  const [impacted, setImpacted] = useState(s.shots.length);
  const [finaleDone, setFinaleDone] = useState(false);
  const [showResults, setShowResults] = useState(() => s.phase === "finished");
  const [reporting, setReporting] = useState(false);

  const q = deck[s.current];
  // Soru ekrana gelir gelmez hafızaya yazılır: oyun yarıda kalsa da bir sonraki destede sona bırakılır.
  useRememberAsked(memoryScope(config.subjectId, config.grade, config.section), [s.phase !== "ready" ? q?.id : undefined]);
  const aiming = s.phase === "aim" && s.aimStart !== null;
  const ticking = (s.phase === "question" && s.deadline !== null) || aiming;
  const now = useNow(ticking, aiming ? 100 : 200);
  const paused = s.phase === "question" && s.deadline === null && s.remaining !== null;
  // Telefonda (tek oyunculu) süre duraklatılamaz; yeniden açılan maçta süre kendiliğinden sürer.
  useEffect(() => {
    if (solo && paused) dispatch({ type: "resume", now: clock() });
  }, [solo, paused, dispatch]);
  const remaining = s.deadline !== null ? Math.max(0, s.deadline - now) : (s.remaining ?? settings.seconds * 1000);
  // Tek oyunculu modda sağdaki takımı bilgisayar oynar.
  const botTurn = Boolean(solo) && s.shooter === BOT_SIDE;
  const armed = !botTurn && aiming && now - s.aimStart! >= AIM_LOCK_MS;
  // Oyuncu atışta: sapana parmak konabilir (kilit açılmadan bırakılırsa taş kilit açılınca gider).
  const pulling = !botTurn && aiming;
  const lastShot = s.shots[s.shots.length - 1];
  const impactShown = impacted >= s.shots.length;
  const wind = windOf(s);
  const ammo = ammoFor(q);

  const shownHp = [...s.hp] as [number, number];
  for (let i = impacted; i < s.shots.length; i++) {
    const shot = s.shots[i];
    const target = 1 - shot.side;
    shownHp[target] = Math.min(TOWER_HP, shownHp[target] + shot.damage);
  }

  useEffect(() => {
    if (s.phase === "question" && s.deadline !== null && !isLive(solo) && now >= s.deadline) dispatch({ type: "timeout", now: clock() });
  }, [s.phase, s.deadline, now, dispatch, solo]);

  // Cevap sesleri
  const lastOutcome = useRef(s.outcome);
  useEffect(() => {
    if (s.outcome === lastOutcome.current) return;
    lastOutcome.current = s.outcome;
    if (s.outcome === "correct") sfx.correct();
    else if (s.outcome === "timeout") sfx.wrong();
  }, [s.outcome]);

  // Bir takım yanlış cevap verince (öteki hâlâ cevaplayabilir) kısa bir uyarı sesi.
  const lockedCount = s.duel.locked.filter(Boolean).length;
  const lastLocked = useRef(lockedCount);
  useEffect(() => {
    if (lockedCount > lastLocked.current) sfx.wrong();
    lastLocked.current = lockedCount;
  }, [lockedCount]);

  const duel = useSolo(solo, {
    seed: config.seed,
    ready: s.phase === "ready",
    start: () => dispatch({ type: "start", now: clock() }),
    done: s.phase === "finished" && showResults,
    result: () => ({ winner: s.winner === null || s.winner === "draw" ? "draw" : s.winner === teams[0].id ? 0 : 1, score: [dealt(s, 0), dealt(s, 1)], log: s.log, deck }),
    asking: s.phase === "question" && !paused && s.duel.winner === null && !s.duel.locked[BOT_SIDE],
    openedAt: s.phase === "question" && s.deadline !== null ? s.deadline - settings.seconds * 1000 : null,
    questionKey: String(roundOf(s)),
    question: q,
    answer: (option) => dispatch({ type: "answer", side: BOT_SIDE, option, now: clock() }),
    deadline: s.phase === "question" ? s.deadline : null,
    // Canlı maçta süre iki tarafta da dolunca biter; rakibin süresi bu telefondakinden önce dolmuş olabilir.
    timeout: () => dispatch({ type: "timeout", now: Math.max(clock(), s.deadline ?? 0) }),
  });
  // Dev sapan çekilir: `pull` çekiş sürerken açı ve gücü taşır; sahne yolun başını çizer.
  const [pull, setPull] = useState<Launch | null>(null);
  // Öğretici: telefonda ilk atışlarda el, sapanı geri ve aşağı çekmeyi gösterir.
  const coach = useCoach("kule-atis", Boolean(solo) && pulling);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  // Parmağın çekiş çizgisi (sahne kutusuna göre): sapanın lastiği gibi, dokunulan yerden parmağa uzanır.
  const [band, setBand] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  // Gerçek rakipte sapanın açısı, gücü ve bırakıldığı an onun kaydından gelir.
  const stoneMove = rivalMove(solo, `tas:${roundOf(s)}`);
  const botPlan =
    botTurn && s.phase === "aim" && s.aimStart !== null
      ? stoneMove && stoneMove.v.length === 2
        ? { at: s.aimStart + stoneMove.t, launch: { angle: stoneMove.v[0], power: stoneMove.v[1] } }
        : isLive(solo)
          ? null
          : botShot(config.seed, String(roundOf(s)), solo!.bot.skill, s.aimStart, wind)
      : null;
  // Rakip ateşlemeden önce mancınığını çeker: oyuncu rakibin nişanını da görür.
  useBotAction(botPlan !== null, `cek:${roundOf(s)}`, { at: (botPlan?.at ?? 0) - 900 }, () => botPlan && setPull(botPlan.launch));
  useBotAction(botPlan !== null, `tas:${roundOf(s)}`, { at: botPlan?.at ?? 0 }, () => {
    if (!botPlan) return;
    setPull(null);
    dispatch({ type: "fire", launch: botPlan.launch, now: botPlan.at });
  });

  const fire = useCallback(
    (raw: Launch) => {
      if (!pulling || s.aimStart === null) return;
      // Rakibe giden değerle aynı duyarlılık: iki telefon aynı atışı görür.
      const launch: Launch = { angle: moveValue(raw.angle), power: moveValue(raw.power) };
      // Kilit açılmadan bırakılan sapan, kilidin açıldığı anda atmış sayılır.
      const now = Math.max(clock(), s.aimStart + AIM_LOCK_MS);
      coach.done();
      if (s.aimStart !== null) recordMove(solo, `tas:${roundOf(s)}`, now - s.aimStart, [launch.angle, launch.power]);
      dispatch({ type: "fire", launch, now });
    },
    [pulling, dispatch, solo, s, coach],
  );
  // Telefonda süresinde sapanı çekmeyen oyuncunun taşı kendiliğinden, zayıf çıkar.
  const myAim = Boolean(solo) && pulling;
  useStageGuard(myAim && pull === null && band === null, `tas:${roundOf(s)}`, () => {
    if (drag.current) return;
    fire({ angle: 0.6, power: MIN_PULL });
  }, TURN_WINDOW_MS);
  /** Parmağın çekiş vektöründen açı ve güç: geri ve aşağı çekilen sapan ileri ve yukarı atar. */
  const pullFrom = (e: React.PointerEvent<HTMLDivElement>): Launch | null => {
    const from = drag.current;
    if (!from) return null;
    const forward = (from.x - e.clientX) * (s.shooter === 1 ? -1 : 1);
    const up = e.clientY - from.y;
    // Tam güç için gereken çekiş: telefonda sapan ekranın kenarına yakındır, geri çekecek yer azdır.
    const box = e.currentTarget;
    const reach = Math.max(70, Math.min(150, Math.min(box.clientWidth, box.clientHeight) * 0.28));
    const power = Math.min(1, Math.hypot(Math.max(0, forward), Math.max(0, up)) / reach);
    return clampLaunch({ angle: Math.atan2(Math.max(0, up), Math.max(1, forward)), power });
  };

  const next = useCallback(() => {
    sfx.tap();
    dispatch({ type: "next", now: clock() });
  }, [dispatch]);
  // Canlı maçta sıradaki soruya iki oyuncu da geçmek isteyince geçilir: soru iki telefonda birlikte açılır.
  const advance = useLiveNext(solo, String(roundOf(s)), next);

  // Klavye: boşluk/Enter ateş ya da hemen sonraki soru, P duraklat.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey) return;
      const key = e.key.toLowerCase();
      if (key === " " || key === "enter") {
        if (s.phase === "aim") {
          e.preventDefault();
          if (pull && !botTurn) {
            fire(pull);
            setPull(null);
          }
        } else if ((s.phase === "shot" && impactShown) || s.phase === "reveal") {
          e.preventDefault();
          advance.go();
        }
      } else if (armed && key.startsWith("arrow")) {
        // Klavyeyle nişan: yukarı/aşağı açı, sol/sağ güç; boşluk ateşler.
        e.preventDefault();
        const base = pull ?? { angle: Math.PI / 4, power: 0.55 };
        const step = { arrowup: [0.03, 0], arrowdown: [-0.03, 0], arrowright: [0, 0.02], arrowleft: [0, -0.02] }[key] ?? [0, 0];
        setPull(clampLaunch({ angle: base.angle + step[0], power: base.power + step[1] }));
      } else if (key === "p" && s.phase === "question" && !solo) dispatch({ type: paused ? "resume" : "pause", now: clock() });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Tanıtım ekranındayken 3D sahnenin parçası indirilir.
  useEffect(() => preloadSiegeStage(), []);

  const onImpact = useCallback((index: number) => setImpacted((n) => Math.max(n, index + 1)), []);
  const onFinale = useCallback(() => setFinaleDone(true), []);
  // Sahne olayı gelmezse oyun takılı kalmaz: atış gösterisi, final ve (telefonda) sonuç ekranı kendiliğinden gelir.
  useStageGuard(impacted < s.shots.length, s.shots.length, () => onImpact(s.shots.length - 1), 9000);
  useStageGuard(s.phase === "finished" && !finaleDone, "final", onFinale, 6000);
  useStageGuard(Boolean(solo) && s.phase === "finished" && finaleDone && !showResults, "sonuc", () => setShowResults(true), 3500);

  if (s.phase === "ready") {
    if (solo) return null;
    return (
      <GameIntro
        game={kuleYikmaca}
        teams={teams}
        questionInfo={`${settings.questions} soru${settings.seconds ? `, soru başına ${settings.seconds} saniye` : ""}. İki takıma aynı soru sorulur; ilk bilen takım dev sapanla karşı kuleye atış yapar.`}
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
            const answers = s.log.filter((l) => l.teamId === teams[i].id);
            const right = answers.filter((l) => l.correct).length;
            const hits = s.shots.filter((x) => x.side === i && x.damage > 0).length;
            return { team: teams[i], score: dealt(s, i), detail: `${right} doğru, ${hits} isabet` };
          })
          .sort((a, b) => (s.winner === b.team.id ? 1 : s.winner === a.team.id ? -1 : b.score - a.score))}
        scoreLabel="hasar"
        winnerId={s.winner}
        log={s.log}
        deck={deck}
        onRestart={onRestart}
        setupHref={`/kurulum?oyun=${config.gameId}`}
        seenScope={memoryScope(config.subjectId, config.grade, config.section)}
      />
    );
  }

  const expanded = s.phase === "aim" || s.phase === "shot" || s.phase === "finished";
  const winnerSide = s.winner === null ? null : s.winner === "draw" ? "draw" : s.winner === teams[0].id ? 0 : 1;
  const sceneInput: SceneInput = {
    phase: s.phase,
    locked: s.duel.locked,
    shooter: s.shooter,
    aimStart: s.aimStart,
    pull: s.phase === "aim" ? pull : null,
    wind,
    ammo,
    shots: s.shots,
    hp: s.hp,
    misfireAt: s.misfireAt,
    winner: winnerSide,
    endReason: s.endReason,
  };
  const shooter = s.shooter ?? 0;
  const ruler: RulerSpec = {
    target: (1 - shooter) as 0 | 1,
    values: BANDS.map((b) => ({
      from: yOf(Math.max(0, b.from)),
      to: yOf(Math.min(1, b.to)),
      damage: damageFor(b.zone, ammo, shotsPerTeam(s)),
      crit: b.zone === "pencere",
    })),
  };
  const sceneTeams = teams.map((t) => ({ base: TEAM_STYLES[t.color].base, deep: TEAM_STYLES[t.color].deep, emblem: TEAM_STYLES[t.color].emblem })) as [ArtTeam, ArtTeam];
  const winnerTeam = typeof winnerSide === "number" ? teams[winnerSide] : null;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        className={`stage-scene relative mx-3 min-h-[12rem] shrink-0 overflow-hidden rounded-xl bg-ink-950 shadow-[var(--surface-light)] sm:mx-6 ${
          expanded ? "h-[calc(100%-15rem)] sm:h-[calc(100%-9rem)]" : "h-[34%] sm:h-[44%]"
        } ${pulling ? "cursor-grab touch-none" : ""}`}
        style={{ transition: `height var(--dur-scene) var(--ease-out)` }}
        onPointerDown={(e) => {
          // Atış sırası gelince parmak hemen konabilir; sapan kilidi açılana kadar gerili tutulur.
          if (!pulling || e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
          const r = e.currentTarget.getBoundingClientRect();
          setBand({ x0: e.clientX - r.left, y0: e.clientY - r.top, x1: e.clientX - r.left, y1: e.clientY - r.top });
          setPull({ angle: Math.PI / 4, power: 0 });
        }}
        onPointerMove={(e) => {
          if (drag.current?.id !== e.pointerId) return;
          const next = pullFrom(e);
          if (next) setPull(next);
          const r = e.currentTarget.getBoundingClientRect();
          setBand((b) => b && { ...b, x1: e.clientX - r.left, y1: e.clientY - r.top });
        }}
        onPointerUp={(e) => {
          if (drag.current?.id !== e.pointerId) return;
          const launch = pullFrom(e);
          drag.current = null;
          setPull(null);
          setBand(null);
          // Çok az çekilip bırakılırsa atış olmaz: yanlış dokunuş taşı harcamaz.
          if (launch && launch.power >= MIN_PULL) fire(launch);
        }}
        onPointerCancel={() => {
          drag.current = null;
          setPull(null);
          setBand(null);
        }}
      >
        <SiegeStage input={sceneInput} teams={sceneTeams} ruler={ruler} reducedMotion={reducedMotion} onImpact={onImpact} onFinale={onFinale} />
        {coach.show && pull === null && <Coach mode="drag" from={[26, 58]} to={[15, 80]} label="Geri ve aşağı çek, sonra bırak" />}
        {myAim && pull === null && <TurnCountdown startAt={s.aimStart} now={now} />}
        {band && pull && (
          // Lastikler sahnenin içinde gerilir; burada yalnızca parmağın tuttuğu yer ve çekiş yönü soluk gösterilir.
          <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
            <line x1={band.x0} y1={band.y0} x2={band.x1} y2={band.y1} stroke="var(--color-cream)" strokeWidth={3} strokeDasharray="6 8" strokeLinecap="round" opacity={0.45} />
            <circle cx={band.x0} cy={band.y0} r={8} fill="none" stroke="var(--color-cream)" strokeWidth={3} opacity={0.6} />
          </svg>
        )}
        <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-3 sm:inset-x-4 yatay:inset-x-14 yatay:top-2">
          <TowerBar team={teams[0]} hp={shownHp[0]} align="left" compact={!expanded} />
          <WindBadge wind={wind} compact={!expanded} />
          <TowerBar team={teams[1]} hp={shownHp[1]} align="right" compact={!expanded} />
        </div>
        <AnimatePresence>
          {s.phase === "finished" && finaleDone && (
            <motion.div
              key="winner"
              className="pointer-events-none absolute inset-x-3 top-[16%] flex justify-center"
              initial={{ opacity: 0, scale: 0.7 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={spring.celebrate}
            >
              <p
                className="flex items-center gap-3 rounded-2xl bg-ink-950/80 px-5 py-3 text-center text-2xl font-bold sm:gap-4 sm:px-8 sm:text-5xl"
                style={{ color: winnerTeam ? TEAM_STYLES[winnerTeam.color].base : "var(--color-cream)" }}
              >
                {winnerTeam && <TeamEmblem color={winnerTeam.color} className="size-8 shrink-0 sm:size-14" />}
                {winnerTeam ? `${winnerTeam.name} kazandı!` : "Berabere! İki kule de ayakta."}
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="stage-panel relative min-h-0 flex-1 overflow-y-auto">
        <AnimatePresence mode="wait" initial={false}>
          {(s.phase === "question" || s.phase === "reveal") && q && (
            <motion.div
              key={`q-${s.asked}`}
              className="stage-question flex min-h-full flex-col sm:h-full"
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              transition={{ duration: dur.base, ease }}
            >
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
                    <span className="tabular font-semibold text-cream">
                      {settings.untilCollapse ? `Soru ${s.asked}` : `Soru ${s.asked}/${totalQuestions(s)}`}
                    </span>
                    {findUnit(q.unit) && <span className="truncate">{findUnit(q.unit)!.title}</span>}
                    {ammo === "ates" && (
                      <span className="flex items-center gap-1.5 rounded-md bg-ates px-2.5 py-0.5 text-sm font-bold text-ink-950">
                        <Flame className="size-4 fill-current" /> Zor soru: bilen ateşli gülle atar
                      </span>
                    )}
                    {s.phase === "question" && <span className="hidden text-base lg:inline">İlk bilen takım atar; yanlış cevap veren bekler.</span>}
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
                  <Button variant="quiet" size="lg" className="!px-4" icon={<Flag className="size-5" />} onClick={() => setReporting(true)} aria-label="Bu soruda hata bildir">
                    <span className="hidden xl:inline">Hata bildir</span>
                  </Button>
                  <AutoAdvance key={`miss-${s.asked}`} duration={AFTER_MISS_MS} onDone={advance.go} live={isLive(solo)} waiting={advance.waiting} label={s.asked >= totalQuestions(s) ? "Sonuç" : "Sıradaki soru"} />
                </div>
              )}
            </motion.div>
          )}

          {s.phase === "aim" && (
            <motion.section
              key={`aim-${s.asked}`}
              className="stage-strip flex min-h-full flex-wrap items-center gap-3 px-4 py-3 sm:flex-nowrap sm:gap-6 sm:px-8"
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              transition={{ duration: dur.base, ease }}
            >
              <TurnBadge team={teams[shooter]} label="Atışta" />
              <div className="min-w-[14rem] flex-1">
                <p className="flex items-center gap-2 text-lg font-bold sm:text-2xl">
                  {pulling && <Hand className="size-7 shrink-0 text-kehribar" />}
                  {botTurn ? "Rakip sapanını geriyor…" : pulling ? "Parmağını sahneye koy, geri ve aşağı çek, bırak!" : "Taş sapana yükleniyor…"}
                </p>
                <p className="yatay:hidden mt-0.5 hidden text-base text-ink-300 sm:block sm:text-lg">
                  {windHint(wind, shooter)}
                  {ammo === "ates" && <span className="ml-2 font-semibold text-ates">Ateşli gülle: hasar 1,5 kat.</span>}
                </p>
              </div>
{pull && (
                <p className="tabular shrink-0 rounded-xl bg-ink-800 px-4 py-2 text-center leading-tight">
                  <span className="block text-3xl font-bold" style={{ color: TEAM_STYLES[teams[shooter].color].base }}>
                    %{Math.round(pull.power * 100)}
                  </span>
                  <span className="text-sm font-semibold text-ink-300">güç · {Math.round((pull.angle * 180) / Math.PI)}°</span>
                </p>
              )}
            </motion.section>
          )}

          {(s.phase === "shot" || (s.phase === "finished" && lastShot && s.endReason === "collapse")) && lastShot && (
            <motion.section
              key={`shot-${s.shots.length}`}
              className="stage-strip flex min-h-full flex-wrap items-center gap-3 px-4 py-3 sm:flex-nowrap sm:gap-6 sm:px-8"
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              transition={{ duration: dur.base, ease }}
            >
              {!impactShown ? (
                <>
                  <TurnBadge team={teams[lastShot.side]} label="Atış yaptı" />
                  <p className="text-2xl font-bold text-ink-300">Taş havada…</p>
                </>
              ) : (
                <>
                  <ShotBadge damage={lastShot.damage} zone={lastShot.zone} ammo={lastShot.ammo} team={teams[lastShot.side]} />
                  {q && (
                    <p className="min-w-0 flex-1 basis-72 text-lg leading-snug text-cream-dim sm:text-xl">
                      <span className="font-semibold text-zumrut">
                        <Check className="mr-1 inline size-5" strokeWidth={3} />
                        {q.options[q.correctIndex]}.
                      </span>{" "}
                      {q.explanation}
                    </p>
                  )}
                  {s.phase === "shot" && (
                    <>
                      <Button variant="quiet" size="lg" className="!px-4" icon={<Flag className="size-5" />} onClick={() => setReporting(true)} aria-label="Bu soruda hata bildir">
                        <span className="hidden xl:inline">Hata bildir</span>
                      </Button>
                      <AutoAdvance key={`shot-${s.shots.length}`} duration={AFTER_SHOT_MS} onDone={advance.go} live={isLive(solo)} waiting={advance.waiting} label={s.asked >= totalQuestions(s) ? "Sonuç" : "Sıradaki soru"} />
                    </>
                  )}
                  {s.phase === "finished" && finaleDone && (
                    <Button variant="primary" size="xl" icon={<ArrowRight className="size-7" />} iconAfter onClick={() => setShowResults(true)} autoFocus>
                      Sonuçlar
                    </Button>
                  )}
                </>
              )}
            </motion.section>
          )}

          {s.phase === "finished" && s.endReason !== "collapse" && (
            <motion.section
              key="end"
              className="stage-strip flex min-h-full flex-wrap items-center justify-center gap-4 px-4 py-3 sm:gap-6 sm:px-8"
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: dur.base, ease }}
            >
              <p className="text-xl text-ink-300 sm:text-2xl">
                {winnerTeam
                  ? finaleDone
                    ? `Sorular bitti. ${winnerTeam.name} kulesi daha sağlam kaldı, şeref atışıyla karşı kuleyi yıktı!`
                    : `Sorular bitti. ${winnerTeam.name} şeref atışını yapıyor!`
                  : "Sorular bitti, iki kule de aynı sağlamlıkta."}
              </p>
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

function windHint(wind: number, shooter: 0 | 1) {
  if (wind === 0) return "Rüzgâr yok. Noktalar yolun başını gösterir; pencereyi hedefle.";
  const tail = wind * (shooter === 0 ? 1 : -1) > 0;
  const power = ["", "hafif", "orta", "sert"][Math.abs(wind)];
  return tail ? `Arkadan ${power} rüzgâr: taş daha ileri gider, biraz az çek.` : `Önden ${power} rüzgâr: taş geri kalır, biraz fazla çek.`;
}

function TowerBar({ team, hp, align, compact }: { team: Team; hp: number; align: "left" | "right"; compact: boolean }) {
  const style = TEAM_STYLES[team.color];
  const right = align === "right";
  const pct = Math.max(0, Math.min(100, hp));
  return (
    <motion.div
      key={hp}
      className={`flex w-[min(34%,26rem)] flex-col rounded-xl bg-ink-950/85 px-3 ${compact ? "gap-1 py-1.5" : "gap-1.5 py-2"} ${right ? "items-end" : ""}`}
      initial={{ x: 0 }}
      animate={{ x: hp < TOWER_HP ? [0, -7, 7, -4, 0] : 0 }}
      transition={{ duration: dur.slow }}
    >
      <div className={`flex w-full items-center gap-2 ${right ? "flex-row-reverse" : ""}`}>
        <TeamEmblem color={team.color} className={`${compact ? "size-6" : "size-7"} shrink-0`} />
        <span className={`hidden min-w-0 truncate font-bold sm:inline ${compact ? "text-lg" : "text-xl"}`} style={{ color: style.base }}>
          {team.name}
        </span>
        <span className={`tabular font-bold ${compact ? "text-xl" : "text-2xl"} ${right ? "mr-auto" : "ml-auto"}`}>{pct}</span>
      </div>
      <div
        className={`relative w-full overflow-hidden rounded-full bg-ink-800 ${compact ? "h-2.5" : "h-4"}`}
        role="meter"
        aria-label={`${team.name} kulesinin sağlamlığı`}
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <motion.div
          className={`absolute inset-y-0 rounded-full bg-cream ${right ? "right-0" : "left-0"}`}
          initial={false}
          animate={{ width: `${pct}%` }}
          transition={{ duration: dur.scene, ease, delay: 0.45 }}
        />
        <motion.div
          className={`absolute inset-y-0 rounded-full ${right ? "right-0" : "left-0"}`}
          style={{ background: pct > 30 ? style.base : "var(--color-mercan)" }}
          initial={false}
          animate={{ width: `${pct}%` }}
          transition={spring.impact}
        />
      </div>
    </motion.div>
  );
}

function WindBadge({ wind, compact }: { wind: number; compact: boolean }) {
  const strength = Math.abs(wind);
  const toRight = wind >= 0;
  return (
    <div className={`flex shrink-0 flex-col items-center rounded-xl bg-ink-950/85 px-4 ${compact ? "py-1" : "py-1.5"}`} aria-label={wind === 0 ? "Rüzgâr yok" : `Rüzgâr ${toRight ? "sağa" : "sola"}, şiddet ${strength}`}>
      <span className="text-xs font-bold tracking-widest text-ink-300">RÜZGÂR</span>
      {wind === 0 ? (
        <span className={`font-bold text-cream ${compact ? "text-lg" : "text-xl"}`}>Sakin</span>
      ) : (
        <motion.span
          key={wind}
          className={`flex items-center gap-0.5 ${toRight ? "" : "flex-row-reverse"}`}
          initial={{ opacity: 0, x: toRight ? -10 : 10 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: dur.slow, ease }}
        >
          {[1, 2, 3].map((n) => (
            <svg key={n} viewBox="0 0 16 24" className={compact ? "h-6 w-4" : "h-7 w-5"} aria-hidden>
              <path
                d={toRight ? "M3 3 L13 12 L3 21" : "M13 3 L3 12 L13 21"}
                fill="none"
                stroke={n <= strength ? "var(--color-cream)" : "var(--color-ink-600)"}
                strokeWidth={4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          ))}
        </motion.span>
      )}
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

const ZONE_TITLE: Record<keyof typeof ZONE_LABEL, string> = { kisa: "Iska", temel: "Temel", govde: "Gövde", pencere: "Pencere", burc: "Burç", kulah: "Külah", uzun: "Iska" };

function ShotBadge({ damage, zone, ammo, team }: { damage: number; zone: keyof typeof ZONE_LABEL; ammo: "tas" | "ates"; team: Team }) {
  const crit = zone === "pencere";
  const bg = crit ? "var(--color-kehribar)" : damage > 0 ? TEAM_STYLES[team.color].base : "var(--color-ink-700)";
  return (
    <motion.div
      className="flex shrink-0 items-center gap-4 rounded-xl py-2 pr-6 pl-4"
      style={{ background: bg, color: damage > 0 ? "var(--color-ink-950)" : "var(--color-cream)" }}
      initial={{ scale: 0.6, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={spring.celebrate}
    >
      <span className="tabular text-5xl font-bold">{damage > 0 ? `−${damage}` : "0"}</span>
      <span className="leading-tight">
        <span className="block text-xl font-bold">{crit ? "KRİTİK!" : damage > 0 ? ZONE_TITLE[zone] : "Iska"}</span>
        <span className="block text-base font-semibold opacity-80">
          {ZONE_LABEL[zone]}
          {ammo === "ates" && damage > 0 ? ", ateşli gülle" : ""}
        </span>
      </span>
    </motion.div>
  );
}
