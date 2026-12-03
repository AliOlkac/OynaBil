"use client";

import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import type { Move, Trace } from "@/games/shared/solo";
import type { TeamColor } from "@/games/types";
import { online } from "./client";
import type { RecordedConfig } from "./api";

/**
 * Canlı maç: iki arkadaş aynı anda, aynı maçı oynar. Supabase Realtime yayın kanalları kullanılır
 * (veritabanına yazılmaz):
 *
 * - `davet:<oyuncu kimliği>`: oyuncunun davet kutusu. Davet eden, arkadaşının kutusuna oda kodunu yollar.
 * - `oda:<kod>`: maçın kanalı. Katılan `katil` der, kuran maçın ayarını `basla` ile yollar; maç boyunca iki
 *   taraf kendi oyuncusunun hamlelerini (`hamle`) ve birkaç saniyede bir bütün hamlelerini (`nabiz`) yollar.
 *   Kaybolan mesaj nabızla yeniden gelir. Uzun süre ses gelmezse bağlantı kopmuş sayılır ve maç
 *   bilgisayarla sürer.
 *
 * Hamlelerin biçimi kayıtlı düelloyla aynıdır (`Move`); oyunlar rakibin hamlesini geldiği gibi oynar.
 */

/** Canlı oynanabilen oyunlar: ortak soru, bilen atar. */
export const LIVE_GAMES = ["yedi-bolge", "penalti", "basketbol", "okculuk", "kule-yikmaca"] as const;
export type LiveGameId = (typeof LIVE_GAMES)[number];
export const isLiveGame = (id: string): id is LiveGameId => (LIVE_GAMES as readonly string[]).includes(id);

/** Bu kadar süre rakipten ses gelmezse bağlantı kopmuş sayılır. */
export const LIVE_SILENCE_MS = 12_000;
const PULSE_MS = 2_000;
const INVITE_REPEAT_MS = 3_000;
/** Davet bu kadar süre cevapsız kalırsa düşer. */
export const INVITE_TTL_MS = 90_000;

/**
 * Canlı maç kurallarının sürümü. İki telefon aynı sürümde değilse maç başlamaz: eski sürüm cevap sırasını
 * başka türlü belirler, iki telefon farklı sonuç görür.
 */
export const LIVE_PROTOCOL = 2;

export type LivePlayer = { id: string; name: string; color: TeamColor; step: number };
/** `subject` ve `grade`: katılan, bu ders ve sınıfta daha önce gördüğü soruları kurana yollar. */
export type Invite = { room: string; game: LiveGameId; from: LivePlayer; at: number; subject?: string; grade?: number; /** Davet edenin kural sürümü. */ v?: number };
/** Davet eden aynı kural sürümünde mi (değilse biri uygulamayı güncellemelidir). */
export const inviteCompatible = (invite: Invite) => invite.v === LIVE_PROTOCOL;
/** Katılanın yolladığı, son gördüğü soruların kimlikleri (en yeniden eskiye). */
export const GUEST_SEEN_MAX = 400;
/** Kuranın yolladığı maç: oyun, ders, sınıf, tohum, deste ve ayarlar. */
export type LiveStart = { gameId: LiveGameId; subjectId: string; grade: number; config: RecordedConfig; host: LivePlayer };

const ROOM_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newRoom = () => Array.from({ length: 8 }, () => ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)]).join("");

/** Bağlı oyuncunun kimliği (anonim hesap). */
export async function myPlayerId(): Promise<string | null> {
  const c = await online();
  if (!c) return null;
  const { data } = await c.auth.getSession();
  return data.session?.user.id ?? null;
}

async function join(c: SupabaseClient, name: string): Promise<RealtimeChannel | null> {
  const ch = c.channel(name, { config: { broadcast: { self: false } } });
  const ok = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), 8000);
    ch.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        clearTimeout(timer);
        resolve(true);
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        clearTimeout(timer);
        resolve(false);
      }
    });
  });
  if (ok) return ch;
  void c.removeChannel(ch);
  return null;
}

const say = (ch: RealtimeChannel, event: string, payload: unknown) => void ch.send({ type: "broadcast", event, payload });

/**
 * Oyuncunun davet kutusunu dinler. Döndürdüğü işlev dinlemeyi bırakır. Davet geri çekilirse
 * `onCancel` oda koduyla çağrılır.
 */
export async function listenInvites(onInvite: (invite: Invite) => void, onCancel: (room: string) => void): Promise<() => void> {
  const c = await online();
  const me = await myPlayerId();
  if (!c || !me) return () => {};
  const ch = c.channel(`davet:${me}`, { config: { broadcast: { self: false } } });
  ch.on("broadcast", { event: "davet" }, ({ payload }) => {
    const inv = payload as Invite;
    if (inv && typeof inv.room === "string" && isLiveGame(inv.game) && inv.from?.name) onInvite(inv);
  });
  ch.on("broadcast", { event: "iptal" }, ({ payload }) => typeof payload?.room === "string" && onCancel(payload.room));
  ch.subscribe();
  return () => void c.removeChannel(ch);
}

/** Bir maçın canlı bağlantısı: rakibin hamleleri, nabız ve kopma. */
export class LiveSession {
  /** Rakibin şimdiye dek gelen hamleleri. */
  readonly remote: Trace = {};
  private readonly mine: Trace = {};
  private lastSeen = Date.now();
  private pulse: number | null = null;
  private watcher: number | null = null;
  private listeners = new Set<() => void>();
  private ended = false;
  /** Rakip maçtan çıktı ya da uzun süredir ses yok. */
  lost = false;
  /** Bağlantının sürümü: her yeni hamlede ve kopmada artar (arayüz yeniden çizilsin). */
  version = 0;

  constructor(
    private readonly c: SupabaseClient,
    private readonly ch: RealtimeChannel,
    readonly host: boolean,
    readonly opponent: LivePlayer,
  ) {
    ch.on("broadcast", { event: "hamle" }, ({ payload }) => this.take(payload?.moves));
    ch.on("broadcast", { event: "nabiz" }, ({ payload }) => this.take(payload?.moves));
    ch.on("broadcast", { event: "cik" }, () => this.lose());
  }

  /** Maç başladı: nabız ve kopma denetimi çalışır. */
  begin() {
    if (this.pulse !== null || this.ended) return;
    this.lastSeen = Date.now();
    this.pulse = window.setInterval(() => say(this.ch, "nabiz", { moves: this.mine }), PULSE_MS);
    this.watcher = window.setInterval(() => {
      if (!this.lost && Date.now() - this.lastSeen > LIVE_SILENCE_MS) this.lose();
    }, 1000);
  }

  private take(moves: unknown) {
    if (this.ended) return;
    this.lastSeen = Date.now();
    if (!moves || typeof moves !== "object") return;
    let changed = false;
    for (const [key, m] of Object.entries(moves as Record<string, Move>)) {
      if (key in this.remote || !m || !Number.isFinite(m.t) || !Array.isArray(m.v) || m.v.length > 6 || !m.v.every(Number.isFinite)) continue;
      this.remote[key] = { t: m.t, v: m.v };
      changed = true;
    }
    if (changed) this.bump();
  }

  private lose() {
    if (this.lost) return;
    this.lost = true;
    this.bump();
  }

  private bump() {
    this.version += 1;
    this.listeners.forEach((l) => l());
  }

  /** Oyuncunun hamlesini rakibe yollar. */
  send(key: string, move: Move) {
    if (key in this.mine) return;
    this.mine[key] = move;
    say(this.ch, "hamle", { moves: { [key]: move } });
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Maç bitti ya da oyuncu çıktı: rakibe haber verilir, kanal kapanır. */
  end(quit = false) {
    if (this.ended) return;
    this.ended = true;
    if (quit) say(this.ch, "cik", {});
    // Son nabız: rakip son hamleleri kaçırdıysa alsın.
    say(this.ch, "nabiz", { moves: this.mine });
    if (this.pulse !== null) window.clearInterval(this.pulse);
    if (this.watcher !== null) window.clearInterval(this.watcher);
    window.setTimeout(() => void this.c.removeChannel(this.ch), 1500);
  }
}

/** Uygulama boyunca süren canlı maçlar (sayfa yenilenince bağlantı düşer, maç bilgisayarla sürer). */
const sessions = new Map<string, LiveSession>();
export const liveSession = (room: string) => sessions.get(room) ?? null;

export type Hosting = {
  room: string;
  /** Davet geri çekilir, kanal kapanır. */
  cancel: () => void;
};

/**
 * Canlı maç kurar ve arkadaşı davet eder. Arkadaş katılınca `onJoined` maçla birlikte çağrılır; reddederse
 * ya da süre dolarsa `onDeclined`. `start` arkadaşa yollanacak maçı verir.
 */
export async function hostLive(
  friendId: string,
  me: LivePlayer,
  start: LiveStart,
  handlers: { onJoined: (session: LiveSession, room: string, start: LiveStart) => void; onDeclined: (why: "ret" | "sure" | "eski") => void },
  /** Katılanın gördüğü sorularla desteyi yeniden kurar: iki oyuncu da görmediği sorularla başlar. */
  adapt?: (guestSeen: string[]) => Promise<LiveStart>,
): Promise<Hosting | null> {
  const c = await online();
  if (!c) return null;
  const room = newRoom();
  const ch = await join(c, `oda:${room}`);
  const box = await join(c, `davet:${friendId}`);
  if (!ch || !box) {
    if (ch) void c.removeChannel(ch);
    if (box) void c.removeChannel(box);
    return null;
  }
  let done = false;
  const invite: Invite = { room, game: start.gameId, from: me, at: Date.now(), subject: start.subjectId, grade: start.grade, v: LIVE_PROTOCOL };
  const stopInvites = () => {
    window.clearInterval(repeat);
    window.clearTimeout(expiry);
    window.setTimeout(() => void c.removeChannel(box), 1500);
  };
  const repeat = window.setInterval(() => say(box, "davet", invite), INVITE_REPEAT_MS);
  const expiry = window.setTimeout(() => {
    if (done) return;
    done = true;
    say(box, "iptal", { room });
    stopInvites();
    void c.removeChannel(ch);
    handlers.onDeclined("sure");
  }, INVITE_TTL_MS);
  say(box, "davet", invite);

  let session: LiveSession | null = null;
  // Maç ilk katılışta bir kez kurulur; sonraki katılma istekleri aynı maçı alır.
  let final: Promise<LiveStart> | null = null;
  ch.on("broadcast", { event: "katil" }, ({ payload }) => {
    const guest = payload as LivePlayer & { seen?: unknown; v?: unknown };
    if (!guest?.name) return;
    // Katılanın uygulaması eski: maç başlamaz.
    if (guest.v !== LIVE_PROTOCOL) {
      if (done) return;
      done = true;
      say(box, "iptal", { room });
      stopInvites();
      void c.removeChannel(ch);
      handlers.onDeclined("eski");
      return;
    }
    if (!final) {
      const seen = Array.isArray(guest.seen) ? guest.seen.filter((x): x is string => typeof x === "string").slice(0, GUEST_SEEN_MAX) : [];
      final = adapt ? adapt(seen).catch(() => start) : Promise.resolve(start);
    }
    void final.then((match) => {
      // Katılan her seferinde maçı yeniden alır (ilk `basla` kaybolmuş olabilir).
      say(ch, "basla", match);
      if (done) return;
      done = true;
      stopInvites();
      session = new LiveSession(c, ch, true, { id: guest.id, name: String(guest.name).slice(0, 16), color: guest.color, step: Number(guest.step) || 0 });
      sessions.set(room, session);
      handlers.onJoined(session, room, match);
    });
  });
  ch.on("broadcast", { event: "ret" }, () => {
    if (done) return;
    done = true;
    stopInvites();
    void c.removeChannel(ch);
    handlers.onDeclined("ret");
  });
  return {
    room,
    cancel: () => {
      if (done) return;
      done = true;
      say(box, "iptal", { room });
      stopInvites();
      void c.removeChannel(ch);
    },
  };
}

/** Daveti kabul eder: odaya katılır, kurandan maçı bekler. */
export async function joinLive(invite: Invite, me: LivePlayer, seen: string[] = []): Promise<{ session: LiveSession; start: LiveStart } | null> {
  const c = await online();
  if (!c) return null;
  const ch = await join(c, `oda:${invite.room}`);
  if (!ch) return null;
  const start = await new Promise<LiveStart | null>((resolve) => {
    const hello = { ...me, seen: seen.slice(0, GUEST_SEEN_MAX), v: LIVE_PROTOCOL };
    const knock = window.setInterval(() => say(ch, "katil", hello), 1000);
    const timer = window.setTimeout(() => {
      window.clearInterval(knock);
      resolve(null);
    }, 12_000);
    ch.on("broadcast", { event: "basla" }, ({ payload }) => {
      window.clearInterval(knock);
      window.clearTimeout(timer);
      resolve(payload as LiveStart);
    });
    say(ch, "katil", hello);
  });
  if (!start || !isLiveGame(start.gameId) || !start.config?.deckIds?.length) {
    void c.removeChannel(ch);
    return null;
  }
  const session = new LiveSession(c, ch, false, start.host);
  sessions.set(invite.room, session);
  return { session, start };
}

/** Daveti reddeder. */
export async function declineLive(invite: Invite) {
  const c = await online();
  if (!c) return;
  const ch = await join(c, `oda:${invite.room}`);
  if (!ch) return;
  say(ch, "ret", {});
  window.setTimeout(() => void c.removeChannel(ch), 1500);
}

// ---- Çevrimiçi işareti ----

/** Oyuncunun durumu: uygulama açık ve lobide, ya da maçta. Uygulama kapalıysa durum yoktur. */
export type Presence = "lobi" | "mac";

/**
 * Oyuncunun çevrimiçi olduğunu arkadaşlarına duyurur: kendi `varlik:<kimlik>` kanalında durumunu
 * yayınlar (Supabase Realtime Presence). Uygulama kapanınca ya da bağlantı kopunca durum kendiliğinden düşer.
 */
export async function announcePresence(initial: Presence): Promise<{ set: (state: Presence) => void; stop: () => void }> {
  const c = await online();
  const me = await myPlayerId();
  if (!c || !me) return { set: () => {}, stop: () => {} };
  let state = initial;
  let joined = false;
  const ch = c.channel(`varlik:${me}`, { config: { presence: { key: me } } });
  ch.subscribe((status) => {
    joined = status === "SUBSCRIBED";
    if (joined) void ch.track({ s: state });
  });
  return {
    set: (next) => {
      if (next === state) return;
      state = next;
      if (joined) void ch.track({ s: state });
    },
    stop: () => void c.removeChannel(ch),
  };
}

/** Arkadaşların çevrimiçi durumunu izler; durum değiştikçe `onChange` bütün arkadaşların durumuyla çağrılır. */
export async function watchPresence(friendIds: readonly string[], onChange: (states: Record<string, Presence | null>) => void): Promise<() => void> {
  const c = await online();
  if (!c || friendIds.length === 0) return () => {};
  const states: Record<string, Presence | null> = {};
  const channels = friendIds.map((id) => {
    const ch = c.channel(`varlik:${id}`);
    ch.on("presence", { event: "sync" }, () => {
      const here = Object.values(ch.presenceState()).flat() as { s?: string }[];
      states[id] = here.length === 0 ? null : here.some((h) => h.s === "mac") ? "mac" : "lobi";
      onChange({ ...states });
    });
    ch.subscribe();
    return ch;
  });
  return () => channels.forEach((ch) => void c.removeChannel(ch));
}

