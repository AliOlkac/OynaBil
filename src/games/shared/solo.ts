"use client";

import { useEffect, useRef, useState } from "react";
import { hashSeed } from "@/core/cards";
import type { PlayableQuestion } from "@/core/deck";
import { createRng } from "@/core/random";
import type { AnswerLog } from "../types";

/**
 * Tek oyunculu mod (mobil prototip): oyuncu soldaki takımdır (0), sağdaki takımı (1) bilgisayar oynar.
 * Oyun kuralları değişmez; bilgisayar aynı eylemleri (cevap, atış) gecikmeyle gönderir. Rakibin soruyu
 * bilme olasılığı ve atış isabeti `skill` (0..1) ile ölçeklenir, kararları oyun tohumundan türetilir.
 */
export type SoloResult = { winner: 0 | 1 | "draw"; score: [number, number]; log: AnswerLog[]; deck: PlayableQuestion[]; trace?: Trace };

/**
 * Kayıtlı bir hamle: bağlı olduğu andan (sorunun açılışı, nişanın başlaması…) `t` ms sonra yapılır.
 * `v` oyuna özgü değerlerdir; cevapta `[1 doğru | 0 yanlış, seçilen şık]`.
 */
export type Move = { t: number; v: number[] };
/** Bir oyuncunun maçtaki hamleleri, anahtar başına bir hamle (`cevap:3`, `atis:3`…). */
export type Trace = Record<string, Move>;
/**
 * Sağdaki rakip. `trace` varsa rakip gerçek bir oyuncudur: aynı maçı (aynı tohum ve deste) daha önce
 * oynamış birinin hamleleri birebir tekrarlanır. Kayıtta olmayan anlar (o maçta hiç gelmemiş atış hakları)
 * `skill` ile bilgisayar kararıyla doldurulur.
 */
export type Rival = { skill: number; trace?: Trace };
export type SoloMode = {
  bot: Rival;
  onResult: (result: SoloResult) => void;
  /** Oyuncunun (soldaki takımın) hamlelerini kaydeder; çevrimiçi maçlarda başka oyunculara rakip olur. */
  record?: (key: string, move: Move) => void;
  /**
   * Canlı maç: rakip aynı anda başka bir telefonda oynar, hamleleri geldikçe `bot.trace`e eklenir.
   * Bağlantı sürerken bilgisayar hiç oynamaz; rakibin hamlesi gelene kadar beklenir. Bağlantı koparsa
   * (`connected` false) maç bilgisayarla sürer.
   */
  live?: { connected: boolean; host: boolean };
};

/** Canlı maç sürüyor mu (bağlantı kopmadı). */
export const isLive = (solo: SoloMode | undefined) => Boolean(solo?.live?.connected);

/**
 * Canlı maçta bir sorunun durumu. İki telefonun saati ve sorunun açıldığı an aynı değildir; bu yüzden
 * "kim önce bildi" kararı varış sırasına değil, cevap sürelerine (`t`, sorunun o telefonda açılışından
 * cevaba kadar geçen süre) bakılarak verilir ve bir cevap ancak ötekinin daha hızlı bir cevabı
 * olamayacağı kesinleşince uygulanır:
 *
 * - Rakibin cevabı biliniyorsa süresi kısa olan önce uygulanır (eşitlikte maçı kuran).
 * - Rakip "cevap vermedim" (`pas`) ya da "senin süreni cevapsız geçtim" (`onay`) dediyse oyuncunun cevabı uygulanır.
 * - Oyuncu cevap vermediyse rakibin cevabı, oyuncunun kendi süresi o cevabın süresini geçince uygulanır
 *   ve rakibe `onay` gider.
 */
export type LiveQuestion = {
  /** Oyuncunun cevabının süresi; cevap vermediyse `null`. */
  mine: number | null;
  /** Oyuncu süreyi cevapsız bitirdi. */
  minePass: boolean;
  mineApplied: boolean;
  rival: number | null;
  rivalPass: boolean;
  /** Rakip, oyuncunun cevap süresini cevapsız geçtiğini bildirdi. */
  rivalAck: boolean;
  rivalApplied: boolean;
  host: boolean;
  /** Sorunun bu telefonda açılışından beri geçen süre. */
  elapsed: number;
};

/** Sıradaki adım: oyuncunun cevabını uygula, rakibinkini uygula, süreyi bitir ya da bekle (`null`). */
export function liveStep(q: LiveQuestion): "mine" | "rival" | "timeout" | null {
  if (q.mine !== null && !q.mineApplied) {
    if (q.rival !== null) {
      const mineFirst = q.mine < q.rival || (q.mine === q.rival && q.host);
      return mineFirst || q.rivalApplied ? "mine" : "rival";
    }
    return q.rivalPass || q.rivalAck ? "mine" : null;
  }
  if (q.rival !== null && !q.rivalApplied) return q.mine !== null || q.minePass || q.elapsed >= q.rival ? "rival" : null;
  const mineDone = q.minePass || q.mine !== null;
  const rivalDone = q.rivalPass || q.rival !== null;
  return mineDone && rivalDone ? "timeout" : null;
}

/** Yalnızca canlı maçın eşgüdümü için gönderilen hamleler; maç kaydına yazılmaz. */
export const isSyncMove = (key: string) => /^(pas|onay|gec):/.test(key);

export const BOT_SIDE = 1 as const;

/**
 * Hamle değerlerinin duyarlılığı. Atışı yapan telefon da değeri bu duyarlılıkla kullanmalıdır; yoksa rakibe
 * giden yuvarlanmış değer sınırdaki bir atışta başka sonuç verebilir.
 */
export const moveValue = (n: number) => Math.round(n * 1000) / 1000;

/** Oyuncunun bir hamlesini kaydeder: `t`, bağlı olduğu andan geçen süredir. */
export function recordMove(solo: SoloMode | undefined, key: string, t: number, v: readonly number[] = []) {
  solo?.record?.(key, { t: Math.max(0, Math.round(t)), v: v.map(moveValue) });
}

/** Gerçek rakibin bu anahtardaki hamlesi; bilgisayar rakipte ya da kayıtta yoksa `undefined`. */
export const rivalMove = (solo: SoloMode | undefined, key: string): Move | undefined => solo?.bot.trace?.[key];

/**
 * Kayıtlı cevabın bu sorudaki karşılığı: doğruysa doğru şık, yanlışsa kayıttaki şık (yanlışsa) ya da ilk
 * yanlış şık. Şıklar sürümler arasında değişse de rakibin bilip bilmediği korunur.
 */
export function tracedOption(move: Move, q: Pick<PlayableQuestion, "correctIndex" | "options">): number {
  if (move.v[0] === 1) return q.correctIndex;
  const picked = move.v[1];
  if (picked !== undefined && picked !== q.correctIndex && picked >= 0 && picked < q.options.length) return picked;
  return q.options.findIndex((_, i) => i !== q.correctIndex);
}

/** Rakibin bu karar için rastgele sayı üreteci: aynı oyun yeniden açılınca aynı kararı verir. */
export function botRng(seed: number, key: string) {
  return createRng(hashSeed(`${seed}:bot:${key}`));
}

/** Rakibin soruya vereceği cevap ve ne kadar düşüneceği. */
export function botAnswerPlan(seed: number, key: string, skill: number, q: Pick<PlayableQuestion, "correctIndex" | "options">) {
  const rng = botRng(seed, `cevap:${key}`);
  const delay = 2800 + rng() * 5200 * (1.3 - skill * 0.6);
  const right = rng() < 0.38 + skill * 0.47;
  const wrongs = q.options.map((_, i) => i).filter((i) => i !== q.correctIndex);
  return { delay, option: right ? q.correctIndex : wrongs[Math.floor(rng() * wrongs.length)] };
}

/** `active` iken `delay` ms sonra (ya da `at` anında) `fn` çalışır; anahtar değişince ya da etkinlik bitince iptal olur. */
export function useBotAction(active: boolean, key: string, when: { delay: number } | { at: number }, fn: () => void) {
  const live = useRef(fn);
  useEffect(() => {
    live.current = fn;
  });
  useEffect(() => {
    if (!active) return;
    const delay = "at" in when ? when.at - Date.now() : when.delay;
    const id = window.setTimeout(() => live.current(), Math.max(0, delay));
    return () => window.clearTimeout(id);
    // Gecikme, anahtar belirlenince sabittir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, key]);
}

/**
 * Tek oyunculu maçın ortak akışı: tanıtım ekranı atlanır, rakip soruları cevaplar, maç bitince sonuç
 * bir kez bildirilir (sonuç ekranını mobil kabuk çizer).
 */
export function useSolo(
  solo: SoloMode | undefined,
  o: {
    seed: number;
    ready: boolean;
    start: () => void;
    /** Oyun bitti ve bitiş gösterisi tamamlandı. */
    done: boolean;
    result: () => SoloResult;
    /** Soru açık, süre akıyor ve rakip henüz yanlış cevap vermedi. */
    asking: boolean;
    /** Oyuncu bu soruyu şu an cevaplayabilir (cevap süresi bu andan ölçülür). Verilmezse `asking`. */
    open?: boolean;
    /** Sorunun açıldığı an (oyun durumundan); canlı maçta iki telefonun ortak saat başlangıcıdır. */
    openedAt?: number | null;
    questionKey: string;
    question: PlayableQuestion | undefined;
    answer: (option: number) => void;
    /** Soru süresinin bittiği an (oyun durumundan); canlı maçta cevapsız geçen süre buradan ölçülür. */
    deadline?: number | null;
    /** Canlı maçta süre iki tarafta da dolunca (ya da cevaplar tükenince) çağrılır. */
    timeout?: () => void;
  },
) {
  const live = useRef(o);
  useEffect(() => {
    live.current = o;
  });
  useEffect(() => {
    if (solo && o.ready) live.current.start();
  }, [solo, o.ready]);
  const reported = useRef(false);
  useEffect(() => {
    if (!solo || !o.done || reported.current) return;
    reported.current = true;
    solo.onResult(live.current.result());
  }, [solo, o.done]);
  // Sorunun açıldığı an: oyuncunun cevap süresi buradan ölçülür, rakibin kayıtlı cevabı da buradan sayılır.
  const open = o.open ?? o.asking;
  const opened = useRef<{ key: string; at: number } | null>(null);
  useEffect(() => {
    if (open && opened.current?.key !== o.questionKey) opened.current = { key: o.questionKey, at: Date.now() };
  }, [open, o.questionKey]);
  const openAt = () => o.openedAt ?? (opened.current?.key === o.questionKey ? opened.current.at : null);
  const move = rivalMove(solo, `cevap:${o.questionKey}`);
  const canned = solo && o.question ? (move ? { delay: move.t, option: tracedOption(move, o.question) } : botAnswerPlan(o.seed, o.questionKey, solo.bot.skill, o.question)) : null;
  const onLine = isLive(solo);
  // Bilgisayar ya da kayıtlı rakip: cevabı kendi gecikmesiyle gelir. Canlı maçta sıra aşağıda belirlenir.
  useBotAction(Boolean(solo) && !onLine && o.asking && canned !== null, o.questionKey, { delay: canned?.delay ?? 0 }, () => canned && live.current.answer(canned.option));

  // Canlı maç: bu sorudaki cevapların durumu (bkz. `liveStep`).
  const [pending, setPending] = useState<{ key: string; option: number } | null>(null);
  const lq = useRef({ key: "", mine: null as number | null, apply: null as (() => void) | null, mineApplied: false, rivalApplied: false, pass: false, ack: false, timedOut: false });
  /** Bu sorunun durumu; soru değiştiyse sıfırlanır. */
  const liveQ = (key: string) => {
    if (lq.current.key !== key) lq.current = { key, mine: null, apply: null, mineApplied: false, rivalApplied: false, pass: false, ack: false, timedOut: false };
    return lq.current;
  };
  const rivalPass = rivalMove(solo, `pas:${o.questionKey}`) !== undefined;
  const rivalAck = rivalMove(solo, `onay:${o.questionKey}`) !== undefined;
  const wake = useRef<number | null>(null);
  const pump = () => {
    if (wake.current !== null) window.clearTimeout(wake.current);
    wake.current = null;
    const now = live.current;
    if (!solo) return;
    const L = liveQ(now.questionKey);
    if (!isLive(solo)) {
      // Bağlantı koptu: bekleyen cevap hemen uygulanır, maç bilgisayarla sürer.
      if (L.mine !== null && !L.mineApplied) {
        L.mineApplied = true;
        L.apply?.();
        setPending(null);
      }
      return;
    }
    if (now.openedAt == null) return;
    const rival = rivalMove(solo, `cevap:${L.key}`);
    const limit = now.deadline != null ? now.deadline - now.openedAt : Infinity;
    for (let i = 0; i < 4; i++) {
      const elapsed = Date.now() - now.openedAt;
      if (L.mine === null && !L.pass && elapsed >= limit) {
        L.pass = true;
        recordMove(solo, `pas:${L.key}`, limit);
      }
      const step = liveStep({
        mine: L.mine,
        minePass: L.pass,
        mineApplied: L.mineApplied,
        rival: rival ? rival.t : null,
        rivalPass: rivalMove(solo, `pas:${L.key}`) !== undefined,
        rivalAck: rivalMove(solo, `onay:${L.key}`) !== undefined,
        rivalApplied: L.rivalApplied,
        host: Boolean(solo.live?.host),
        elapsed,
      });
      if (step === "mine") {
        L.mineApplied = true;
        L.apply?.();
        setPending(null);
      } else if (step === "rival" && rival) {
        L.rivalApplied = true;
        if (L.mine === null && !L.ack) {
          L.ack = true;
          recordMove(solo, `onay:${L.key}`, rival.t);
        }
        if (now.question) now.answer(tracedOption(rival, now.question));
      } else {
        if (step === "timeout" && !L.timedOut) {
          L.timedOut = true;
          now.timeout?.();
        }
        break;
      }
    }
    // Beklenen an: rakibin cevap süresinin ya da soru süresinin bu telefonda dolması.
    const waits: number[] = [];
    if (rival && !L.rivalApplied && L.mine === null) waits.push(now.openedAt + rival.t);
    if (L.mine === null && !L.pass && Number.isFinite(limit)) waits.push(now.openedAt + limit);
    if (waits.length) wake.current = window.setTimeout(() => pumpRef.current(), Math.max(0, Math.min(...waits) - Date.now()) + 5);
  };
  const pumpRef = useRef(pump);
  useEffect(() => {
    pumpRef.current = pump;
  });
  useEffect(() => {
    pumpRef.current();
  }, [onLine, o.questionKey, o.openedAt, o.deadline, move, rivalPass, rivalAck]);
  useEffect(
    () => () => {
      if (wake.current !== null) window.clearTimeout(wake.current);
      wake.current = null;
    },
    [],
  );
  /** Cevabı kaydeder (canlı maçta rakibe yollar); sorunun açılışından cevaba geçen süreyi döndürür. */
  const recordAnswer = (option: number) => {
    const q = live.current.question;
    const t = Math.max(0, Math.round(Date.now() - (openAt() ?? Date.now())));
    if (q) recordMove(solo, `cevap:${live.current.questionKey}`, t, [option === q.correctIndex ? 1 : 0, option]);
    return t;
  };
  return {
    /** Oyuncunun bu soruya verdiği cevabı kaydeder (cevabı oyun kendisi uygular). */
    answered: (option: number) => void recordAnswer(option),
    /** Oyuncunun cevabı: kaydedilir ve uygulanır; canlı maçta sırası kesinleşince. */
    answer: (option: number, apply: () => void) => {
      const L = liveQ(o.questionKey);
      if (L.mine !== null || L.pass) return;
      const t = recordAnswer(option);
      if (!isLive(solo)) return apply();
      L.mine = t;
      L.apply = apply;
      setPending({ key: o.questionKey, option });
      pumpRef.current();
    },
    /** Canlı maçta gönderilmiş, henüz uygulanmamış cevap. */
    pending: pending?.key === o.questionKey ? pending.option : null,
  };
}

/**
 * Sıradaki soruya geçiş. Canlı maçta iki oyuncu da "geç" deyince (ya da ikisinin de bekleme süresi dolunca)
 * geçilir; böylece soru iki telefonda aynı anda açılır, kimse soruyu ötekinden önce görmez. Bağlantı
 * koparsa beklenmez.
 */
export function useLiveNext(solo: SoloMode | undefined, key: string, next: () => void) {
  const [sent, setSent] = useState<string | null>(null);
  const onLine = isLive(solo);
  const rival = rivalMove(solo, `gec:${key}`) !== undefined;
  const fired = useRef<string | null>(null);
  const nextRef = useRef(next);
  useEffect(() => {
    nextRef.current = next;
  });
  useEffect(() => {
    if (sent !== key || fired.current === key) return;
    if (!onLine || rival) {
      fired.current = key;
      nextRef.current();
    }
  }, [sent, key, onLine, rival]);
  return {
    go: () => {
      if (!isLive(solo)) return next();
      if (sent === key) return;
      recordMove(solo, `gec:${key}`, 0);
      setSent(key);
    },
    /** Oyuncu geçmek istedi, rakip bekleniyor. */
    waiting: onLine && sent === key,
  };
}
