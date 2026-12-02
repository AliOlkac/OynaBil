"use client";

import { motion, useReducedMotion } from "motion/react";
import { Pointer } from "lucide-react";
import { createLocalStore } from "@/lib/store";

/**
 * Öğretici: telefonda bir oyunun hamlesi ilk kez geldiğinde sahnede hareket eden bir el, ne yapılacağını
 * gösterir (çiz, basılı tut, çek, dokun). Oyuncu hamleyi birkaç kez yapınca bir daha görünmez. Dokunuşu
 * engellemez; hareket azaltılmışsa el durur ve yalnızca yazı kalır.
 */

/** Bir hamle bu kadar kez yapılınca öğreticisi kapanır. */
export const COACH_TIMES = 2;

const store = createLocalStore<Record<string, number>>("oynabil.ogretici.v1", {});

/** `id` hamlesinin öğreticisi: `show` gösterilsin mi, `done` oyuncu hamleyi yaptı. */
export function useCoach(id: string, enabled: boolean): { show: boolean; done: () => void } {
  const seen = store.use()[id] ?? 0;
  return {
    show: enabled && seen < COACH_TIMES,
    done: () => {
      if (enabled && (store.get()[id] ?? 0) < COACH_TIMES) store.update((c) => ({ ...c, [id]: (c[id] ?? 0) + 1 }));
    },
  };
}

export type CoachMode = "swipe" | "drag" | "hold" | "tap";

/**
 * Elin hareketi. Konumlar sahne kutusunun yüzdesidir (`[x, y]`).
 * - `swipe`: `from`dan `to`ya hızlı bir çizgi (penaltı).
 * - `drag`: `from`dan `to`ya yavaşça çekip bırakma (sapan).
 * - `hold`: `to` noktasında basılı tutup bırakma (basket, ok).
 * - `tap`: `to` noktasına dokunma.
 */
export function Coach({ mode, from, to, label }: { mode: CoachMode; from?: [number, number]; to: [number, number]; label: string }) {
  const reducedMotion = Boolean(useReducedMotion());
  const start = from ?? to;
  const moving = mode === "swipe" || mode === "drag";
  const duration = mode === "swipe" ? 1.5 : mode === "drag" ? 2.4 : mode === "hold" ? 2.2 : 1.3;
  // Zaman çizelgesi: görün, bas, (hareket et ya da bekle), bırak, kaybol.
  const times = mode === "swipe" ? [0, 0.2, 0.3, 0.55, 0.75, 1] : [0, 0.12, 0.22, 0.7, 0.85, 1];
  const x = moving ? [start[0], start[0], start[0], to[0], to[0], to[0]] : to[0];
  const y = moving ? [start[1], start[1], start[1], to[1], to[1], to[1]] : to[1];
  const pct = (v: number | number[]) => (Array.isArray(v) ? v.map((n) => `${n}%`) : `${v}%`);
  return (
    <div className="pointer-events-none absolute inset-0 z-20" aria-hidden>
      {moving && !reducedMotion && (
        <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
          <motion.line
            x1={start[0]}
            y1={start[1]}
            x2={to[0]}
            y2={to[1]}
            stroke="var(--color-cream)"
            strokeWidth={0.9}
            strokeLinecap="round"
            strokeDasharray="1.5 2.5"
            vectorEffect="non-scaling-stroke"
            style={{ strokeWidth: 4 }}
            initial={{ pathLength: 0, opacity: 0 }}
            animate={{ pathLength: [0, 0, 0, 1, 1, 1], opacity: [0, 0, 0.85, 0.85, 0.5, 0] }}
            transition={{ duration, times, repeat: Infinity, repeatDelay: 0.5, ease: "easeInOut" }}
          />
        </svg>
      )}
      <motion.div
        className="absolute -translate-x-[30%] -translate-y-[12%]"
        style={{ left: `${to[0]}%`, top: `${to[1]}%` }}
        initial={{ opacity: reducedMotion ? 1 : 0 }}
        animate={reducedMotion ? { opacity: 1 } : { left: pct(x), top: pct(y), opacity: [0, 1, 1, 1, 1, 0], scale: [1.15, 1.15, 0.9, 0.9, 1.15, 1.15] }}
        transition={{ duration, times, repeat: Infinity, repeatDelay: 0.5, ease: "easeInOut" }}
      >
        {/* Parmağın bastığı yer: basılıyken dolan halka */}
        {!reducedMotion && (
          <motion.span
            className="absolute top-0 left-[30%] size-12 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-cream"
            animate={{ scale: [0.3, 0.3, 1, mode === "hold" ? 1.5 : 1, 0.3, 0.3], opacity: [0, 0, 0.9, 0.9, 0, 0] }}
            transition={{ duration, times, repeat: Infinity, repeatDelay: 0.5, ease: "easeOut" }}
          />
        )}
        <Pointer className="size-14 fill-cream text-ink-950 drop-shadow-[0_0.25rem_0_rgb(7_18_40/0.5)]" strokeWidth={1.6} />
      </motion.div>
      <p className="absolute left-1/2 -translate-x-1/2 rounded-full bg-ink-950/85 px-4 py-1.5 text-center text-base font-bold whitespace-nowrap text-kehribar" style={{ top: `${Math.max(6, Math.min(to[1], start[1]) - 15)}%` }}>
        {label}
      </p>
    </div>
  );
}
