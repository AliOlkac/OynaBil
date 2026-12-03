"use client";

import { BACK_EVENT } from "@/native/NativeBoot";
import { isNative } from "@/native/platform";
import confetti from "canvas-confetti";
import { AnimatePresence, motion } from "motion/react";
import { BookOpen, Box, Check, ChevronRight, Flame, Home, RotateCcw, Shield, Shuffle, Swords, Trophy, User, Users, Volume2, VolumeX, X } from "lucide-react";
import Link from "next/link";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { GameGlyph } from "@/components/game/GameGlyph";
import { TeamEmblem } from "@/components/ui/TeamEmblem";
import { SUBJECTS } from "@/content";
import { buildDeckIds, deckFromIds, toPlayable, type PlayableQuestion } from "@/core/deck";
import type { Grade, Question } from "@/core/model";
import { createRng, randomSeed, shuffle } from "@/core/random";
import { clock } from "@/lib/hooks";
import { findUnit, getSubject, loadPool, unitsFor, useGradePool } from "@/core/repository";
import { getGame } from "@/games/registry";
import { GAME_SCREENS } from "@/games/screens";
import { isSyncMove, type Move, type SoloMode, type SoloResult } from "@/games/shared/solo";
import { setStage3dPref, useStage3d } from "@/games/shared/stage3d/support";
import { TEAM_ORDER, TEAM_STYLES } from "@/games/teams";
import type { GameConfig, TeamColor } from "@/games/types";
import { cssColor } from "@/lib/color";
import { getSeen, memoryScope, recentSeen } from "@/lib/memory";
import { ease, spring } from "@/lib/motion";
import { newSessionId } from "@/lib/session";
import { isSoundOn, setSoundOn, sfx } from "@/lib/sound";
import { findRival, recordedConfig, reportDuel, syncPlayer, uploadRecording, type FriendRow, type OnlineRival } from "@/online/api";
import { announcePresence, declineLive, isLiveGame, joinLive, liveSession, listenInvites, myPlayerId, type Invite, type LiveGameId, type LivePlayer, type LiveSession, type LiveStart } from "@/online/live";
import { APP_VERSION, cleanName, NAME_MAX, onlineConfigured } from "@/online/config";
import { Avatar, ChestCard, ChestOpen, Collection } from "./chest";
import { InviteCard, LiveHost } from "./live";
import { CHEST_WINS, getItem, playedToday, shownStreak } from "./rewards";
import { FriendsTab, OnlineBoard, OnlineSettings } from "./online";
import { botSkill, GUARD_MATCHES, rankName, SAFE_BELOW, stepMmr, tierOf, TIERS, TOP_STEP, type Rank } from "./league";
import { GameButton, LeagueShield, LpBar, Panel, Sheet, tap, Toggle } from "./parts";
import { addMisses, dropReviews, dueCount, dueReviews, gradeReview, nextDue, reviewStore } from "./review";
import {
  addStats,
  BOT_NAMES,
  getProfile,
  matchesToday,
  MAX_SHIELDS,
  MOBILE_GAMES,
  PLAYER_ID,
  profileStore,
  QUEST_MATCHES,
  recordMatch,
  resetProfile,
  rivalColor,
  updateProfile,
  useProfile,
  weakUnits,
  winStreak,
  type ActiveMatch,
  type MatchOutcome,
  type MobileGameId,
  type Profile,
} from "./profile";

/**
 * OynaBil Mobil: telefonda dereceli maçlar. Rakip önce gerçek bir oyuncunun aynı maçtaki kaydıdır
 * (çevrimiçi, docs/CEVRIMICI.md); bulunamazsa ya da ağ yoksa bilgisayar oynar. Lobi, eşleşme, maç,
 * maç sonu, lig, çalışma ve profil ekranları. Lig ve geçmiş telefonda durur, sunucuya da yazılır.
 * Yön ve sonraki aşamalar: docs/MOBIL-PLATFORM.md.
 */

/** Mobil maçlar kısadır: altı soru ya da doksan saniyelik halat. */
const MATCH_SETTINGS = { questions: 6, seconds: 20 };
const TUG_SETTINGS = { target: 4, seconds: 90 };
const QUIZ_SETTINGS = { rounds: 3, seconds: 20, lgs: 0, jokers: true, steal: true };
/** Penaltıda kaleyi rakip korur: şutu çekmeyen taraf sol, orta ya da sağa atlar. */
const PENALTY_SETTINGS = { ...MATCH_SETTINGS, keeperChoice: true };
/** Kule Yıkmaca'da sorular bir kule yıkılana kadar sürer. */
const SIEGE_SETTINGS = { ...MATCH_SETTINGS, untilCollapse: true };
/** Yedi Bölge'de harita ancak on soruda şekillenir. */
const REGION_SETTINGS = { questions: 10, seconds: 20 };
const settingsFor = (gameId: string) =>
  gameId === "halat-cekme"
    ? TUG_SETTINGS
    : gameId === "bilgi-yarismasi"
      ? QUIZ_SETTINGS
      : gameId === "penalti"
        ? PENALTY_SETTINGS
        : gameId === "kule-yikmaca"
          ? SIEGE_SETTINGS
          : gameId === "yedi-bolge"
            ? REGION_SETTINGS
            : MATCH_SETTINGS;
/** Mobil maçların sorulanlar hafızası tahtadakinden ayrıdır. */
const SECTION = "mobil";
const PRACTICE_SIZE = 8;
/** Çalışmanın kalkan kazandırması için gereken en az doğru. */
const PRACTICE_PASS = 5;

type Tab = "ana" | "arkadas" | "lig" | "calis" | "profil";
type Flow =
  | { kind: "tabs" }
  | { kind: "search" }
  | { kind: "match" }
  | { kind: "result"; outcome: MatchOutcome; before: Rank; result: SoloResult; gameId: string; rival: TeamColor; /** Canlı maçın rakibi (rövanş için). */ friend?: LiveFriend }
  | { kind: "practice"; /** `null`: yanlışların tekrarı (her dersten). */ unit: string | null }
  | { kind: "live-host"; friend: LiveFriend; /** Rövanş: bu oyunla davet hemen gider. */ auto?: LiveGameId };

type LiveFriend = Pick<FriendRow, "friend_id" | "nickname" | "color">;

const subjectsFor = (grade: Grade) => SUBJECTS.filter((s) => s.grades.includes(grade) && unitsFor(s, grade).length > 0);
const isChoice = (q: Question) => q.type === "multiple-choice";
/** Bir maçın destesi: en çok bu kadar soru (kayıt sunucuya bu boyutla yazılır; Kule 40 soruya kadar sürer). */
const DECK_MAX = 120;
/** Kayıtlı rakibin sorularının bu oranı son günlerde görüldüyse o kayıt yerine yeni sorularla maç kurulur. */
const STALE_RIVAL_RATIO = 0.4;
const RECENT_MS = 21 * 24 * 3600_000;

/** Kayıtlı rakibin maçında sorulacak soruların ne kadarını oyuncu son günlerde gördü. */
function staleRatio(p: Profile, rival: OnlineRival): number {
  const game = getGame(rival.gameId);
  if (!game) return 1;
  const asked = rival.config.deckIds.slice(0, Math.max(6, game.questionsNeeded(rival.config.settings, 2)));
  const seen = getSeen(memoryScope(rival.subjectId, rival.grade ?? p.grade, SECTION));
  const since = Date.now() - RECENT_MS;
  return asked.filter((id) => (seen[id] ?? 0) > since).length / asked.length;
}

/** Yeni bir maç kurar: önce gerçek rakip aranır, yoksa bilgisayara karşı bir maç kurulur. */
async function createMatch(p: Profile): Promise<ActiveMatch | null> {
  // Tek bir konu seçildiyse kayıtlı rakip aranmaz (kayıtlar dersin bütün konularından olabilir).
  if (p.online && onlineConfigured() && !(p.subject !== "karisik" && p.unit !== "hepsi")) {
    const rival = await findRival(p.grade, p.game === "sirayla" ? null : p.game, p.subject === "karisik" ? null : p.subject);
    // Soruları yakın zamanda görülmüş kayıt oynatılmaz: aynı sorular art arda gelmesin.
    const match = rival && staleRatio(p, rival) < STALE_RIVAL_RATIO && (await matchFromRival(p, rival));
    if (match) return match;
  }
  return createBotMatch(p);
}

/**
 * Gerçek rakibin kaydından maçı kurar: aynı oyun, ders, sınıf, tohum ve deste. Bu telefonda o ders ya da
 * destenin soruları yoksa (eski ya da yeni sürüm) kayıt kullanılmaz.
 */
async function matchFromRival(p: Profile, rival: OnlineRival, friend = false): Promise<ActiveMatch | null> {
  // Arkadaşın sınıfı farklı olabilir: maç kaydın sınıfının sorularıyla oynanır.
  const grade = (rival.grade ?? p.grade) as Grade;
  const subject = subjectsFor(grade).find((s) => s.id === rival.subjectId);
  if (!subject || !getGame(rival.gameId)) return null;
  const pool = await loadPool(subject.id, grade);
  const ids = new Set(pool.map((q) => q.id));
  if (rival.config.deckIds.some((id) => !ids.has(id))) return null;
  const color = rival.color === p.color ? rivalColor(p.color) : rival.color;
  const config: GameConfig = {
    gameId: rival.gameId,
    subjectId: subject.id,
    grade,
    unitIds: rival.config.unitIds,
    section: SECTION,
    teams: [
      { id: PLAYER_ID, name: p.name || "Sen", color: p.color },
      { id: "rakip", name: rival.nickname, color },
    ],
    // Kayıt eski sürümden gelse de bu sürümün kuralı geçerlidir (penaltıda kaleci seçimi).
    // Yedi Bölge'de rakip, kendi maçında başladığı kalede başlar (kayıttaki hamleleri o haritaya göredir).
    settings: { ...rival.config.settings, ...(rival.gameId === "penalti" ? { keeperChoice: true } : {}), ...(rival.gameId === "yedi-bolge" ? { swap: !rival.config.settings.swap } : {}), ...(rival.gameId === "kule-yikmaca" ? { mirror: !rival.config.settings.mirror } : {}) },
    seed: rival.config.seed,
    deckIds: rival.config.deckIds,
    sessionId: newSessionId(),
  };
  return { config, opponent: rival.nickname, skill: botSkill(rival.mmr), online: { recordingId: rival.recordingId, step: rival.step, trace: rival.trace, ...(friend ? { friend: true } : {}) } };
}

/** Canlı maçta katılanın maçı: kuranın oyunu, dersi, sınıfı ve destesi; kendisi soldaki takımdır. */
async function matchFromLive(p: Profile, start: LiveStart, room: string): Promise<ActiveMatch | null> {
  const grade = start.grade as Grade;
  const subject = subjectsFor(grade).find((s) => s.id === start.subjectId);
  if (!subject || !getGame(start.gameId)) return null;
  const pool = await loadPool(subject.id, grade);
  const ids = new Set(pool.map((q) => q.id));
  if (start.config.deckIds.some((id) => !ids.has(id))) return null;
  const color = start.host.color === p.color ? rivalColor(p.color) : start.host.color;
  const config: GameConfig = {
    gameId: start.gameId,
    subjectId: subject.id,
    grade,
    unitIds: start.config.unitIds,
    section: SECTION,
    teams: [
      { id: PLAYER_ID, name: p.name || "Sen", color: p.color },
      { id: "rakip", name: start.host.name, color },
    ],
    // Yedi Bölge'de harita iki telefonda aynı olmalı: kuran batıda, katılan doğuda başlar.
    // Kule Yıkmaca'da rüzgâr katılanın telefonunda ters eser: aynı taş iki telefonda aynı yere düşer.
    settings: start.gameId === "yedi-bolge" ? { ...start.config.settings, swap: true } : start.gameId === "kule-yikmaca" ? { ...start.config.settings, mirror: true } : start.config.settings,
    seed: start.config.seed,
    deckIds: start.config.deckIds,
    sessionId: newSessionId(),
  };
  return { config, opponent: start.host.name, skill: botSkill(stepMmr(start.host.step)), live: { room, host: false, step: start.host.step, friend: { friend_id: start.host.id, nickname: start.host.name, color: start.host.color } } };
}

/** Bilgisayar rakibe karşı maç: oyun, ders, deste ve rakip. Yeterli sorusu olan ilk ders seçilir. */
async function createBotMatch(p: Profile): Promise<ActiveMatch | null> {
  const seed = randomSeed();
  const rng = createRng(seed);
  const gameId: MobileGameId = p.game === "sirayla" ? MOBILE_GAMES[p.history.length % MOBILE_GAMES.length] : p.game;
  const all = subjectsFor(p.grade);
  const wanted = all.find((s) => s.id === p.subject);
  const order = wanted ? [wanted, ...shuffle(all.filter((s) => s !== wanted), rng)] : shuffle(all, rng);
  const perMatch = getGame(gameId)!.questionsNeeded(settingsFor(gameId), 2);
  const needed = Math.max(12, perMatch);
  for (const subject of order) {
    const pool = (await loadPool(subject.id, p.grade)).filter(isChoice);
    if (pool.length < needed) continue;
    // Seçilen konuda maça yetecek soru varsa yalnız o konu sorulur; yoksa dersin bütün konuları.
    const allUnits = unitsFor(subject, p.grade).map((u) => u.id);
    const chosen = subject.id === p.subject && allUnits.includes(p.unit) ? p.unit : null;
    const unitIds = chosen && pool.filter((q) => q.unit === chosen).length >= Math.max(6, perMatch) ? [chosen] : allUnits;
    const deckIds = buildDeckIds(pool, { unitIds, types: ["multiple-choice"], seed, seen: getSeen(memoryScope(subject.id, p.grade, SECTION)) }).slice(0, DECK_MAX);
    const opponent = BOT_NAMES[Math.floor(rng() * BOT_NAMES.length)];
    const config: GameConfig = {
      gameId,
      subjectId: subject.id,
      grade: p.grade,
      unitIds,
      section: SECTION,
      teams: [
        { id: PLAYER_ID, name: p.name || "Sen", color: p.color },
        { id: "rakip", name: opponent, color: rivalColor(p.color) },
      ],
      settings: settingsFor(gameId),
      seed,
      deckIds,
      sessionId: newSessionId(),
    };
    // İlk maçta rakip bilerek zayıftır: yeni oyuncu oyunu kazanarak öğrenir.
    return { config, opponent, skill: p.history.length === 0 ? -0.4 : botSkill(p.rank.mmr) };
  }
  return null;
}

/**
 * Biten maçı sunucuya yazar (arka planda, sonucu beklenmez): lig durumu, oyuncunun kaydı (başkalarına
 * rakip olur) ve gerçek rakibe karşı oynandıysa düellonun sonucu.
 */
async function publishMatch(before: Profile, after: Profile, active: ActiveMatch, result: SoloResult, outcome: MatchOutcome["record"]["outcome"]) {
  await syncPlayer({ name: after.name, grade: after.grade, color: after.color, rank: after.rank, outcome });
  if (result.trace)
    await uploadRecording({
      config: active.config,
      trace: result.trace,
      score: result.score,
      outcome,
      mmr: before.rank.mmr,
      step: before.rank.step,
      forFriend: active.forFriend?.id,
      rematchOf: active.online?.recordingId,
    });
  if (active.online) await reportDuel(active.online.recordingId, outcome, result.score);
}

export function MobileApp() {
  const p = useProfile();
  // Takma ad, sınıf ya da renk değişince sunucudaki oyuncu kaydı da güncellenir (yazmayı bitirince).
  useEffect(() => {
    if (!p.ready || !p.online || !onlineConfigured()) return;
    const id = window.setTimeout(() => void syncPlayer({ name: p.name, grade: p.grade, color: p.color }), 1500);
    return () => window.clearTimeout(id);
  }, [p.ready, p.online, p.name, p.grade, p.color]);
  const [tab, setTab] = useState<Tab>("ana");
  // Tekrarı gelen yanlışlar: Çalış sekmesinde nokta olarak görünür.
  const reviews = reviewStore.use();
  const [bootAt] = useState(() => Date.now());
  const reviewDue = dueCount(reviews, bootAt);
  const [flow, setFlow] = useState<Flow>(() => (getProfile().active ? { kind: "match" } : { kind: "tabs" }));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Canlı maç davetleri: uygulama açıkken arkadaşların davetleri gelir.
  const [invite, setInvite] = useState<Invite | null>(null);
  const [joining, setJoining] = useState<"idle" | "busy" | "failed">("idle");
  const mutual = useRef<(inv: Invite) => void>(() => {});
  // Olay dinleyicileri (geri tuşu, gelen davet) en güncel ekranı buradan okur.
  const nav = useRef({ flow, tab, invite });
  useEffect(() => {
    nav.current = { flow, tab, invite };
  });
  useEffect(() => {
    if (!p.ready || !p.online || !onlineConfigured()) return;
    let stop = () => {};
    let live = true;
    listenInvites(
      (inv) => {
        // Davet ettiğim arkadaş aynı anda beni davet ettiyse kart gösterilmez (karşılıklı rövanş).
        const f = nav.current.flow;
        if (f.kind === "live-host" && f.friend.friend_id === inv.from.id) mutual.current(inv);
        else setInvite((cur) => (cur?.room === inv.room ? cur : inv));
      },
      (room) => setInvite((cur) => (cur?.room === room ? null : cur)),
    ).then((s) => (live ? (stop = s) : s()));
    return () => {
      live = false;
      stop();
    };
  }, [p.ready, p.online]);
  // Cevaplanmayan davet süresi dolunca kendiliğinden kapanır.
  useEffect(() => {
    if (!invite) return;
    const id = window.setTimeout(() => setInvite((cur) => (cur?.room === invite.room ? null : cur)), 90_000);
    return () => window.clearTimeout(id);
  }, [invite]);
  // Çevrimiçi işareti: arkadaşlar bu oyuncunun lobide mi maçta mı olduğunu görür.
  const presence = useRef<{ set: (state: "lobi" | "mac") => void } | null>(null);
  useEffect(() => {
    if (!p.ready || !p.online || !onlineConfigured()) return;
    let stop = () => {};
    let live = true;
    announcePresence("lobi").then((h) => {
      if (!live) return h.stop();
      presence.current = h;
      stop = h.stop;
    });
    return () => {
      live = false;
      presence.current = null;
      stop();
    };
  }, [p.ready, p.online]);
  const busyInMatch = flow.kind === "match" || flow.kind === "search";
  useEffect(() => {
    presence.current?.set(busyInMatch ? "mac" : "lobi");
  }, [busyInMatch]);
  const me = (id: string): LivePlayer => ({ id, name: p.name || "Oyuncu", color: p.color, step: p.rank.step });
  const [myId, setMyId] = useState<string | null>(null);
  useEffect(() => {
    if (p.ready && p.online && onlineConfigured()) void myPlayerId().then(setMyId);
  }, [p.ready, p.online]);
  const acceptInvite = async (inv: Invite | null = invite) => {
    if (!inv || !myId) return;
    setJoining("busy");
    // Kurana bu ders ve sınıfta son gördüğüm soruları yollarım: deste ikimizin de görmediği sorularla kurulur.
    const joined = await joinLive(inv, me(myId), inv.subject && inv.grade ? recentSeen(memoryScope(inv.subject, inv.grade, SECTION)) : []);
    const active = joined && (await matchFromLive(getProfile(), joined.start, inv.room));
    if (!joined || !active) {
      joined?.session.end(true);
      setJoining("failed");
      return;
    }
    setJoining("idle");
    setInvite(null);
    updateProfile({ active });
    setFlow({ kind: "search" });
  };
  // Karşılıklı rövanş: iki taraf aynı anda davet ederse, kimliği büyük olan kendiliğinden ötekinin
  // davetine katılır; öteki davet eden olarak kalır. Böylece iki davet çakışmaz.
  useEffect(() => {
    mutual.current = (inv) => {
      if (myId && myId > inv.from.id) void acceptInvite(inv);
    };
  });
  const prepareLive = async (game: LiveGameId) => {
    const active = await createBotMatch({ ...getProfile(), game });
    if (!active || !myId) return null;
    const start: LiveStart = { gameId: game, subjectId: active.config.subjectId, grade: active.config.grade, config: recordedConfig(active.config), host: me(myId) };
    // Arkadaş katılınca deste, onun da son gördüğü sorular sona kalacak biçimde yeniden kurulur.
    const adapt = async (guestSeen: string[]): Promise<LiveStart> => {
      if (guestSeen.length === 0) return start;
      const { subjectId, grade, unitIds, seed } = active.config;
      const pool = (await loadPool(subjectId, grade)).filter(isChoice);
      const seen: Record<string, number> = { ...getSeen(memoryScope(subjectId, grade, SECTION)) };
      // Arkadaşın listesi en yeniden eskiye gelir; sırası korunarak yakın zamana yerleştirilir.
      const now = Date.now();
      guestSeen.forEach((id, i) => (seen[id] = Math.max(seen[id] ?? 0, now - i * 1000)));
      const deckIds = buildDeckIds(pool, { unitIds, types: ["multiple-choice"], seed, seen }).slice(0, DECK_MAX);
      return { ...start, config: { ...start.config, deckIds } };
    };
    return { active, start, adapt };
  };

  // Android geri tuşu: açık ekrana göre bir adım geri gider; ana ekrandaysa uygulama arka plana alınır.
  const matchBack = useRef<(() => void) | null>(null);
  useEffect(() => {
    const onBack = (e: Event) => {
      const { flow: f, tab: t, invite: inv } = nav.current;
      if (inv && f.kind === "tabs") {
        void declineLive(inv);
        setInvite(null);
      } else if (f.kind === "match") matchBack.current?.();
      else if (f.kind === "search") {
        // Eşleşme birkaç saniye sürer; bu sırada geri tuşu bir şey yapmaz.
      } else if (f.kind !== "tabs") setFlow({ kind: "tabs" });
      else if (t !== "ana") setTab("ana");
      else return;
      e.preventDefault();
    };
    window.addEventListener(BACK_EVENT, onBack);
    return () => window.removeEventListener(BACK_EVENT, onBack);
  }, []);

  const play = async () => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    const active = await createMatch(getProfile());
    setBusy(false);
    if (!active) {
      setNotice("Bu sınıf ve ders için yeterli soru bulunamadı. Başka bir ders seç.");
      return;
    }
    updateProfile({ active });
    setFlow({ kind: "search" });
  };

  if (!p.ready) return <Welcome />;
  if (flow.kind === "search" && p.active) return <Matchmaking active={p.active} me={p} onReady={() => setFlow({ kind: "match" })} />;
  if (flow.kind === "match" && p.active)
    return (
      <Match
        backRef={matchBack}
        active={p.active}
        onQuit={() => {
          updateProfile({ active: null });
          setFlow({ kind: "tabs" });
        }}
        onResult={(result) => {
          const before = getProfile();
          const active = before.active!;
          const { config, opponent } = active;
          const done = recordMatch(before, { sessionId: config.sessionId, gameId: config.gameId, subjectId: config.subjectId, opponent, online: Boolean(active.online), ...result }, Date.now());
          if (!done) return setFlow({ kind: "tabs" });
          profileStore.set(done.profile);
          // Yanlış yapılan sorular ertesi gün Çalış bölümüne geri gelir.
          const misses = result.log.filter((l) => l.teamId === PLAYER_ID && !l.correct).map((l) => ({ id: l.questionId, unit: l.unit }));
          reviewStore.update((r) => addMisses(r, misses, Date.now()));
          if (before.online) void publishMatch(before, done.profile, active, result, done.outcome.record.outcome);
          setFlow({ kind: "result", outcome: done.outcome, before: before.rank, result, gameId: config.gameId, rival: config.teams[1].color, friend: active.live?.friend });
        }}
      />
    );
  // Davet kartı maç dışındaki her ekranda görünür (maç sonu ve davet bekleme ekranı dahil).
  const inviteCard =
    invite && flow.kind !== "match" && flow.kind !== "search" ? (
      <InviteCard
        invite={invite}
        busy={joining === "busy"}
        failed={joining === "failed"}
        onAccept={() => void acceptInvite()}
        onDecline={() => {
          void declineLive(invite);
          setInvite(null);
          setJoining("idle");
        }}
      />
    ) : null;
  if (flow.kind === "result") {
    const { friend, gameId } = flow;
    return (
      <>
        {inviteCard}
        <MatchEnd
          flow={flow}
          me={p}
          busy={busy}
          onAgain={() => void play()}
          onRematch={
            friend && isLiveGame(gameId)
              ? () => {
                  // Arkadaş rövanşı önce istediyse onun davetine katılınır.
                  if (invite && invite.from.id === friend.friend_id) void acceptInvite();
                  else setFlow({ kind: "live-host", friend, auto: gameId });
                }
              : undefined
          }
          onLobby={() => setFlow({ kind: "tabs" })}
          onStudy={(unit) => setFlow({ kind: "practice", unit })}
        />
      </>
    );
  }
  if (flow.kind === "practice")
    return (
      <>
        {inviteCard}
        {flow.unit === null ? <ReviewPractice onClose={() => setFlow({ kind: "tabs" })} /> : <UnitPractice unit={flow.unit} grade={p.grade} onClose={() => setFlow({ kind: "tabs" })} />}
      </>
    );
  if (flow.kind === "live-host")
    return (
      <>
      {inviteCard}
      <LiveHost
        key={`${flow.friend.friend_id}-${flow.auto ?? ""}`}
        auto={flow.auto}
        p={p}
        me={myId ? me(myId) : null}
        friend={flow.friend}
        prepare={prepareLive}
        onClose={() => setFlow({ kind: "tabs" })}
        onStart={(active, session: LiveSession, room) => {
          const color = session.opponent.color === p.color ? rivalColor(p.color) : session.opponent.color;
          const teams: GameConfig["teams"] = [active.config.teams[0], { id: "rakip", name: session.opponent.name, color }];
          updateProfile({
            active: { ...active, config: { ...active.config, teams }, opponent: session.opponent.name, skill: botSkill(stepMmr(session.opponent.step)), live: { room, host: true, step: session.opponent.step, friend: flow.friend } },
          });
          setFlow({ kind: "search" });
        }}
      />
      </>
    );

  return (
    <Frame className="yatay:flex-row">
      {inviteCard}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-4 yatay:pt-3 yatay:pr-[max(1.25rem,env(safe-area-inset-right))] yatay:pb-3 yatay:pl-5">
        <motion.div key={tab} className="min-h-full" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease }}>
          {tab === "ana" && <Lobby p={p} busy={busy} notice={notice} onPlay={() => void play()} />}
          {tab === "lig" && <LeagueTab p={p} />}
          {tab === "calis" && <StudyTab p={p} onStudy={(unit) => setFlow({ kind: "practice", unit })} onReview={() => setFlow({ kind: "practice", unit: null })} />}
          {tab === "profil" && <ProfileTab p={p} />}
          {tab === "arkadas" && <FriendsTab p={p} busy={busy} notice={notice} onLive={(friend) => setFlow({ kind: "live-host", friend })} />}
        </motion.div>
      </div>
      <nav
        className="grid shrink-0 grid-cols-5 bg-ink-950 px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] yatay:order-first yatay:w-[calc(5rem+env(safe-area-inset-left))] yatay:grid-cols-1 yatay:content-center yatay:gap-1 yatay:py-2 yatay:pr-1.5 yatay:pl-[max(0.375rem,env(safe-area-inset-left))]"
        aria-label="Bölümler"
      >
        {(
          [
            ["ana", "Ana", Home],
            ["arkadas", "Arkadaş", Users],
            ["lig", "Lig", Trophy],
            ["calis", "Çalış", BookOpen],
            ["profil", "Profil", User],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            aria-current={tab === id}
            onClick={() => {
              tap();
              setTab(id);
            }}
            className={`flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-sm font-bold ${tab === id ? "text-kehribar" : "text-ink-400"}`}
          >
            <span className="relative">
              <Icon className="size-6" strokeWidth={tab === id ? 2.8 : 2} />
              {id === "calis" && reviewDue > 0 && <span className="absolute -top-1 -right-1.5 size-3 rounded-full bg-kehribar outline-2 outline-ink-950" aria-label={`${reviewDue} yanlış tekrar bekliyor`} />}
            </span>
            {label}
          </button>
        ))}
      </nav>
    </Frame>
  );
}

/** Telefon çerçevesi: geniş ekranda ortalanmış dar bir sütun. */
function Frame({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className="board h-dvh bg-ink-950">
      <div className={`relative mx-auto flex h-full max-w-md flex-col overflow-hidden bg-[radial-gradient(120%_70%_at_50%_0%,var(--color-ink-700),var(--color-ink-900)_70%)] yatay:max-w-none ${className}`}>{children}</div>
    </div>
  );
}

function Welcome() {
  const [name, setName] = useState("");
  const [grade, setGrade] = useState<Grade>(7);
  return (
    <Frame className="justify-center gap-5 px-6 yatay:flex-row yatay:items-center yatay:gap-10 yatay:px-12">
      <div className="contents yatay:flex yatay:w-[36%] yatay:flex-col yatay:gap-3">
      <LeagueShield step={0} className="mx-auto size-28" />
      <h1 className="text-center text-4xl font-bold">
        OynaBil <span className="text-kehribar">Mobil</span>
      </h1>
      <p className="text-center text-lg text-ink-300">Soruyu bil, atışı yap, ligde yüksel.</p>
      </div>
      <div className="contents yatay:flex yatay:flex-1 yatay:flex-col yatay:gap-4">
      <label className="text-base font-bold text-ink-300" htmlFor="mobil-ad">
        Takma adın
      </label>
      <input
        id="mobil-ad"
        value={name}
        maxLength={NAME_MAX}
        onChange={(e) => setName(cleanName(e.target.value))}
        placeholder="Örn. Kartal07"
        autoComplete="off"
        className="-mt-3 rounded-2xl bg-ink-950 px-4 py-3 text-xl font-bold text-cream placeholder:text-ink-600"
      />
      <p className="-mt-3 text-sm text-ink-400">Gerçek adını yazma; bu adı diğer oyuncular görür.</p>
      <p className="text-base font-bold text-ink-300">Sınıfın</p>
      <GradePicker grade={grade} onPick={setGrade} />
      <GameButton onPress={() => updateProfile({ ready: true, name: name.trim() || "Oyuncu", grade })} className="mt-2 !text-2xl">
        Başla
      </GameButton>
      </div>
    </Frame>
  );
}

function GradePicker({ grade, onPick }: { grade: Grade; onPick: (g: Grade) => void }) {
  return (
    <div className="-mt-3 grid grid-cols-8 gap-1.5" role="radiogroup" aria-label="Sınıf">
      {([1, 2, 3, 4, 5, 6, 7, 8] as Grade[]).map((g) => (
        <button
          key={g}
          type="button"
          role="radio"
          aria-checked={grade === g}
          onClick={() => {
            tap();
            onPick(g);
          }}
          className={`rounded-xl py-2.5 text-xl font-bold ${grade === g ? "bg-kehribar text-ink-950" : "bg-ink-950 text-ink-300"}`}
        >
          {g}
        </button>
      ))}
    </div>
  );
}

/** Oyun kartlarının görünüşü ve tek satırlık ipucu. Renkler sahnelerin kendi belirteçleridir. */
const GAME_ART: Record<MobileGameId | "sirayla", { tip: string; from: string; to: string }> = {
  sirayla: { tip: "Her maçta sıradaki oyun gelir.", from: "var(--color-ink-600)", to: "var(--color-ink-800)" },
  basketbol: { tip: "Soruyu bil, mesafeni seç, basılı tut, iğne yeşildeyken bırak!", from: "var(--color-ates)", to: "var(--color-ahsap-koyu)" },
  okculuk: { tip: "Soruyu bil, basılı tutup yayı ger, nişangâh ortadayken bırak! Rüzgâra dikkat.", from: "var(--color-cim-acik)", to: "var(--color-servi)" },
  penalti: { tip: "Soruyu bil, kaleye doğru hızlıca çiz: çizgi köşeyi, hız gücü, kavis falsoyu verir!", from: "var(--color-saha-acik)", to: "var(--color-saha)" },
  "kule-yikmaca": { tip: "Soruyu bil, sapanı geri çek, pencereye nişan al ve bırak!", from: "var(--color-ufuk)", to: "var(--color-tas-koyu)" },
  "halat-cekme": { tip: "Hızlı ve doğru cevapla, ipi kendine çek.", from: "var(--color-camur-parlak)", to: "var(--color-camur-koyu)" },
  "bilgi-yarismasi": { tip: "Sırayla soru. Rakip bilemezse soruyu çal.", from: "var(--color-kobalt)", to: "var(--color-kobalt-deep)" },
  "yedi-bolge": { tip: "Soruyu bil, haritada bölge al, rakip kaleyi kuşat!", from: "var(--color-firuze-deep)", to: "var(--color-ink-800)" },
};

function GameCard({ id, on, onPick }: { id: MobileGameId | "sirayla"; on: boolean; onPick: () => void }) {
  const art = GAME_ART[id];
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => {
        tap();
        onPick();
      }}
      className={`relative flex h-36 w-28 shrink-0 snap-center yatay:h-32 yatay:w-[6.5rem] flex-col items-center justify-end overflow-hidden rounded-3xl pb-2.5 transition-transform ${on ? "scale-100 outline-4 outline-kehribar" : "scale-[0.94] opacity-80"}`}
      style={{ background: `linear-gradient(165deg, ${art.from}, ${art.to})`, transitionDuration: "var(--dur-base)" }}
    >
      <span className="absolute inset-x-0 top-3 grid place-items-center">
        {id === "sirayla" ? (
          <span className="grid size-16 place-items-center rounded-2xl bg-ink-950/45">
            <Shuffle className="size-9 text-cream" strokeWidth={2.5} />
          </span>
        ) : (
          <span className="scale-[1.2] rounded-xl bg-ink-950/45">
            <GameGlyph id={id} selected />
          </span>
        )}
      </span>
      <span className="px-1 text-center text-base leading-tight font-bold text-cream [text-shadow:0_0.1rem_0_rgb(0_0_0/0.45)]">{id === "sirayla" ? "Sırayla" : getGame(id)!.name}</span>
      {on && (
        <span className="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-kehribar text-ink-950">
          <Check className="size-4" strokeWidth={4} />
        </span>
      )}
    </button>
  );
}

function Lobby({ p, busy, notice, onPlay }: { p: Profile; busy: boolean; notice: string | null; onPlay: () => void }) {
  const tier = tierOf(p.rank.step);
  const [openedAt] = useState(() => Date.now());
  // Ders seçimi iki adımlıdır: önce ders, sonra o dersin konusu.
  const [picking, setPicking] = useState<null | "ders" | string>(null);
  // Pencere açıkken geri tuşu pencerede bir adım geri gider (konudan derse, dersten kapanmaya).
  useEffect(() => {
    if (picking === null) return;
    const onBack = (e: Event) => {
      e.preventDefault();
      setPicking((cur) => (cur === "ders" || cur === null ? null : "ders"));
    };
    window.addEventListener(BACK_EVENT, onBack);
    return () => window.removeEventListener(BACK_EVENT, onBack);
  }, [picking]);
  const today = matchesToday(p, openedAt);
  const days = shownStreak(p.streak, openedAt);
  const safe = playedToday(p.streak, openedAt);
  const [chestOpen, setChestOpen] = useState(false);
  const subjects = subjectsFor(p.grade);
  const subject = subjects.find((s) => s.id === p.subject);
  const nextGame = p.game === "sirayla" ? MOBILE_GAMES[p.history.length % MOBILE_GAMES.length] : p.game;
  return (
    <div className="flex min-h-full flex-col gap-3.5 yatay:grid yatay:min-h-[calc(100dvh-1.5rem)] yatay:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] yatay:grid-rows-[auto_1fr] yatay:gap-x-5 yatay:gap-y-2.5">
      {/* Yatay telefonda sol sütun: oyuncu, lig ve günlük görev; sağ sütun: oyun, ders ve OYNA. */}
      <div className="contents yatay:col-start-1 yatay:row-start-1 yatay:flex yatay:flex-col yatay:gap-2.5">
      <header className="flex items-center gap-3">
        <Avatar color={p.color} frame={p.frame} className="size-11" />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-xl font-bold">{p.name}</p>
          <p className="truncate text-sm font-semibold text-ink-300">
            {p.grade}. sınıf{getItem(p.title) && <span className="text-kehribar"> · {getItem(p.title)!.name}</span>}
          </p>
        </div>
        {/* Günlük seri: bugün oynandıysa alev yanar; oynanmadıysa soluktur ve seri tehlikededir. */}
        <p
          className={`flex items-center gap-1 rounded-full bg-ink-950/70 px-3 py-1.5 text-base font-bold ${safe ? "text-ates" : "text-ink-400"}`}
          aria-label={days > 0 ? `${days} günlük seri${safe ? "" : "; bugün oynamazsan seri biter"}` : "Seri yok; bugün bir maç oyna"}
        >
          <Flame className={`size-5 ${safe ? "fill-current" : ""}`} /> {days}
        </p>
        <p className="flex items-center gap-1.5 rounded-full bg-ink-950/70 px-3 py-1.5 text-base font-bold" aria-label={`${p.shields} kalkan`}>
          <Shield className="size-5 fill-firuze text-firuze" /> {p.shields}
        </p>
      </header>

      <motion.div className="flex items-center gap-4 rounded-3xl bg-ink-950/45 p-3.5" initial={{ scale: 0.94, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={spring.enter}>
        <LeagueShield step={p.rank.step} className="size-24 shrink-0 drop-shadow-[0_0.4rem_0_rgb(0_0_0/0.35)] yatay:size-20" />
        <div className="min-w-0 flex-1">
          <p className="text-3xl leading-tight font-bold" style={{ color: tier.color }}>
            {rankName(p.rank.step)}
          </p>
          <LpBar lp={p.rank.step >= TOP_STEP ? 100 : p.rank.lp} color={tier.color} className="mt-1.5" />
          <p className="tabular mt-1.5 text-sm font-semibold text-ink-300">
            {p.rank.guard > 0 ? `Koruma: ${p.rank.guard} maç puan kaybetmezsin` : p.rank.step >= TOP_STEP ? `${p.rank.lp} lig puanı` : `${p.rank.lp} / 100 lig puanı`}
          </p>
        </div>
      </motion.div>
      </div>

      <div className="contents yatay:col-start-2 yatay:row-span-2 yatay:row-start-1 yatay:flex yatay:min-w-0 yatay:flex-col yatay:justify-center yatay:gap-2.5">
      <div className="-mx-4 flex snap-x snap-mandatory gap-2 overflow-x-auto px-4 py-1.5 [scrollbar-width:none] yatay:mx-0 yatay:px-1" role="group" aria-label="Oyun">
        <GameCard id="sirayla" on={p.game === "sirayla"} onPick={() => updateProfile({ game: "sirayla" })} />
        {MOBILE_GAMES.map((g) => (
          <GameCard key={g} id={g} on={p.game === g} onPick={() => updateProfile({ game: g })} />
        ))}
      </div>
      <p className="-mt-1.5 min-h-10 text-center text-base leading-tight text-ink-300 yatay:mt-0 yatay:min-h-0 yatay:truncate">{GAME_ART[p.game].tip}</p>

      <button
        type="button"
        onClick={() => {
          tap();
          setPicking("ders");
        }}
        className="flex items-center gap-3 rounded-2xl bg-ink-950/45 px-4 py-3 text-left"
      >
        <BookOpen className="size-6 shrink-0 text-firuze" />
        <span className="text-base font-semibold text-ink-300">Ders</span>
        <span className="min-w-0 flex-1 text-right leading-tight">
          <span className="block truncate text-lg font-bold">{subject?.name ?? "Karışık"}</span>
          {subject && <span className="block truncate text-sm font-semibold text-ink-300">{unitsFor(subject, p.grade).find((u) => u.id === p.unit)?.title ?? "Tüm konular"}</span>}
        </span>
        <ChevronRight className="size-5 shrink-0 text-ink-400" />
      </button>

      <motion.div animate={busy ? {} : { scale: [1, 1.03, 1] }} transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}>
        <GameButton onPress={onPlay} disabled={busy} className="w-full flex-col !gap-0 !rounded-3xl !py-4">
          <span className="flex items-center gap-3 text-4xl leading-none">
            <Swords className="size-9" strokeWidth={2.5} /> OYNA
          </span>
          <span className="mt-1 text-sm font-bold opacity-75">Dereceli · {getGame(nextGame)!.name}</span>
        </GameButton>
      </motion.div>
      {notice && <p className="text-center text-base font-semibold text-mercan">{notice}</p>}

      </div>

      <div className="contents yatay:col-start-1 yatay:row-start-2 yatay:flex yatay:flex-col yatay:justify-end yatay:gap-2">
      <div className="mt-auto yatay:mt-0" />
      {!safe && days > 0 && <p className="-mb-1 text-center text-sm font-bold text-ates">{days} günlük serin bugün maç oynamazsan biter!</p>}
      <ChestCard p={p} onOpen={() => setChestOpen(true)} />
      <div className="flex items-center gap-3 rounded-2xl bg-ink-950/45 px-4 py-3">
        <Shield className={`size-7 shrink-0 ${today >= QUEST_MATCHES ? "fill-firuze text-firuze" : "text-ink-400"}`} />
        <div className="min-w-0 flex-1">
          <p className="text-base font-bold">{today >= QUEST_MATCHES ? "Günlük görev tamam!" : "Günlük görev: 3 maç oyna, kalkan kazan"}</p>
          <LpBar lp={(Math.min(today, QUEST_MATCHES) / QUEST_MATCHES) * 100} color="var(--color-zumrut)" className="mt-1.5 !h-2" />
        </div>
        <p className="tabular text-base font-bold text-ink-300">
          {Math.min(today, QUEST_MATCHES)}/{QUEST_MATCHES}
        </p>
      </div>
      <p className="text-center text-xs text-ink-400">
        {p.online && onlineConfigured() ? "Rakiplerin gerçek oyunculardır; bulunamazsa bilgisayar oynar." : "Rakipler bilgisayardır. Gerçek rakipler için Profil'den çevrimiçi oyunu aç."}
      </p>

      </div>

      <AnimatePresence>{chestOpen && <ChestOpen key="sandik" onClose={() => setChestOpen(false)} />}</AnimatePresence>

      <Sheet open={picking !== null} title={picking === "ders" ? "Hangi dersten?" : "Hangi konudan?"} onClose={() => setPicking(null)}>
        {picking === "ders" ? (
          <div className="flex flex-col gap-2">
            {[{ id: "karisik", name: "Karışık", note: "Her maçta başka bir ders" }, ...subjects.map((s) => ({ id: s.id, name: s.name, note: `${unitsFor(s, p.grade).length} konu` }))].map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  tap();
                  if (s.id === "karisik") {
                    updateProfile({ subject: "karisik", unit: "hepsi" });
                    setPicking(null);
                  } else setPicking(s.id);
                }}
                className={`flex items-center gap-3 rounded-2xl px-4 py-3 text-left ${p.subject === s.id ? "bg-kehribar text-ink-950" : "bg-ink-850"}`}
              >
                <span className="min-w-0 flex-1 text-lg font-bold">{s.name}</span>
                <span className={`text-sm font-semibold ${p.subject === s.id ? "opacity-70" : "text-ink-400"}`}>{s.note}</span>
                {s.id !== "karisik" && <ChevronRight className="size-5 shrink-0 opacity-60" />}
              </button>
            ))}
          </div>
        ) : (
          picking && (
            <div className="flex flex-col gap-2">
              <button type="button" onClick={() => setPicking("ders")} className="self-start rounded-xl px-1 py-1 text-base font-bold text-firuze">
                ‹ Dersler
              </button>
              {[
                { id: "hepsi", title: "Tüm konular" },
                ...(subjects.find((x) => x.id === picking) ? unitsFor(subjects.find((x) => x.id === picking)!, p.grade) : []),
              ].map((u) => {
                const on = p.subject === picking && p.unit === u.id;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => {
                      tap();
                      updateProfile({ subject: picking, unit: u.id });
                      setPicking(null);
                    }}
                    className={`rounded-2xl px-4 py-3 text-left text-lg font-bold ${on ? "bg-kehribar text-ink-950" : "bg-ink-850"}`}
                  >
                    {u.title}
                  </button>
                );
              })}
            </div>
          )
        )}
      </Sheet>
    </div>
  );
}

function Matchmaking({ active, me, onReady }: { active: NonNullable<Profile["active"]>; me: Profile; onReady: () => void }) {
  const [found, setFound] = useState(false);
  useEffect(() => {
    // Gerçek rakip zaten bulundu (arama lobide yapıldı); bilgisayar rakipte kısa bir arama gösterilir.
    const wait = active.online || active.live ? 700 : 1500;
    const a = window.setTimeout(() => {
      setFound(true);
      sfx.go();
      tap();
    }, wait);
    const b = window.setTimeout(onReady, wait + 2700);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
    };
    // Yalnızca ekran açılırken kurulur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const game = getGame(active.config.gameId)!;
  const subject = getSubject(active.config.subjectId);
  const art = GAME_ART[active.config.gameId as MobileGameId];
  const rival = active.config.teams[1].color;
  return (
    <Frame className="items-center justify-center gap-6 px-6 yatay:gap-2.5 yatay:[&>span:first-child]:hidden">
      <span className="scale-150 rounded-xl" style={{ background: `linear-gradient(165deg, ${art.from}, ${art.to})` }}>
        <GameGlyph id={game.id} selected />
      </span>
      <p className="mt-2 text-center text-3xl font-bold">{game.name}</p>
      <p className="-mt-5 text-center text-lg font-semibold text-ink-300">{subject?.name}</p>
      <div className="flex w-full items-center justify-between gap-3 yatay:max-w-2xl">
        <motion.div className="flex min-w-0 flex-1 flex-col items-center gap-2" initial={{ x: -80, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={spring.enter}>
          <Avatar color={me.color} frame={me.frame} className="size-20" />
          <p className="max-w-full truncate text-xl font-bold" style={{ color: TEAM_STYLES[me.color].base }}>
            {me.name}
          </p>
          <p className="text-sm font-semibold text-ink-300">{rankName(me.rank.step)}</p>
        </motion.div>
        <motion.p className="text-5xl font-bold text-kehribar" animate={found ? { scale: [1, 1.5, 1] } : {}} transition={{ duration: 0.5 }}>
          VS
        </motion.p>
        <div className="flex min-w-0 flex-1 flex-col items-center gap-2">
          {found ? (
            <motion.div className="flex max-w-full flex-col items-center gap-2" initial={{ x: 80, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={spring.celebrate}>
              <TeamEmblem color={rival} className="size-20" />
              <p className="max-w-full truncate text-xl font-bold" style={{ color: TEAM_STYLES[rival].base }}>
                {active.opponent}
              </p>
              <p className="text-sm font-semibold text-ink-300">{active.live ? rankName(active.live.step) : active.online ? rankName(active.online.step) : "Bilgisayar rakip"}</p>
              {active.live ? (
                <p className="-mt-1.5 rounded-full bg-mercan px-2.5 py-0.5 text-xs font-bold text-ink-950">● CANLI</p>
              ) : (
                active.online && <p className="-mt-1.5 rounded-full bg-ink-700 px-2.5 py-0.5 text-xs font-bold text-ink-300">Kayıt</p>
              )}
            </motion.div>
          ) : (
            <>
              <motion.div className="size-20 rounded-full border-8 border-ink-700 border-t-kehribar" animate={{ rotate: 360 }} transition={{ duration: 0.9, repeat: Infinity, ease: "linear" }} />
              <p className="text-xl font-bold text-ink-300">Aranıyor…</p>
              <p className="text-sm text-transparent">.</p>
            </>
          )}
        </div>
      </div>
      {active.forFriend && (
        <p className="-mt-2 rounded-2xl bg-ink-950/60 px-4 py-2.5 text-center text-base font-semibold text-kehribar">
          {active.forFriend.name} henüz maç oynamadı. Sen oyna; maçın ona meydan okuma olarak gidecek.
        </p>
      )}
      <Panel className="w-full text-center yatay:max-w-2xl yatay:!py-2">
        <p className="text-sm font-bold tracking-wide text-ink-400 uppercase">Nasıl oynanır</p>
        <p className="mt-1 text-lg leading-snug font-semibold">{art.tip}</p>
      </Panel>
      {found && !active.live && (
        <button type="button" onClick={onReady} className="text-base font-bold text-kehribar underline">
          Hemen başla
        </button>
      )}
    </Frame>
  );
}

function Match({
  active,
  onResult,
  onQuit,
  backRef,
}: {
  active: NonNullable<Profile["active"]>;
  onResult: (r: SoloResult) => void;
  onQuit: () => void;
  /** Geri tuşu: maçtan çıkma sorusunu açar ya da kapatır. */
  backRef: React.RefObject<(() => void) | null>;
}) {
  const { config } = active;
  const pool = useGradePool(config.subjectId, config.grade, { includeHidden: true });
  const deck = useMemo(() => (pool ? deckFromIds(pool, config.deckIds, config.seed) : null), [pool, config]);
  const [sound, setSound] = useState(isSoundOn);
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    backRef.current = () => setConfirming((c) => !c);
    return () => {
      backRef.current = null;
    };
  }, [backRef]);
  const stage3d = useStage3d();
  // Maç boyunca aynı nesne kalmalı: oyun ekranı sonucu bir kez bildirir.
  const [handlers] = useState(() => ({ onResult }));
  // Canlı maç: rakibin hamleleri bağlantıdan gelir; her yeni hamlede oyun yeniden çizilir.
  const session = active.live ? liveSession(active.live.room) : null;
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!session) return;
    session.begin();
    return session.subscribe(() => setVersion(session.version));
  }, [session]);
  const connected = Boolean(session && !session.lost);
  // Oyuncunun hamleleri: maç bitince sunucuya yazılır ve başka oyunculara rakip olur; canlı maçta rakibe de gider.
  const [trace] = useState(() => new Map<string, Move>());
  const solo = useMemo<SoloMode>(
    () => ({
      bot: { skill: active.skill, trace: session ? { ...session.remote } : active.online?.trace },
      onResult: (r) => {
        session?.end();
        handlers.onResult({ ...r, trace: Object.fromEntries(trace) });
      },
      record: (key: string, move: Move) => {
        // Eşgüdüm hamleleri (pas, onay, geç) yalnızca rakibe gider; maç kaydına yazılmaz.
        if (isSyncMove(key)) return void session?.send(key, move);
        if (trace.has(key)) return;
        trace.set(key, move);
        session?.send(key, move);
      },
      ...(active.live ? { live: { connected, host: active.live.host } } : {}),
    }),
    // `version`: rakipten yeni hamle geldi.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [active.skill, active.online, active.live, handlers, trace, session, connected, version],
  );
  const quit = () => {
    session?.end(true);
    onQuit();
  };
  const Screen = GAME_SCREENS[config.gameId];
  // 3D düğmesi yalnızca üç boyutlu sahnesi olan oyunlarda görünür.
  const has3d = stage3d.available && Boolean(getGame(config.gameId)?.scene3d);
  return (
    // Alttaki düğmeler (Sonuçlar, Devam, kaleci seçimi) telefonun gezinme çubuğunun altında kalmasın.
    <div className="board relative flex h-dvh flex-col overflow-hidden bg-ink-900 pb-[env(safe-area-inset-bottom)]">
      {/* Yatay telefonda üst çubuk yer kaplamaz: düğmeler sahnenin köşelerinde yüzer. */}
      <header className="relative z-20 flex h-12 shrink-0 items-center gap-2 px-3 pt-[env(safe-area-inset-top)] yatay:pointer-events-none yatay:absolute yatay:inset-x-0 yatay:top-0 yatay:z-30 yatay:px-[max(0.5rem,env(safe-area-inset-left))] yatay:*:pointer-events-auto yatay:[&>p]:invisible">
        <button type="button" aria-label="Maçtan çık" onClick={() => setConfirming(true)} className="grid size-10 place-items-center rounded-xl text-ink-300">
          <X className="size-6" />
        </button>
        {has3d && <span className="size-10" aria-hidden />}
        <p className="flex-1 truncate text-center text-base font-bold text-ink-300">
          {getGame(config.gameId)!.name} · {getSubject(config.subjectId)?.shortName}
        </p>
        {has3d && (
          <button
            type="button"
            aria-label={stage3d.enabled ? "3D sahneyi kapat" : "3D sahneyi aç"}
            aria-pressed={stage3d.enabled}
            onClick={() => setStage3dPref(stage3d.enabled ? "kapali" : "acik")}
            className={`grid size-10 place-items-center rounded-xl ${stage3d.enabled ? "text-firuze" : "text-ink-400"}`}
          >
            <Box className="size-5" />
          </button>
        )}
        <button
          type="button"
          aria-label={sound ? "Sesi kapat" : "Sesi aç"}
          onClick={() => {
            setSoundOn(!sound);
            setSound(!sound);
          }}
          className="grid size-10 place-items-center rounded-xl text-ink-300"
        >
          {sound ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
        </button>
      </header>
      {active.live && !connected && (
        <p className="relative z-20 mx-3 rounded-xl bg-mercan/20 px-3 py-1.5 text-center text-sm font-bold text-mercan" role="status">
          Rakibinin bağlantısı koptu; maçı bilgisayar sürdürüyor.
        </p>
      )}
      <main className="relative z-10 flex min-h-0 flex-1 flex-col">
        {deck && Screen && (
          <Suspense fallback={null}>
            <Screen key={config.sessionId} config={config} deck={deck} onExit={quit} onRestart={quit} solo={solo} />
          </Suspense>
        )}
      </main>
      {confirming && (
        <div className="absolute inset-0 z-30 grid place-items-center bg-ink-950/80 px-6" role="dialog" aria-modal aria-label="Maçtan çık">
          <Panel className="flex w-full max-w-sm flex-col gap-3">
            <p className="text-2xl font-bold">Maçtan çıkılsın mı?</p>
            <p className="text-base text-ink-300">Maç iptal olur; lig puanın değişmez.</p>
            <div className="mt-1 grid grid-cols-2 gap-3">
              <GameButton tone="ghost" onPress={() => setConfirming(false)}>
                Devam et
              </GameButton>
              <GameButton tone="red" onPress={quit}>
                Çık
              </GameButton>
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}

function MatchEnd({
  flow,
  me,
  busy,
  onAgain,
  onRematch,
  onLobby,
  onStudy,
}: {
  flow: Extract<Flow, { kind: "result" }>;
  me: Profile;
  busy: boolean;
  onAgain: () => void;
  /** Canlı maçtan sonra: aynı arkadaşla aynı oyunu yeniden oyna. */
  onRematch?: () => void;
  onLobby: () => void;
  onStudy: (unit: string) => void;
}) {
  const { outcome, before, result } = flow;
  const kind = outcome.record.outcome;
  const after = me.rank;
  const tier = tierOf(after.step);
  // Çubuk önce eski puanda görünür, sonra yenisine dolar.
  const [shown, setShown] = useState(outcome.promoted || outcome.demoted ? 0 : before.lp);
  useEffect(() => {
    const id = window.setTimeout(() => setShown(after.lp), 500);
    if (kind === "win") {
      sfx.win();
      confetti({ particleCount: outcome.promoted ? 160 : 80, spread: 90, startVelocity: 42, origin: { x: 0.5, y: 0.3 }, colors: [tier.color, "var(--color-cream)", "var(--color-kobalt)"].map(cssColor), disableForReducedMotion: true });
    }
    return () => window.clearTimeout(id);
    // Yalnızca ekran açılırken çalışır.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Kazanılan puan sıfırdan sayarak gelir.
  const [counted, setCounted] = useState(0);
  useEffect(() => {
    const start = performance.now() + 500;
    let raf = requestAnimationFrame(function step(now: number) {
      const k = Math.max(0, Math.min(1, (now - start) / 700));
      setCounted(Math.round(outcome.delta * k));
      if (k < 1) raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [outcome.delta]);
  const [ceremony, setCeremony] = useState(outcome.promoted);
  const streak = winStreak(me);
  const rival = flow.rival;

  const mine = result.log.filter((l) => l.teamId === PLAYER_ID);
  const rightCount = mine.filter((l) => l.correct).length;
  const missed = [...new Set(mine.filter((l) => !l.correct).map((l) => l.questionId))].flatMap((id) => result.deck.find((q) => q.id === id) ?? []);
  const weak = weakUnits(addStats({}, mine), 1)[0] ?? (missed[0] ? { unit: missed[0].unit, right: 0, total: 1 } : null);
  const title = kind === "win" ? "GALİBİYET!" : kind === "loss" ? "YENİLGİ" : "BERABERE";

  return (
    <Frame>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-4">
        <motion.h1
          className={`text-center text-[2.6rem] leading-tight font-bold whitespace-nowrap ${kind === "win" ? "text-kehribar" : kind === "loss" ? "text-ink-300" : "text-cream"}`}
          initial={{ scale: 0.4, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={spring.celebrate}
        >
          {title}
        </motion.h1>
        <div className="flex items-center justify-center gap-4">
          <Avatar color={me.color} frame={me.frame} className="size-10" />
          <p className={`tabular font-bold whitespace-nowrap ${String(result.score[0]).length + String(result.score[1]).length > 4 ? "text-4xl" : "text-5xl"}`}>
            {result.score[0]} <span className="text-ink-400">–</span> {result.score[1]}
          </p>
          <TeamEmblem color={rival} className="size-10" />
        </div>
        <div className="-mt-1 flex flex-wrap items-center justify-center gap-2 text-base font-bold">
          {mine.length > 0 && (
            <span className="flex items-center gap-1.5 rounded-full bg-ink-950/60 px-3 py-1">
              <Check className="size-4 text-zumrut" strokeWidth={4} /> {rightCount}/{mine.length} doğru
            </span>
          )}
          {kind === "win" && streak >= 2 && (
            <span className="flex items-center gap-1.5 rounded-full bg-ink-950/60 px-3 py-1 text-ates">
              <Flame className="size-4 fill-current" /> {streak} maçlık seri
            </span>
          )}
          {outcome.streakGrew && (
            <motion.span className="flex items-center gap-1.5 rounded-full bg-ates px-3 py-1 text-ink-950" initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ ...spring.celebrate, delay: 0.5 }}>
              <Flame className="size-4 fill-current" /> {outcome.streakDays} günlük seri!
            </motion.span>
          )}
          {outcome.chestsEarned > 0 ? (
            <motion.span className="rounded-full bg-kehribar px-3 py-1 text-ink-950" initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ ...spring.celebrate, delay: 0.7 }}>
              Sandık kazandın! Lobide aç
            </motion.span>
          ) : (
            kind === "win" && <span className="rounded-full bg-ink-950/60 px-3 py-1 text-ink-300">Sandığa {CHEST_WINS - me.chestProgress} galibiyet</span>
          )}
        </div>

        <Panel className="flex items-center gap-4">
          <LeagueShield step={after.step} className="size-16 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <p className="flex-1 text-xl font-bold" style={{ color: tier.color }}>
                {rankName(after.step)}
              </p>
              <p className={`tabular text-xl font-bold ${outcome.delta > 0 ? "text-zumrut" : outcome.delta < 0 ? "text-mercan" : "text-ink-300"}`}>
                {counted > 0 ? "+" : ""}
                {counted} puan
              </p>
            </div>
            <LpBar lp={after.step >= TOP_STEP ? 100 : shown} color={tier.color} className="mt-2" />
            <p className="mt-1.5 text-sm font-semibold text-ink-300">
              {outcome.promoted
                ? `Basamak atladın! ${GUARD_MATCHES} maç boyunca puan kaybetmezsin.`
                : outcome.demoted
                  ? "Bir basamak düştün. Geri almak için bir galibiyet yeter."
                  : outcome.guarded
                    ? "Yeni basamak koruması: puan kaybetmedin."
                    : outcome.shieldUsed
                      ? "Kalkanın kaybını yarıya indirdi."
                      : kind === "loss" && after.step < SAFE_BELOW && after.lp === 0
                        ? "Bronz ve Gümüş'te lig düşmez."
                        : `${after.lp} / 100 lig puanı`}
            </p>
            {outcome.questDone && <p className="mt-1 text-sm font-bold text-firuze">Günlük görev tamam: bir kalkan kazandın!</p>}
          </div>
        </Panel>

        {weak && findUnit(weak.unit) && (
          <Panel>
            <p className="text-sm font-bold tracking-wide text-ink-300 uppercase">Zayıf konun</p>
            <p className="mt-0.5 text-xl font-bold">{findUnit(weak.unit)!.title}</p>
            <GameButton tone="green" className="mt-3 w-full" onPress={() => onStudy(weak.unit)}>
              <BookOpen className="size-5" /> 2 dakika çalış, kalkan kazan
            </GameButton>
          </Panel>
        )}

        {missed.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-lg font-bold">Yanlışların ({missed.length})</p>
            <p className="-mt-1 text-sm text-ink-300">Bu sorular yarın Çalış bölümünde yeniden karşına çıkacak.</p>
            {missed.map((q) => (
              <div key={q.id} className="rounded-2xl bg-ink-850 p-3.5">
                <p className="text-base font-semibold">{q.prompt}</p>
                <p className="mt-1.5 flex items-start gap-1.5 text-base font-bold text-zumrut">
                  <Check className="mt-0.5 size-5 shrink-0" strokeWidth={3} />
                  {q.options[q.correctIndex]}
                </p>
                <p className="mt-1 text-sm text-ink-300">{q.explanation}</p>
              </div>
            ))}
          </div>
        )}
      </div>
      <AnimatePresence>
        {ceremony && (
          <motion.div
            key="toren"
            className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-ink-950/92 px-6 text-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="dialog"
            aria-modal
            aria-label="Basamak atladın"
          >
            <motion.p className="text-lg font-bold tracking-[0.25em] text-ink-300" initial={{ y: -20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.2 }}>
              YENİ BASAMAK
            </motion.p>
            <motion.div initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ ...spring.celebrate, delay: 0.35 }}>
              <LeagueShield step={after.step} className="size-52 drop-shadow-[0_0.8rem_0_rgb(0_0_0/0.4)]" />
            </motion.div>
            <motion.p className="text-5xl font-bold" style={{ color: tier.color }} initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ ...spring.celebrate, delay: 0.7 }}>
              {rankName(after.step)}
            </motion.p>
            <p className="text-lg text-ink-300">{GUARD_MATCHES} maç boyunca puan kaybetmezsin.</p>
            <GameButton onPress={() => setCeremony(false)} className="mt-2 w-full max-w-xs !text-2xl">
              Harika!
            </GameButton>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="grid shrink-0 grid-cols-[1fr_1.4fr] gap-3 bg-ink-950 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <GameButton tone="ghost" onPress={onLobby}>
          Lobi
        </GameButton>
        {onRematch ? (
          <GameButton tone="green" onPress={onRematch}>
            <RotateCcw className="size-5" strokeWidth={3} /> Rövanş{flow.friend ? `: ${flow.friend.nickname}` : ""}
          </GameButton>
        ) : (
          <GameButton onPress={onAgain} disabled={busy}>
            <RotateCcw className="size-5" strokeWidth={3} /> Tekrar oyna
          </GameButton>
        )}
      </div>
    </Frame>
  );
}

function LeagueTab({ p }: { p: Profile }) {
  const current = Math.min(TIERS.length - 1, Math.floor(p.rank.step / 3));
  return (
    <div className="flex flex-col gap-4 yatay:block yatay:columns-2 yatay:gap-6 yatay:[&>*]:mb-3 yatay:[&>*]:w-full yatay:[&>*]:break-inside-avoid yatay:[&>h1]:[column-span:all]">
      <h1 className="text-3xl font-bold">Lig</h1>
      <div className="flex flex-col gap-2">
        {[...TIERS.keys()].reverse().map((i) => {
          const t = TIERS[i];
          const here = i === current;
          return (
            <div key={t.id} className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 ${here ? "bg-ink-700 outline-2 outline-kehribar" : "bg-ink-850"} ${i > current ? "opacity-60" : ""}`}>
              <LeagueShield step={Math.min(TOP_STEP, i * 3 + (here ? p.rank.step % 3 : 2))} className="size-11 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-xl font-bold" style={{ color: t.color }}>
                  {here ? rankName(p.rank.step) : t.name}
                </p>
                {here && (
                  <>
                    <LpBar lp={p.rank.step >= TOP_STEP ? 100 : p.rank.lp} color={t.color} className="mt-1" />
                    <p className="mt-1 text-sm font-semibold text-ink-300">{p.rank.step >= TOP_STEP ? `${p.rank.lp} puan` : `Sıradaki basamağa ${100 - p.rank.lp} puan`}</p>
                  </>
                )}
              </div>
              {here && <span className="rounded-lg bg-kehribar px-2 py-0.5 text-sm font-bold text-ink-950">Sen</span>}
            </div>
          );
        })}
      </div>
      <Panel className="text-base text-ink-300">
        <p>Galibiyet lig puanı kazandırır, 100 puanda basamak atlarsın.</p>
        <p className="mt-1.5">{"Bronz ve Gümüş'te lig düşmez. Kalkan, yenilgide kaybı yarıya indirir."}</p>
      </Panel>
      {p.online && onlineConfigured() && <OnlineBoard p={p} />}
      <h2 className="text-xl font-bold">Son maçlar</h2>
      {p.history.length === 0 ? (
        <p className="text-base text-ink-300">Henüz maç yok. Ana ekrandan ilk maçına başla.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {[...p.history]
            .reverse()
            .slice(0, 12)
            .map((m) => (
              <li key={m.sessionId} className="flex items-center gap-3 rounded-2xl bg-ink-850 px-3 py-2.5">
                <span className={`grid size-9 shrink-0 place-items-center rounded-xl text-lg font-bold text-ink-950 ${m.outcome === "win" ? "bg-zumrut" : m.outcome === "loss" ? "bg-mercan" : "bg-ink-400"}`}>
                  {m.outcome === "win" ? "G" : m.outcome === "loss" ? "M" : "B"}
                </span>
                <div className="min-w-0 flex-1 leading-tight">
                  <p className="truncate text-base font-bold">
                    {getGame(m.gameId)?.name} · {m.opponent}
                  </p>
                  <p className="tabular text-sm text-ink-300">
                    {m.score[0]} – {m.score[1]} · {getSubject(m.subjectId)?.shortName}
                  </p>
                </div>
                <p className={`tabular text-lg font-bold ${m.delta > 0 ? "text-zumrut" : m.delta < 0 ? "text-mercan" : "text-ink-300"}`}>
                  {m.delta > 0 ? "+" : ""}
                  {m.delta}
                </p>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}

function StudyTab({ p, onStudy, onReview }: { p: Profile; onStudy: (unit: string) => void; onReview: () => void }) {
  const reviews = reviewStore.use();
  const [now] = useState(() => Date.now());
  const due = dueCount(reviews, now);
  const waiting = Object.keys(reviews).length - due;
  const next = nextDue(reviews, now);
  const weak = weakUnits(p.stats, 5).filter((w) => findUnit(w.unit));
  const subject = getSubject(p.subject) ?? subjectsFor(p.grade)[0];
  const units = subject ? unitsFor(subject, p.grade) : [];
  return (
    <div className="flex flex-col gap-4 yatay:block yatay:columns-2 yatay:gap-6 yatay:[&>*]:mb-3 yatay:[&>*]:w-full yatay:[&>*]:break-inside-avoid yatay:[&>h1]:[column-span:all]">
      <h1 className="text-3xl font-bold">Çalış</h1>
      <Panel className="flex items-center gap-3">
        <Shield className="size-9 shrink-0 fill-firuze text-firuze" />
        <p className="text-base text-ink-300">
          {PRACTICE_SIZE} soruluk bir çalışmada en az {PRACTICE_PASS} doğru yap, bir kalkan kazan. En fazla {MAX_SHIELDS} kalkan taşıyabilirsin.
        </p>
      </Panel>
      {(due > 0 || waiting > 0) && (
        <Panel className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <RotateCcw className={`size-9 shrink-0 ${due > 0 ? "text-kehribar" : "text-ink-400"}`} />
            <div className="min-w-0 flex-1">
              <p className="text-lg leading-tight font-bold">{due > 0 ? `${due} yanlışın tekrar bekliyor` : "Yanlışların sırada"}</p>
              <p className="text-sm text-ink-300">
                {due > 0
                  ? "Maçta yanlış yaptığın sorular. Üç kez doğru bilince listeden çıkar."
                  : `${waiting} soru bekliyor; ilki ${next !== null && next - now < 36 * 60 * 60 * 1000 ? "yarın" : "birkaç gün sonra"} gelecek.`}
              </p>
            </div>
          </div>
          {due > 0 && (
            <GameButton tone="green" className="w-full" onPress={onReview}>
              Tekrar et
            </GameButton>
          )}
        </Panel>
      )}
      <h2 className="text-xl font-bold">Zayıf konuların</h2>
      {weak.length === 0 ? (
        <p className="text-base text-ink-300">Henüz zayıf konu görünmüyor. Birkaç maç oynayınca burada çıkar.</p>
      ) : (
        weak.map((w) => <UnitRow key={w.unit} unit={w.unit} note={`${w.total} sorudan ${w.right} doğru`} ratio={w.right / w.total} onStudy={onStudy} />)
      )}
      {units.length > 0 && (
        <>
          <h2 className="text-xl font-bold">{subject!.name}: bütün üniteler</h2>
          {units.map((u) => {
            const s = p.stats[u.id];
            return <UnitRow key={u.id} unit={u.id} note={s ? `${s.total} sorudan ${s.right} doğru` : "Henüz çalışılmadı"} ratio={s ? s.right / s.total : null} onStudy={onStudy} />;
          })}
        </>
      )}
    </div>
  );
}

function UnitRow({ unit, note, ratio, onStudy }: { unit: string; note: string; ratio: number | null; onStudy: (unit: string) => void }) {
  const u = findUnit(unit)!;
  return (
    <button
      type="button"
      onClick={() => {
        tap();
        onStudy(unit);
      }}
      className="flex items-center gap-3 rounded-2xl bg-ink-850 px-3.5 py-3 text-left"
    >
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-ink-400">{u.subject.shortName}</p>
        <p className="text-lg leading-tight font-bold">{u.title}</p>
        <p className={`mt-0.5 text-sm font-semibold ${ratio === null ? "text-ink-400" : ratio < 0.5 ? "text-mercan" : ratio < 0.75 ? "text-kehribar" : "text-zumrut"}`}>{note}</p>
      </div>
      <ChevronRight className="size-6 shrink-0 text-ink-400" />
    </button>
  );
}

function UnitPractice({ unit, grade, onClose }: { unit: string; grade: Grade; onClose: () => void }) {
  const info = findUnit(unit);
  const pool = useGradePool(info?.subject.id ?? "", info?.grade ?? grade);
  const [seed] = useState(randomSeed);
  const questions = useMemo<PlayableQuestion[] | null>(() => {
    if (!pool) return null;
    const own = pool.filter((q) => q.unit === unit && isChoice(q));
    // Bu ünitede tekrarı bekleyen yanlışlar önce gelir.
    const waiting = reviewStore.get();
    const mixed = shuffle(own, createRng(seed));
    return [...mixed.filter((q) => q.id in waiting), ...mixed.filter((q) => !(q.id in waiting))].slice(0, PRACTICE_SIZE).map((q) => toPlayable(q, seed));
  }, [pool, unit, seed]);
  if (!info || !questions) return <Frame className="items-center justify-center text-xl text-ink-300">Yükleniyor…</Frame>;
  return <Practice title={info.title} questions={questions} onClose={onClose} />;
}

/** Yanlışların tekrarı: zamanı gelen sorular, hangi dersten olursa olsun. */
function ReviewPractice({ onClose }: { onClose: () => void }) {
  const [seed] = useState(randomSeed);
  const [questions, setQuestions] = useState<PlayableQuestion[] | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const due = dueReviews(reviewStore.get(), Date.now());
      const found: PlayableQuestion[] = [];
      const gone: string[] = [];
      for (const d of due) {
        const u = findUnit(d.unit);
        const q = u ? (await loadPool(u.subject.id, u.grade)).find((x) => x.id === d.id && isChoice(x)) : undefined;
        if (q) found.push(toPlayable(q, seed));
        else gone.push(d.id);
      }
      // Bankadan kalkan sorular listeden düşer.
      if (gone.length) reviewStore.update((r) => dropReviews(r, gone));
      if (alive) setQuestions(found);
    })();
    return () => {
      alive = false;
    };
  }, [seed]);
  if (!questions) return <Frame className="items-center justify-center text-xl text-ink-300">Yükleniyor…</Frame>;
  return <Practice title="Yanlışlarını tekrar et" questions={questions} review onClose={onClose} />;
}

function Practice({ title, questions, review = false, onClose }: { title: string; questions: PlayableQuestion[]; /** Yanlışların tekrarı: her sorunun kendi ünitesi görünür. */ review?: boolean; onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [answers, setAnswers] = useState<boolean[]>([]);
  const [reward, setReward] = useState<boolean | null>(null);

  const q = questions[index];
  const right = answers.filter(Boolean).length;

  if (!q) {
    return (
      <Frame className="justify-center gap-5 px-6 text-center">
        <p className="text-4xl font-bold">{questions.length === 0 ? (review ? "Tekrar edilecek soru yok" : "Bu ünitede soru yok") : `${right} / ${questions.length} doğru`}</p>
        {review && questions.length > 0 && <p className="text-lg text-ink-300">Doğru bildiklerin birkaç gün sonra bir kez daha gelecek; yanlışlar yarın yeniden karşına çıkar.</p>}
        {reward !== null && (reward || !review) && (
          <motion.div className="flex flex-col items-center gap-2" initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={spring.celebrate}>
            <Shield className={`size-20 ${reward ? "fill-firuze text-firuze" : "text-ink-600"}`} />
            <p className="text-xl font-bold">{reward ? "Kalkan kazandın!" : right >= PRACTICE_PASS ? "Kalkan çantan dolu." : `Kalkan için ${PRACTICE_PASS} doğru gerek. Tekrar dene!`}</p>
          </motion.div>
        )}
        <GameButton onPress={onClose}>Tamam</GameButton>
      </Frame>
    );
  }

  const answer = (option: number) => {
    if (picked !== null) return;
    const ok = option === q.correctIndex;
    if (ok) sfx.correct();
    else sfx.wrong();
    setPicked(option);
    setAnswers((a) => [...a, ok]);
    // Tekrarı bekleyen soru doğruysa aralığı açılır; yanlış yapılan soru yarın yeniden gelir.
    const now = clock();
    reviewStore.update((r) => (q.id in r ? gradeReview(r, q.id, ok, now) : ok ? r : addMisses(r, [{ id: q.id, unit: q.unit }], now)));
  };
  const next = () => {
    const last = index + 1 >= questions.length;
    if (last) {
      const me = getProfile();
      const earned = right >= PRACTICE_PASS && me.shields < MAX_SHIELDS;
      updateProfile({
        stats: addStats(
          me.stats,
          answers.map((correct, i) => ({ unit: questions[i].unit, correct })),
        ),
        shields: me.shields + (earned ? 1 : 0),
      });
      setReward(earned);
      if (earned) sfx.win();
    }
    setPicked(null);
    setIndex(index + 1);
  };

  return (
    <Frame>
      <header className="flex shrink-0 items-center gap-3 px-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button type="button" aria-label="Çalışmayı kapat" onClick={onClose} className="grid size-10 place-items-center rounded-xl text-ink-300">
          <X className="size-6" />
        </button>
        <LpBar lp={(index / questions.length) * 100} color="var(--color-zumrut)" className="flex-1" />
        <p className="tabular w-12 text-right text-base font-bold text-ink-300">
          {index + 1}/{questions.length}
        </p>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4">
        <p className="text-sm font-bold text-ink-400">{review ? (findUnit(q.unit)?.title ?? title) : title}</p>
        <h1 className={`leading-tight font-bold text-balance ${q.prompt.length > 90 ? "text-xl" : "text-2xl"}`}>{q.prompt}</h1>
        <div className="mt-1 flex flex-col gap-2.5">
          {q.options.map((text, i) => {
            const tone = picked === null ? "idle" : i === q.correctIndex ? "ok" : i === picked ? "bad" : "dim";
            return (
              <button
                key={i}
                type="button"
                disabled={picked !== null}
                onClick={() => answer(i)}
                className={`pressable rounded-2xl px-4 py-3.5 text-left text-lg leading-tight font-semibold ${
                  tone === "ok" ? "bg-zumrut text-ink-950" : tone === "bad" ? "bg-mercan text-ink-950" : tone === "dim" ? "bg-ink-850 text-ink-400" : "bg-ink-800 text-cream"
                }`}
              >
                {text}
              </button>
            );
          })}
        </div>
        <AnimatePresence>
          {picked !== null && (
            <motion.p className="rounded-2xl bg-ink-950/70 p-3.5 text-base text-ink-300" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
              {q.explanation}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
      <div className="shrink-0 bg-ink-950 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <GameButton onPress={next} disabled={picked === null} className="w-full">
          {index + 1 >= questions.length ? "Bitir" : "Sonraki"}
        </GameButton>
      </div>
    </Frame>
  );
}

function ProfileTab({ p }: { p: Profile }) {
  const [confirming, setConfirming] = useState(false);
  const [sound, setSound] = useState(isSoundOn);
  const stage3d = useStage3d();
  const wins = p.history.filter((m) => m.outcome === "win").length;
  const totals = Object.values(p.stats).reduce((a, s) => ({ right: a.right + s.right, total: a.total + s.total }), { right: 0, total: 0 });
  return (
    <div className="flex flex-col gap-4 yatay:block yatay:columns-2 yatay:gap-6 yatay:[&>*]:mb-3 yatay:[&>*]:w-full yatay:[&>*]:break-inside-avoid yatay:[&>h1]:[column-span:all]">
      <h1 className="text-3xl font-bold">Profil</h1>
      <div className="flex items-center gap-4 rounded-3xl bg-ink-950/45 p-4">
        <Avatar color={p.color} frame={p.frame} className="size-16" />
        <div className="min-w-0 flex-1">
          <label className="text-sm font-bold text-ink-300" htmlFor="profil-ad">
            Takma ad
          </label>
          <input id="profil-ad" value={p.name} maxLength={NAME_MAX} autoComplete="off" onChange={(e) => updateProfile({ name: cleanName(e.target.value) })} className="mt-1 w-full rounded-xl bg-ink-950 px-3 py-2 text-xl font-bold text-cream" />
        </div>
      </div>
      <p className="text-base font-bold text-ink-300">Amblemin</p>
      <div className="-mt-2 grid grid-cols-4 gap-2" role="radiogroup" aria-label="Amblem">
        {TEAM_ORDER.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={p.color === c}
            aria-label={TEAM_STYLES[c].label}
            onClick={() => {
              tap();
              updateProfile({ color: c });
            }}
            className={`grid place-items-center rounded-2xl py-3 ${p.color === c ? "bg-ink-700 outline-3 outline-kehribar" : "bg-ink-850"}`}
          >
            <TeamEmblem color={c} className="size-10" />
          </button>
        ))}
      </div>
      <p className="text-base font-bold text-ink-300">Sınıf</p>
      <GradePicker grade={p.grade} onPick={(grade) => updateProfile({ grade, subject: "karisik", unit: "hepsi" })} />
      <Collection p={p} />
      <div className="grid grid-cols-3 gap-2">
        {[
          [p.history.length, "maç"],
          [wins, "galibiyet"],
          [totals.total ? `%${Math.round((totals.right / totals.total) * 100)}` : "–", "doğru"],
        ].map(([value, label]) => (
          <Panel key={label} className="!p-3 text-center">
            <p className="tabular text-3xl font-bold">{value}</p>
            <p className="text-sm font-semibold text-ink-300">{label}</p>
          </Panel>
        ))}
      </div>
      <Toggle
        label="Ses"
        on={sound}
        onChange={(next) => {
          setSoundOn(next);
          setSound(next);
        }}
      />
      {stage3d.available && <Toggle label="3D sahne (yavaşsa kapat)" on={stage3d.enabled} onChange={(next) => setStage3dPref(next ? "acik" : "kapali")} />}
      {onlineConfigured() && <OnlineSettings p={p} />}
      {!isNative() && (
        <Link href="/" className="rounded-2xl bg-ink-850 px-4 py-3 text-lg font-bold">
          Tahta sürümüne git
        </Link>
      )}
      {confirming ? (
        <Panel className="flex flex-col gap-3">
          <p className="text-lg font-bold">Lig, kalkanlar ve geçmiş silinsin mi?</p>
          <div className="grid grid-cols-2 gap-3">
            <GameButton tone="ghost" onPress={() => setConfirming(false)}>
              Vazgeç
            </GameButton>
            <GameButton tone="red" onPress={resetProfile}>
              Sil
            </GameButton>
          </div>
        </Panel>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className="self-start rounded-xl px-2 py-1 text-base font-semibold text-ink-400 underline">
          Kaydı sıfırla
        </button>
      )}
      <p className="text-center text-xs text-ink-500">
        OynaBil {APP_VERSION} · {onlineConfigured() ? "çevrimiçi" : "çevrimdışı"}
      </p>
    </div>
  );
}
