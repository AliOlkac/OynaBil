"use client";

import confetti from "canvas-confetti";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Lock, Shield } from "lucide-react";
import { useEffect, useState } from "react";
import { TeamEmblem } from "@/components/ui/TeamEmblem";
import type { TeamColor } from "@/games/types";
import { cssColor } from "@/lib/color";
import { spring } from "@/lib/motion";
import { sfx } from "@/lib/sound";
import { BACK_EVENT } from "@/native/NativeBoot";
import { GameButton, tap } from "./parts";
import { getProfile, profileStore, unlockChest, updateProfile, type Profile } from "./profile";
import { CHEST_WINS, getItem, ITEMS, RARITY, type Item, type Reward } from "./rewards";

/**
 * Sandık ve koleksiyon ekranları: lobideki sandık kartı, sandık açma gösterisi, profildeki koleksiyon
 * ve çerçeveli amblem. Kurallar `rewards.ts` içindedir.
 */

/** Oyuncunun amblemi; seçili çerçevesi varsa çevresinde halka olur. */
export function Avatar({ color, frame, className = "size-11" }: { color: TeamColor; frame?: string | null; className?: string }) {
  const ring = getItem(frame)?.color;
  if (!ring) return <TeamEmblem color={color} className={`${className} shrink-0`} />;
  return (
    <span className={`relative grid shrink-0 place-items-center rounded-full ${className}`} style={{ boxShadow: `inset 0 0 0 0.2rem ${ring}, 0 0 0 0.1rem var(--color-ink-950)`, background: "var(--color-ink-950)" }}>
      <TeamEmblem color={color} className="size-[68%]" />
    </span>
  );
}

/** Sandık çizimi; `open` iken kapağı kalkar ve içinden ışık çıkar. */
function ChestArt({ open = false, className = "size-16" }: { open?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 120 110" className={className} aria-hidden>
      <ellipse cx="60" cy="100" rx="46" ry="7" fill="var(--color-ink-950)" opacity={0.45} />
      {open && <path d="M24 54 L10 0 H110 L96 54 Z" fill="var(--color-kehribar)" opacity={0.4} />}
      <path d="M16 52 H104 V92 a6 6 0 0 1 -6 6 H22 a6 6 0 0 1 -6 -6 Z" fill="var(--color-ahsap-koyu)" stroke="var(--color-ink-950)" strokeWidth={4} strokeLinejoin="round" />
      <path d="M16 62 H104" stroke="var(--color-kehribar-deep)" strokeWidth={7} />
      <rect x="34" y="52" width="8" height="46" fill="var(--color-kehribar-deep)" />
      <rect x="78" y="52" width="8" height="46" fill="var(--color-kehribar-deep)" />
      <g style={{ transformOrigin: "60px 40px", transform: open ? "translateY(-26px) rotate(-10deg)" : "none", transition: "transform var(--dur-base) var(--ease-out)" }}>
        <path d="M16 52 V40 a22 22 0 0 1 22 -22 H82 a22 22 0 0 1 22 22 V52 Z" fill="var(--color-ates)" stroke="var(--color-ink-950)" strokeWidth={4} strokeLinejoin="round" />
        <path d="M16 46 H104" stroke="var(--color-kehribar)" strokeWidth={6} />
        <rect x="34" y="18" width="8" height="34" fill="var(--color-kehribar)" />
        <rect x="78" y="18" width="8" height="34" fill="var(--color-kehribar)" />
      </g>
      {!open && <rect x="52" y="46" width="16" height="20" rx="4" fill="var(--color-kehribar)" stroke="var(--color-ink-950)" strokeWidth={3.5} />}
    </svg>
  );
}

/** Lobideki sandık kartı: sıradaki sandığa kalan galibiyet; bekleyen sandık varsa açma düğmesi. */
export function ChestCard({ p, onOpen }: { p: Profile; onOpen: () => void }) {
  const waiting = p.chests > 0;
  return (
    <button
      type="button"
      disabled={!waiting}
      onClick={() => {
        tap();
        onOpen();
      }}
      className={`flex items-center gap-3 rounded-2xl px-4 py-2.5 text-left disabled:cursor-default ${waiting ? "bg-ink-700 outline-2 outline-kehribar" : "bg-ink-950/45"}`}
      aria-label={waiting ? `${p.chests} sandık açılmayı bekliyor` : `Sandığa ${CHEST_WINS - p.chestProgress} galibiyet kaldı`}
    >
      <motion.span animate={waiting ? { rotate: [0, -6, 6, -4, 4, 0] } : {}} transition={{ duration: 0.9, repeat: Infinity, repeatDelay: 1.6 }}>
        <ChestArt className="size-12 shrink-0" />
      </motion.span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block text-base font-bold">{waiting ? (p.chests > 1 ? `${p.chests} sandığın var!` : "Sandığın hazır!") : "Sandık"}</span>
        <span className="block text-sm font-semibold text-ink-300">{waiting ? "Dokun ve aç" : `${CHEST_WINS - p.chestProgress} galibiyet kaldı`}</span>
      </span>
      {!waiting && (
        <span className="flex shrink-0 gap-1" aria-hidden>
          {Array.from({ length: CHEST_WINS }, (_, i) => (
            <span key={i} className={`size-3.5 rounded-full ${i < p.chestProgress ? "bg-kehribar" : "bg-ink-700"}`} />
          ))}
        </span>
      )}
    </button>
  );
}

/** Sandık açma gösterisi: sandığa dokununca kapak açılır, içinden çıkan parça gösterilir. */
export function ChestOpen({ onClose }: { onClose: () => void }) {
  const reducedMotion = Boolean(useReducedMotion());
  const [reward, setReward] = useState<Reward | null>(null);
  const [left, setLeft] = useState(() => getProfile().chests);
  useEffect(() => {
    const onBack = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    window.addEventListener(BACK_EVENT, onBack);
    return () => window.removeEventListener(BACK_EVENT, onBack);
  }, [onClose]);

  const open = () => {
    if (reward) return;
    const done = unlockChest(getProfile(), Math.random(), Math.random());
    if (!done) return onClose();
    profileStore.set(done.profile);
    setLeft(done.profile.chests);
    setReward(done.reward);
    sfx.win();
    const tint = done.reward.kind === "parca" ? RARITY[done.reward.item.rarity].color : "var(--color-firuze)";
    confetti({ particleCount: 90, spread: 80, startVelocity: 38, origin: { x: 0.5, y: 0.5 }, colors: [tint, "var(--color-cream)", "var(--color-kehribar)"].map(cssColor), disableForReducedMotion: true });
  };
  const item: Item | null = reward?.kind === "parca" ? reward.item : null;
  const rarity = item ? RARITY[item.rarity] : null;

  return (
    <motion.div className="fixed inset-0 z-50 grid place-items-center bg-ink-950/90 px-6" role="dialog" aria-modal aria-label="Sandık" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="flex w-full max-w-sm flex-col items-center gap-3 text-center yatay:max-w-2xl yatay:flex-row yatay:gap-8 yatay:text-left">
        <motion.button
          type="button"
          onClick={() => {
            tap();
            open();
          }}
          disabled={reward !== null}
          aria-label="Sandığı aç"
          className="shrink-0 disabled:cursor-default"
          animate={reward || reducedMotion ? {} : { rotate: [0, -5, 5, -3, 3, 0], y: [0, -6, 0] }}
          transition={{ duration: 0.8, repeat: Infinity, repeatDelay: 0.7 }}
        >
          <ChestArt open={reward !== null} className="size-44 yatay:size-48" />
        </motion.button>
        <div className="flex min-w-0 flex-1 flex-col items-center gap-3 yatay:items-start">
          <AnimatePresence mode="wait">
            {!reward ? (
              <motion.p key="kapali" className="text-3xl font-bold" exit={{ opacity: 0 }}>
                Sandığa dokun!
              </motion.p>
            ) : (
              <motion.div key="odul" className="flex flex-col items-center gap-2 yatay:items-start" initial={{ scale: 0.5, opacity: 0, y: 20 }} animate={{ scale: 1, opacity: 1, y: 0 }} transition={spring.celebrate}>
                {item && rarity ? (
                  <>
                    <p className="rounded-full px-3 py-0.5 text-sm font-bold tracking-wide text-ink-950 uppercase" style={{ background: rarity.color }}>
                      {rarity.name} {item.kind === "unvan" ? "unvan" : "çerçeve"}
                    </p>
                    {item.kind === "cerceve" ? <Avatar color={getProfile().color} frame={item.id} className="size-24" /> : null}
                    <p className="text-4xl leading-tight font-bold" style={{ color: rarity.color }}>
                      {item.name}
                    </p>
                    <p className="text-base text-ink-300">{item.kind === "unvan" ? "Adının altında görünür." : "Ambleminin çevresinde görünür."} Profilden değiştirebilirsin.</p>
                  </>
                ) : (
                  <>
                    <Shield className="size-20 fill-firuze text-firuze" />
                    <p className="text-4xl font-bold text-firuze">Kalkan</p>
                    <p className="text-base text-ink-300">Koleksiyonun tamam! Kalkan, yenilgide puan kaybını yarıya indirir.</p>
                  </>
                )}
              </motion.div>
            )}
          </AnimatePresence>
          {reward && (
            <div className="mt-1 flex w-full gap-3">
              {left > 0 && (
                <GameButton tone="ghost" onPress={() => setReward(null)} className="flex-1">
                  Sıradaki ({left})
                </GameButton>
              )}
              {item && (
                <GameButton
                  tone="green"
                  onPress={() => {
                    updateProfile(item.kind === "unvan" ? { title: item.id } : { frame: item.id });
                    onClose();
                  }}
                  className="flex-1"
                >
                  Kullan
                </GameButton>
              )}
              <GameButton onPress={onClose} className="flex-1">
                Tamam
              </GameButton>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}

/** Profildeki koleksiyon: kazanılan unvan ve çerçeveler seçilir, kazanılmayanlar kilitli görünür. */
export function Collection({ p }: { p: Profile }) {
  const owned = new Set(p.items);
  const group = (kind: Item["kind"]) => ITEMS.filter((i) => i.kind === kind);
  const chip = (i: Item) => {
    const has = owned.has(i.id);
    const on = (i.kind === "unvan" ? p.title : p.frame) === i.id;
    return (
      <button
        key={i.id}
        type="button"
        role="radio"
        aria-checked={on}
        disabled={!has}
        aria-label={has ? i.name : `Kilitli: ${RARITY[i.rarity].name}`}
        onClick={() => {
          tap();
          updateProfile(i.kind === "unvan" ? { title: on ? null : i.id } : { frame: on ? null : i.id });
        }}
        className={`flex min-h-10 items-center gap-1.5 rounded-xl px-3 py-1.5 text-base font-bold ${on ? "bg-ink-700 outline-3 outline-kehribar" : "bg-ink-850"} ${has ? "" : "opacity-50"}`}
        style={{ color: has ? RARITY[i.rarity].color : "var(--color-ink-400)" }}
      >
        {i.kind === "cerceve" && has && <span className="size-4 rounded-full" style={{ boxShadow: `inset 0 0 0 0.2rem ${i.color}` }} />}
        {has ? i.name.replace(" Çerçeve", "") : <Lock className="size-4" />}
      </button>
    );
  };
  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-baseline justify-between text-base font-bold text-ink-300">
        <span>Koleksiyon</span>
        <span className="tabular text-sm">
          {p.items.length}/{ITEMS.length}
        </span>
      </p>
      <p className="text-sm font-semibold text-ink-400">Unvan</p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Unvan">
        {group("unvan").map(chip)}
      </div>
      <p className="text-sm font-semibold text-ink-400">Amblem çerçevesi</p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Amblem çerçevesi">
        {group("cerceve").map(chip)}
      </div>
      {p.items.length === 0 && <p className="text-sm text-ink-400">Üç galibiyet bir sandık kazandırır; sandıklardan unvan ve çerçeve çıkar.</p>}
    </div>
  );
}
