"use client";

import { z } from "zod";
import type { Grade } from "@/core/model";
import type { Trace } from "@/games/shared/solo";
import type { GameConfig, TeamColor } from "@/games/types";
import type { Outcome } from "@/mobile/league";
import { forget, online, withTimeout } from "./client";
import { APP_VERSION, cleanName } from "./config";

/**
 * Çevrimiçi işlemler. Hepsi sessizce başarısız olur: ağ yoksa ya da sunucu cevap vermezse maç
 * bilgisayar rakiple sürer, sonuç telefonda kalır. Başka oyunculardan gelen veri (kayıt, takma ad)
 * güvenilmezdir; şemadan geçmeyen kayıt kullanılmaz.
 */

const GAMES = ["basketbol", "okculuk", "penalti", "kule-yikmaca", "halat-cekme", "bilgi-yarismasi", "yedi-bolge"] as const;
const COLORS = ["kobalt", "mercan", "zumrut", "kehribar"] as const;

const moveSchema = z.object({ t: z.number().finite().min(0).max(180_000), v: z.array(z.number().finite()).max(6) });
const traceSchema = z.record(z.string().max(40), moveSchema).refine((t) => Object.keys(t).length <= 400);
const configSchema = z.object({
  seed: z.number().int(),
  deckIds: z.array(z.string().max(80)).min(1).max(300),
  unitIds: z.array(z.string().max(80)).max(60),
  settings: z.record(z.string().max(30), z.union([z.number().finite(), z.boolean()])),
});
const rivalSchema = z.object({
  recording_id: z.string().uuid(),
  game_id: z.enum(GAMES),
  subject_id: z.string().min(1).max(40),
  grade: z.number().int().min(1).max(12).optional(),
  config: configSchema,
  trace: traceSchema,
  mmr: z.number().int(),
  nickname: z.string().min(1).max(16),
  color: z.enum(COLORS),
  step: z.number().int().min(0).max(15),
});

export type RecordedConfig = z.infer<typeof configSchema>;
export type OnlineRival = {
  recordingId: string;
  gameId: (typeof GAMES)[number];
  subjectId: string;
  /** Kaydın sınıfı: arkadaş maçında soru havuzu buna göre seçilir. */
  grade: number | null;
  config: RecordedConfig;
  trace: Trace;
  mmr: number;
  nickname: string;
  color: TeamColor;
  step: number;
};

/** Sunucudan gelen rakip satırını doğrular; bozuksa `null`. */
export function parseRival(row: unknown): OnlineRival | null {
  const r = rivalSchema.safeParse(row);
  if (!r.success) return null;
  const d = r.data;
  return { recordingId: d.recording_id, gameId: d.game_id, subjectId: d.subject_id, grade: d.grade ?? null, config: d.config, trace: d.trace, mmr: d.mmr, nickname: d.nickname, color: d.color, step: d.step };
}

/** Kayda yazılacak maç ayarı: maçı başka bir telefonda aynen kurmaya yeter, takım adları yazılmaz. */
export function recordedConfig(c: GameConfig): RecordedConfig {
  const settings: RecordedConfig["settings"] = {};
  for (const [k, v] of Object.entries(c.settings)) if (typeof v === "number" || typeof v === "boolean") settings[k] = v;
  return { seed: c.seed, deckIds: [...c.deckIds], unitIds: [...c.unitIds], settings };
}

type PlayerSync = { name: string; grade: Grade; color: TeamColor; rank?: { step: number; lp: number; mmr: number }; outcome?: Outcome };

/** Oyuncu kaydını açar ya da günceller; maç bittiyse lig durumunu da yazar. */
export async function syncPlayer(p: PlayerSync): Promise<boolean> {
  const c = await online();
  if (!c) return false;
  const nickname = cleanName(p.name).trim();
  const r = await withTimeout(
    c.rpc("sync_player", {
      p_nickname: nickname.length >= 2 ? nickname : "Oyuncu",
      p_grade: p.grade,
      p_color: p.color,
      p_step: p.outcome ? p.rank?.step : null,
      p_lp: p.outcome ? Math.min(200, Math.max(0, Math.round(p.rank?.lp ?? 0))) : null,
      p_mmr: p.outcome ? Math.round(p.rank?.mmr ?? 1000) : null,
      p_outcome: p.outcome ?? null,
    }),
  );
  return Boolean(r && !r.error);
}

/** Benzer güçte, aynı sınıftan bir oyuncunun kaydını bulur. */
export async function findRival(grade: Grade, gameId: string | null, subjectId: string | null): Promise<OnlineRival | null> {
  const c = await online();
  if (!c) return null;
  const r = await withTimeout(c.rpc("find_rival", { p_grade: grade, p_game: gameId, p_subject: subjectId }));
  if (!r || r.error || !Array.isArray(r.data) || r.data.length === 0) return null;
  return parseRival(r.data[0]);
}

/** Biten maçın kaydını yükler: başka oyunculara rakip olur. */
export async function uploadRecording(m: {
  config: GameConfig;
  trace: Trace;
  score: [number, number];
  outcome: Outcome;
  mmr: number;
  step: number;
  /** Kayıt bu arkadaşa meydan okuma olarak gider. */
  forFriend?: string;
  /** Maç bu kayda karşı oynandı (aynı sorular): kayıt ilk kaydın sahibine rakip olmaz. */
  rematchOf?: string;
}): Promise<boolean> {
  if (Object.keys(m.trace).length === 0) return false;
  const c = await online();
  if (!c) return false;
  const { data } = await c.auth.getSession();
  const id = data.session?.user.id;
  if (!id) return false;
  const r = await withTimeout(
    c.from("recordings").insert({
      player_id: id,
      game_id: m.config.gameId,
      subject_id: m.config.subjectId,
      grade: m.config.grade,
      config: recordedConfig(m.config),
      trace: m.trace,
      score: m.score,
      outcome: m.outcome,
      mmr: Math.round(m.mmr),
      step: m.step,
      app_version: APP_VERSION,
      for_friend: m.forFriend ?? null,
      rematch_of: m.rematchOf ?? null,
    }),
  );
  return Boolean(r && !r.error);
}

/** Bir kayda karşı oynanan maçın sonucunu bildirir (kaydın sahibi görür). */
export async function reportDuel(recordingId: string, outcome: Outcome, score: [number, number]): Promise<boolean> {
  const c = await online();
  if (!c) return false;
  const r = await withTimeout(c.rpc("report_duel", { p_recording: recordingId, p_outcome: outcome, p_score: score }));
  return Boolean(r && !r.error);
}

const boardRow = z.object({ rank: z.coerce.number(), nickname: z.string(), color: z.enum(COLORS), grade: z.number(), step: z.number(), lp: z.number(), wins: z.number(), me: z.boolean() });
export type BoardRow = z.infer<typeof boardRow>;

/** Sınıf grubunun sıralaması; oyuncunun kendi satırı ilk ellinin dışında da gelir. */
export async function leaderboard(grade: Grade): Promise<BoardRow[] | null> {
  const c = await online();
  if (!c) return null;
  const r = await withTimeout(c.rpc("leaderboard", { p_grade: grade, p_limit: 50 }));
  if (!r || r.error || !Array.isArray(r.data)) return null;
  return r.data.flatMap((row) => {
    const p = boardRow.safeParse(row);
    return p.success ? [p.data] : [];
  });
}

const challengerRow = z.object({ nickname: z.string(), color: z.enum(COLORS), step: z.number(), outcome: z.enum(["win", "loss", "draw"]), score: z.array(z.number()).length(2), game_id: z.string(), created_at: z.string() });
export type ChallengerRow = z.infer<typeof challengerRow>;

/** Oyuncunun kayıtlarına karşı oynayanlar (sonuç onların gözünden). */
export async function myChallengers(): Promise<ChallengerRow[] | null> {
  const c = await online();
  if (!c) return null;
  const r = await withTimeout(c.rpc("my_challengers", { p_limit: 10 }));
  if (!r || r.error || !Array.isArray(r.data)) return null;
  return r.data.flatMap((row) => {
    const p = challengerRow.safeParse(row);
    return p.success ? [p.data] : [];
  });
}

/** Sunucudaki bütün verileri ve anonim hesabı siler. */
export async function deleteMyData(): Promise<boolean> {
  const c = await online();
  if (!c) return false;
  const r = await withTimeout(c.rpc("delete_me"));
  if (!r || r.error) return false;
  await forget();
  return true;
}

// ---- Arkadaşlar ----

/** Oyuncunun 6 harflik arkadaş kodu (yalnızca kendisi görür). */
export async function myFriendCode(): Promise<string | null> {
  const c = await online();
  if (!c) return null;
  const r = await withTimeout(c.rpc("my_friend_code"));
  return r && !r.error && typeof r.data === "string" ? r.data : null;
}

export type AddFriendResult = { ok: true; name: string } | { ok: false; reason: "yok" | "kendi" | "cok-deneme" | "cok-arkadas" | "ag" };

/** Kodla arkadaş ekler. */
export async function addFriend(code: string): Promise<AddFriendResult> {
  const c = await online();
  if (!c) return { ok: false, reason: "ag" };
  const r = await withTimeout(c.rpc("add_friend", { p_code: code.trim().toUpperCase() }));
  if (!r) return { ok: false, reason: "ag" };
  if (r.error) {
    const m = r.error.message ?? "";
    return { ok: false, reason: m.includes("kendi") ? "kendi" : m.includes("deneme") ? "cok-deneme" : m.includes("arkadaş") ? "cok-arkadas" : "ag" };
  }
  return typeof r.data === "string" ? { ok: true, name: r.data } : { ok: false, reason: "yok" };
}

export async function removeFriend(friendId: string): Promise<boolean> {
  const c = await online();
  if (!c) return false;
  const r = await withTimeout(c.rpc("remove_friend", { p_friend: friendId }));
  return Boolean(r && !r.error);
}

const friendRow = z.object({
  friend_id: z.string().uuid(),
  nickname: z.string(),
  color: z.enum(COLORS),
  grade: z.number(),
  step: z.number(),
  wins: z.coerce.number(),
  losses: z.coerce.number(),
  draws: z.coerce.number(),
  waiting: z.coerce.number(),
});
export type FriendRow = z.infer<typeof friendRow>;

/** Arkadaş listesi: aradaki maçlar ve arkadaşın bekleyen meydan okumaları. */
export async function myFriends(): Promise<FriendRow[] | null> {
  const c = await online();
  if (!c) return null;
  const r = await withTimeout(c.rpc("my_friends"));
  if (!r || r.error || !Array.isArray(r.data)) return null;
  return r.data.flatMap((row) => {
    const p = friendRow.safeParse(row);
    return p.success ? [p.data] : [];
  });
}

const challengeRow = z.object({ recording_id: z.string().uuid(), friend_id: z.string().uuid(), nickname: z.string(), color: z.enum(COLORS), game_id: z.string(), created_at: z.string() });
export type ChallengeRow = z.infer<typeof challengeRow>;

/** Oyuncuya gönderilmiş, henüz oynanmamış meydan okumalar. */
export async function myChallenges(): Promise<ChallengeRow[] | null> {
  const c = await online();
  if (!c) return null;
  const r = await withTimeout(c.rpc("my_challenges"));
  if (!r || r.error || !Array.isArray(r.data)) return null;
  return r.data.flatMap((row) => {
    const p = challengeRow.safeParse(row);
    return p.success ? [p.data] : [];
  });
}

/** Arkadaşın, oyuncunun karşı oynayabileceği kaydı (önce ona gönderilen); yoksa `null`. */
export async function friendRival(friendId: string): Promise<OnlineRival | null> {
  const c = await online();
  if (!c) return null;
  const r = await withTimeout(c.rpc("friend_rival", { p_friend: friendId }));
  if (!r || r.error || !Array.isArray(r.data) || r.data.length === 0) return null;
  return parseRival(r.data[0]);
}
