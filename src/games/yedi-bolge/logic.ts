import type { PlayableQuestion } from "@/core/deck";
import { duelAnswer, freshDuel, type Duel } from "../shared/duel";
import type { AnswerLog, Team } from "../types";

/**
 * Yedi Bölge oyun mantığı.
 *
 * Türkiye haritası yedi coğrafi bölgeye ayrılır. İki takımın birer kalesi vardır: soldaki takımınki
 * Ege'de, sağdakininki Doğu Anadolu'da. Öteki beş bölge başta sahipsizdir.
 *
 * Her turda iki takıma aynı soru sorulur (düello sorusu). İlk doğru cevaplayan takım bir hamle yapar ve
 * haritada bir bölgeye dokunur:
 *
 * - Kendi topraklarına komşu sahipsiz bölge: bölgeyi alır.
 * - Komşu rakip bölge: bölgeyi fetheder. Bölgede burç varsa önce burç yıkılır, bölge rakipte kalır.
 * - Komşu rakip kale: kalenin bir surunu yıkar. Üç suru da yıkılan kale düşer ve oyun biter.
 * - Kendi bölgesi (kalesi dışında): bölgeye burç diker; burç bir saldırıyı karşılar.
 *
 * Yanlış cevap veren takım bekler; iki takım da bilemezse hamle yapılmaz. Sorular bitince çok bölgesi
 * olan kazanır; eşitlikte suru sağlam olan, o da eşitse berabere.
 *
 * Saf reducer: zaman eylemle gelir, rastgelelik yoktur.
 */

export type RegionId = "marmara" | "ege" | "akdeniz" | "ic-anadolu" | "karadeniz" | "dogu-anadolu" | "guneydogu";

/** Bölgeler ve kara komşulukları (dizideki sıra bölgenin numarasıdır). */
export const REGIONS: readonly { id: RegionId; name: string; near: readonly number[] }[] = [
  { id: "marmara", name: "Marmara", near: [1, 3, 4] },
  { id: "ege", name: "Ege", near: [0, 2, 3] },
  { id: "akdeniz", name: "Akdeniz", near: [1, 3, 5, 6] },
  { id: "ic-anadolu", name: "İç Anadolu", near: [0, 1, 2, 4, 5] },
  { id: "karadeniz", name: "Karadeniz", near: [0, 3, 5] },
  { id: "dogu-anadolu", name: "Doğu Anadolu", near: [2, 3, 4, 6] },
  { id: "guneydogu", name: "Güneydoğu Anadolu", near: [2, 5] },
];

/** Kalelerin bölgeleri: soldaki takım batıda (Ege), sağdaki doğuda (Doğu Anadolu); `swap` ayarıyla tersi. */
export const HOMES: readonly [number, number] = [1, 5];
/** Bir kalenin sur sayısı. */
export const WALLS = 3;
/** Hamle hakkı gelince bu süre dokunuş alınmaz: yanlışlıkla bölge seçilmez. */
export const MOVE_LOCK_MS = 700;
/** Hamle süresi; dolunca en iyi hamle kendiliğinden yapılır. */
export const MOVE_MS = 12_000;

export type MoveKind = "al" | "fethet" | "burc-yik" | "kusat" | "burc";

export const MOVE_TEXT: Record<MoveKind, { title: string; verb: string }> = {
  al: { title: "Bölge alındı!", verb: "aldı" },
  fethet: { title: "Fethedildi!", verb: "fethetti" },
  "burc-yik": { title: "Burç yıkıldı!", verb: "burcunu yıktı" },
  kusat: { title: "Sur yıkıldı!", verb: "kalesini kuşattı" },
  burc: { title: "Burç dikildi!", verb: "burç dikti" },
};

export type Move = {
  side: 0 | 1;
  region: number;
  kind: MoveKind;
  /** Hamlenin çıktığı komşu bölge (ordunun yürüdüğü yer); burçta bölgenin kendisi. */
  from: number;
  at: number;
  questionId: string;
};

export type RegionSettings = {
  /** Oyundaki soru sayısı; her soruda en fazla bir hamle yapılır. */
  questions: number;
  /** Soru süresi (saniye); 0 süresiz. */
  seconds: number;
  /**
   * Kaleler yer değiştirir: soldaki takım doğuda, sağdaki batıda başlar. Çevrimiçi maçta her telefon kendi
   * oyuncusunu solda gösterir; harita iki telefonda aynı olsun diye maça katılan tarafta açılır.
   */
  swap?: boolean;
};

export type RegionState = {
  phase: "ready" | "question" | "move" | "march" | "reveal" | "finished";
  teams: [Team, Team];
  settings: RegionSettings;
  seed: number;
  cursor: number;
  current: number;
  asked: number;
  duel: Duel;
  outcome: "correct" | "wrong" | "timeout" | null;
  /** Bölgelerin sahibi (takım sırası) ya da sahipsiz. */
  owner: (0 | 1 | null)[];
  /** Burçlu bölgeler. */
  fort: boolean[];
  /** Takımların kale bölgeleri. */
  homes: [number, number];
  /** Kalelerin kalan surları. */
  walls: [number, number];
  /** Hamle hakkı olan takım. */
  mover: 0 | 1 | null;
  moveStart: number | null;
  moves: Move[];
  deadline: number | null;
  remaining: number | null;
  winner: string | "draw" | null;
  endReason: "kale" | "tur" | null;
  log: AnswerLog[];
};

export type RegionAction =
  | { type: "start"; now: number }
  | { type: "answer"; side: 0 | 1; option: number; now: number }
  | { type: "timeout"; now: number }
  | { type: "move"; side: 0 | 1; region: number; now: number }
  | { type: "next"; now: number }
  | { type: "pause"; now: number }
  | { type: "resume"; now: number };

// ---- saf yardımcılar (sahne ve rakip de kullanır) ----

type Board = Pick<RegionState, "owner" | "fort" | "walls" | "homes">;

/** Takımın bölge sayısı (kalesi dahil). */
export const regionCount = (s: Pick<RegionState, "owner">, side: 0 | 1) => s.owner.filter((o) => o === side).length;

/** Bölge takımın topraklarına komşu mu? */
const touches = (s: Pick<RegionState, "owner">, side: 0 | 1, region: number) => REGIONS[region].near.some((n) => s.owner[n] === side);

/** Takımın yapabileceği hamleler. Kale hiç el değiştirmediği için en az bir hamle hep vardır. */
export function targets(s: Board, side: 0 | 1): { region: number; kind: MoveKind }[] {
  const enemy = side === 0 ? 1 : 0;
  const out: { region: number; kind: MoveKind }[] = [];
  REGIONS.forEach((_, r) => {
    if (s.owner[r] === side) {
      if (r !== s.homes[side] && !s.fort[r]) out.push({ region: r, kind: "burc" });
    } else if (touches(s, side, r)) {
      if (s.owner[r] === null) out.push({ region: r, kind: "al" });
      else if (r === s.homes[enemy]) out.push({ region: r, kind: "kusat" });
      else out.push({ region: r, kind: s.fort[r] ? "burc-yik" : "fethet" });
    }
  });
  return out;
}

const PRIORITY: Record<MoveKind, number> = { kusat: 0, fethet: 1, al: 2, "burc-yik": 3, burc: 4 };

/**
 * Süre dolunca yapılan (ve bilgisayarın çoğunlukla seçtiği) hamle: önce kuşatma, sonra fetih, sahipsiz
 * bölge, burç yıkma, burç dikme. Eşitlikte komşusu çok olan (haritanın ortasındaki) bölge öne geçer.
 */
export function autoMove(s: Board, side: 0 | 1): { region: number; kind: MoveKind } {
  return [...targets(s, side)].sort(
    (a, b) => PRIORITY[a.kind] - PRIORITY[b.kind] || REGIONS[b.region].near.length - REGIONS[a.region].near.length || a.region - b.region,
  )[0];
}

export function createRegions(teams: [Team, Team], settings: RegionSettings, seed: number): RegionState {
  const homes: [number, number] = settings.swap ? [HOMES[1], HOMES[0]] : [HOMES[0], HOMES[1]];
  const owner: (0 | 1 | null)[] = REGIONS.map(() => null);
  owner[homes[0]] = 0;
  owner[homes[1]] = 1;
  return {
    phase: "ready",
    teams,
    settings,
    seed,
    cursor: 0,
    current: 0,
    asked: 0,
    duel: freshDuel(),
    outcome: null,
    owner,
    homes,
    fort: REGIONS.map(() => false),
    walls: [WALLS, WALLS],
    mover: null,
    moveStart: null,
    moves: [],
    deadline: null,
    remaining: null,
    winner: null,
    endReason: null,
    log: [],
  };
}

function finishByRounds(s: RegionState): RegionState {
  const a = regionCount(s, 0) * 10 + s.walls[0];
  const b = regionCount(s, 1) * 10 + s.walls[1];
  const winner = a === b ? "draw" : a > b ? s.teams[0].id : s.teams[1].id;
  return { ...s, phase: "finished", winner, endReason: "tur", deadline: null, remaining: null, mover: null, moveStart: null };
}

function openQuestion(s: RegionState, deck: PlayableQuestion[], now: number): RegionState {
  if (s.cursor >= deck.length || s.asked >= s.settings.questions) return finishByRounds(s);
  return {
    ...s,
    phase: "question",
    current: s.cursor,
    cursor: s.cursor + 1,
    asked: s.asked + 1,
    duel: freshDuel(),
    outcome: null,
    mover: null,
    moveStart: null,
    deadline: s.settings.seconds > 0 ? now + s.settings.seconds * 1000 : null,
    remaining: null,
  };
}

export function regionReducer(deck: PlayableQuestion[]) {
  return function reduce(s: RegionState, a: RegionAction): RegionState {
    const q = deck[s.current];

    switch (a.type) {
      case "start":
        return s.phase === "ready" ? openQuestion(s, deck, a.now) : s;

      case "answer": {
        const paused = s.deadline === null && s.remaining !== null;
        if (s.phase !== "question" || paused || !q) return s;
        if (a.option < 0 || a.option >= q.options.length) return s;
        const { duel, result } = duelAnswer(s.duel, a.side, a.option, q.correctIndex);
        if (result === "ignored") return s;
        const log = [...s.log, { questionId: q.id, unit: q.unit, teamId: s.teams[a.side].id, correct: result === "won" }];
        if (result === "won") return { ...s, duel, log, phase: "move", outcome: "correct", mover: a.side, moveStart: a.now, deadline: null, remaining: null };
        if (result === "locked") return { ...s, duel, log };
        return { ...s, duel, log, phase: "reveal", outcome: "wrong", deadline: null, remaining: null };
      }

      case "timeout": {
        if (s.phase !== "question" || s.deadline === null || a.now < s.deadline || !q) return s;
        const silent = ([0, 1] as const).filter((side) => !s.duel.locked[side]);
        const log = [...s.log, ...silent.map((side) => ({ questionId: q.id, unit: q.unit, teamId: s.teams[side].id, correct: false }))];
        return { ...s, phase: "reveal", outcome: "timeout", log, deadline: null, remaining: null };
      }

      case "move": {
        if (s.phase !== "move" || s.mover === null || a.side !== s.mover || s.moveStart === null) return s;
        if (a.now - s.moveStart < MOVE_LOCK_MS) return s;
        const target = targets(s, a.side).find((t) => t.region === a.region);
        if (!target) return s;
        const enemy = a.side === 0 ? 1 : 0;
        const owner = [...s.owner];
        const fort = [...s.fort];
        const walls = [...s.walls] as [number, number];
        if (target.kind === "al" || target.kind === "fethet") owner[a.region] = a.side;
        else if (target.kind === "burc-yik") fort[a.region] = false;
        else if (target.kind === "burc") fort[a.region] = true;
        else walls[enemy] = Math.max(0, walls[enemy] - 1);
        // Ordu, hedefe komşu kendi bölgesinden yürür: varsa kaleden, yoksa ilk komşudan.
        const bases = REGIONS[a.region].near.filter((n) => s.owner[n] === a.side);
        const from = target.kind === "burc" ? a.region : bases.includes(s.homes[a.side]) ? s.homes[a.side] : bases[0];
        const move: Move = { side: a.side, region: a.region, kind: target.kind, from, at: a.now, questionId: q?.id ?? "" };
        const next: RegionState = { ...s, phase: "march", owner, fort, walls, moves: [...s.moves, move], mover: null, moveStart: null };
        // Üç suru da yıkılan kale düşer.
        if (walls[enemy] === 0) return { ...next, phase: "finished", winner: s.teams[a.side].id, endReason: "kale" };
        return next;
      }

      case "next":
        if (s.phase !== "march" && s.phase !== "reveal") return s;
        return openQuestion(s, deck, a.now);

      case "pause":
        if (s.phase !== "question" || s.deadline === null) return s;
        return { ...s, deadline: null, remaining: Math.max(0, s.deadline - a.now) };

      case "resume":
        if (s.phase !== "question" || s.remaining === null) return s;
        return { ...s, deadline: a.now + s.remaining, remaining: null };
    }
  };
}
