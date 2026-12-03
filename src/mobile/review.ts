"use client";

import { createLocalStore } from "@/lib/store";

/**
 * Yanlışların tekrarı: maçta ya da çalışmada yanlış yapılan soru ertesi gün Çalış bölümüne geri gelir.
 * Doğru cevaplandıkça aralık açılır (1, 3, 7 gün); üç kez üst üste doğru bilinen soru listeden çıkar.
 * Yanlış cevaplanırsa baştan başlar. Telefonda saklanır.
 */

export type ReviewCard = { unit: string; /** Üst üste doğru sayısı (0-2). */ box: number; /** Tekrar zamanı. */ due: number };
export type Reviews = Record<string, ReviewCard>;

const DAY = 24 * 60 * 60 * 1000;
/** Kutuya göre bir sonraki tekrara kalan gün. */
export const REVIEW_GAPS = [1, 3, 7] as const;
/** Bir tekrar oturumundaki en çok soru. */
export const REVIEW_SIZE = 8;
const MAX_CARDS = 300;

/** Yanlış yapılan soruları listeye ekler; listedeki soru yeniden yanlış yapıldıysa baştan başlar. */
export function addMisses(reviews: Reviews, misses: readonly { id: string; unit: string }[], now: number): Reviews {
  if (misses.length === 0) return reviews;
  const next = { ...reviews };
  for (const m of misses) next[m.id] = { unit: m.unit, box: 0, due: now + REVIEW_GAPS[0] * DAY };
  const ids = Object.keys(next);
  if (ids.length <= MAX_CARDS) return next;
  // Liste dolduysa en ileri kutudaki, en geç gelecek sorular düşer.
  ids.sort((a, b) => next[a].box - next[b].box || next[a].due - next[b].due);
  return Object.fromEntries(ids.slice(0, MAX_CARDS).map((id) => [id, next[id]]));
}

/** Tekrarda verilen cevabı işler. */
export function gradeReview(reviews: Reviews, id: string, correct: boolean, now: number): Reviews {
  const card = reviews[id];
  if (!card) return reviews;
  const next = { ...reviews };
  const box = correct ? card.box + 1 : 0;
  if (box >= REVIEW_GAPS.length) delete next[id];
  else next[id] = { ...card, box, due: now + REVIEW_GAPS[box] * DAY };
  return next;
}

/** Zamanı gelen sorular, en çok bekleyen önce. */
export function dueReviews(reviews: Reviews, now: number, limit = REVIEW_SIZE): { id: string; unit: string }[] {
  return Object.entries(reviews)
    .filter(([, c]) => c.due <= now)
    .sort((a, b) => a[1].due - b[1].due || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([id, c]) => ({ id, unit: c.unit }));
}

export const dueCount = (reviews: Reviews, now: number) => Object.values(reviews).filter((c) => c.due <= now).length;

/** Sırada bekleyen (zamanı gelmemiş) ilk sorunun zamanı; yoksa `null`. */
export function nextDue(reviews: Reviews, now: number): number | null {
  const later = Object.values(reviews)
    .map((c) => c.due)
    .filter((d) => d > now);
  return later.length ? Math.min(...later) : null;
}

/** Listeden soru siler (soru bankadan kalktıysa). */
export function dropReviews(reviews: Reviews, ids: readonly string[]): Reviews {
  if (!ids.some((id) => id in reviews)) return reviews;
  const next = { ...reviews };
  for (const id of ids) delete next[id];
  return next;
}

export const reviewStore = createLocalStore<Reviews>("oynabil.yanlislar.v1", {});
