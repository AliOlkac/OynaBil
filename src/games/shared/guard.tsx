"use client";

import { useEffect, useRef } from "react";

/**
 * Sahne güvencesi: oyun bir sahne olayını (topun ağa girmesi, şut gösterisinin bitmesi, final
 * gösterisi) beklerken o olay gelmezse `ms` sonra kendiliğinden devam eder. Telefon arka plana
 * alınınca ya da çizim takılınca animasyon karesi gelmeyebilir; oyun bu yüzden sonsuza dek beklemez.
 * `key` değişince süre baştan başlar.
 */
export function useStageGuard(waiting: boolean, key: string | number, onTimeout: () => void, ms = 7000) {
  const cb = useRef(onTimeout);
  useEffect(() => {
    cb.current = onTimeout;
  });
  useEffect(() => {
    if (!waiting) return;
    const id = window.setTimeout(() => cb.current(), ms);
    return () => window.clearTimeout(id);
  }, [waiting, key, ms]);
}

/** Telefonda atış sırası gelen oyuncunun süresi; dolunca zayıf bir atış kendiliğinden yapılır. */
export const TURN_WINDOW_MS = 12_000;
/** Sürenin bu kadarı kalınca sahnede geri sayım görünür. */
const COUNTDOWN_FROM_MS = 5_000;

/** Atış süresinin son saniyeleri: sahnenin üstünde küçük bir sayaç. */
export function TurnCountdown({ startAt, now, ms = TURN_WINDOW_MS }: { startAt: number | null; now: number; ms?: number }) {
  if (startAt === null) return null;
  const left = startAt + ms - now;
  if (left > COUNTDOWN_FROM_MS || left <= 0) return null;
  return (
    <p role="timer" className="pointer-events-none absolute top-2 left-1/2 z-20 -translate-x-1/2 rounded-full bg-ink-950/85 px-4 py-1 text-base font-bold text-kehribar tabular-nums">
      Atış için {Math.ceil(left / 1000)} sn
    </p>
  );
}
