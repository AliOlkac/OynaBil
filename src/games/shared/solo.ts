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

/**
 * Canlı maçta iki telefonun aynı sırayı görmesi için her cevap, sorunun açılışından cevap süresi artı bu
 * kadar sonra uygulanır: rakibin daha erken verdiği cevap bu sürede yetişir. Soru süresi de bu kadar uzar.
 */
export const LIVE_GRACE_MS = 1200;
/** Canlı maç sürüyor mu (bağlantı kopmadı). */
export const isLive = (solo: SoloMode | undefined) => Boolean(solo?.live?.connected);
/** Soru süresinin bitişine eklenecek pay: canlı maçta geç uygulanan cevaplar süre dolmadan işlensin. */
export const liveLag = (solo: SoloMode | undefined) => (isLive(solo) ? LIVE_GRACE_MS + 150 : 0);

export const BOT_SIDE = 1 as const;

/** Oyuncunun bir hamlesini kaydeder: `t`, bağlı olduğu andan geçen süredir. */
export function recordMove(solo: SoloMode | undefined, key: string, t: number, v: readonly number[] = []) {
  solo?.record?.(key, { t: Math.max(0, Math.round(t)), v: v.map((n) => Math.round(n * 1000) / 1000) });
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
  // Canlı maçta rakibin cevabı geldiyse, açılıştan cevap süresi artı pay kadar sonra uygulanır; gelmediyse beklenir.
  const liveAt = onLine && move && o.openedAt != null ? o.openedAt + move.t + LIVE_GRACE_MS : null;
  useBotAction(Boolean(solo) && o.asking && (onLine ? liveAt !== null : canned !== null), `${o.questionKey}${onLine ? ":canli" : ""}`, onLine ? { at: liveAt ?? 0 } : { delay: canned?.delay ?? 0 }, () => canned && live.current.answer(canned.option));

  // Canlı maçta oyuncunun cevabı da aynı payla uygulanır; o ana kadar seçtiği şık bekler.
  const [pending, setPending] = useState<{ key: string; option: number } | null>(null);
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
    },
    [o.questionKey],
  );
  const recordAnswer = (option: number) => {
    const q = live.current.question;
    const at = openAt() ?? Date.now();
    const t = Date.now() - at;
    if (q) recordMove(solo, `cevap:${live.current.questionKey}`, t, [option === q.correctIndex ? 1 : 0, option]);
    return at + t;
  };
  return {
    /** Oyuncunun bu soruya verdiği cevabı kaydeder (cevabı oyun kendisi uygular). */
    answered: (option: number) => void recordAnswer(option),
    /** Oyuncunun cevabı: kaydedilir ve uygulanır; canlı maçta pay kadar bekledikten sonra. */
    answer: (option: number, apply: () => void) => {
      if (pending?.key === o.questionKey) return;
      const answeredAt = recordAnswer(option);
      if (!isLive(solo)) return apply();
      const key = o.questionKey;
      setPending({ key, option });
      timer.current = window.setTimeout(() => {
        timer.current = null;
        apply();
        setPending(null);
      }, Math.max(0, answeredAt + LIVE_GRACE_MS - Date.now()));
    },
    /** Canlı maçta gönderilmiş, henüz uygulanmamış cevap. */
    pending: pending?.key === o.questionKey ? pending.option : null,
  };
}
