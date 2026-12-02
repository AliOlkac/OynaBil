/**
 * Günlük seri ve sandık (saf hesap). Oyuncu her gün maç oynadıkça serisi uzar; her üç galibiyet ve
 * serinin belli günleri bir sandık kazandırır. Sandıktan koleksiyon parçası çıkar: unvan ya da amblem
 * çerçevesi. Parçalar yalnızca görünüştür; oyunda üstünlük sağlamaz (docs/MOBIL-PLATFORM.md, ilke 3).
 */

export type Rarity = "siradan" | "nadir" | "efsane";
export type Item = { id: string; kind: "unvan" | "cerceve"; name: string; rarity: Rarity; /** Çerçevenin rengi. */ color?: string };

export const RARITY: Record<Rarity, { name: string; weight: number; color: string }> = {
  siradan: { name: "Sıradan", weight: 60, color: "var(--color-ink-300)" },
  nadir: { name: "Nadir", weight: 30, color: "var(--color-firuze)" },
  efsane: { name: "Efsane", weight: 10, color: "var(--color-kehribar)" },
};

export const ITEMS: readonly Item[] = [
  { id: "unvan-caylak", kind: "unvan", name: "Çaylak", rarity: "siradan" },
  { id: "unvan-merakli", kind: "unvan", name: "Meraklı", rarity: "siradan" },
  { id: "unvan-caliskan", kind: "unvan", name: "Çalışkan", rarity: "siradan" },
  { id: "unvan-hizli-parmak", kind: "unvan", name: "Hızlı Parmak", rarity: "siradan" },
  { id: "unvan-keskin-nisanci", kind: "unvan", name: "Keskin Nişancı", rarity: "nadir" },
  { id: "unvan-kitap-kurdu", kind: "unvan", name: "Kitap Kurdu", rarity: "nadir" },
  { id: "unvan-bilgin", kind: "unvan", name: "Bilgin", rarity: "nadir" },
  { id: "unvan-kale-fatihi", kind: "unvan", name: "Kale Fatihi", rarity: "nadir" },
  { id: "unvan-sinifin-yildizi", kind: "unvan", name: "Sınıfın Yıldızı", rarity: "nadir" },
  { id: "unvan-harita-ustasi", kind: "unvan", name: "Harita Ustası", rarity: "efsane" },
  { id: "unvan-dahi", kind: "unvan", name: "Dâhi", rarity: "efsane" },
  { id: "unvan-efsane", kind: "unvan", name: "Efsane", rarity: "efsane" },
  { id: "cerceve-bronz", kind: "cerceve", name: "Bronz Çerçeve", rarity: "siradan", color: "var(--color-lig-bronz)" },
  { id: "cerceve-gumus", kind: "cerceve", name: "Gümüş Çerçeve", rarity: "siradan", color: "var(--color-lig-gumus)" },
  { id: "cerceve-altin", kind: "cerceve", name: "Altın Çerçeve", rarity: "nadir", color: "var(--color-lig-altin)" },
  { id: "cerceve-firuze", kind: "cerceve", name: "Firuze Çerçeve", rarity: "nadir", color: "var(--color-firuze)" },
  { id: "cerceve-elmas", kind: "cerceve", name: "Elmas Çerçeve", rarity: "efsane", color: "var(--color-lig-elmas)" },
  { id: "cerceve-ates", kind: "cerceve", name: "Ateş Çerçeve", rarity: "efsane", color: "var(--color-ates)" },
];

export const getItem = (id: string | null | undefined) => ITEMS.find((i) => i.id === id);

/** Bir sandık için gereken galibiyet. */
export const CHEST_WINS = 3;
/** Serinin bu günlerinde bir sandık daha verilir. */
export const STREAK_CHESTS: readonly number[] = [3, 7, 14, 30];

export type Streak = { days: number; last: string | null };

const key = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const yesterday = (at: number) => {
  const d = new Date(at);
  d.setDate(d.getDate() - 1);
  return key(d.getTime());
};

/** Bugün bir maç bitince seri: aynı gün değişmez, dünden sürüyorsa bir artar, kopmuşsa 1'den başlar. */
export function streakAfter(s: Streak, now: number): Streak {
  const today = key(now);
  if (s.last === today) return s;
  return { days: s.last === yesterday(now) ? s.days + 1 : 1, last: today };
}

/** Ekranda gösterilen seri: dün ya da bugün oynanmadıysa seri kopmuştur. */
export function shownStreak(s: Streak, now: number): number {
  return s.last === key(now) || s.last === yesterday(now) ? s.days : 0;
}

/** Bugün oynandı mı (seri bugün için güvende mi)? */
export const playedToday = (s: Streak, now: number) => s.last === key(now);

export type ChestState = { chests: number; chestProgress: number };

/** Maç sonunda kazanılan sandıklar: her üç galibiyette bir, serinin belli günlerinde bir. */
export function chestsAfter(c: ChestState, won: boolean, before: Streak, after: Streak): ChestState & { earned: number } {
  let { chests, chestProgress } = c;
  let earned = 0;
  if (won) {
    chestProgress += 1;
    if (chestProgress >= CHEST_WINS) {
      chestProgress = 0;
      earned += 1;
    }
  }
  if (after.days !== before.days && STREAK_CHESTS.includes(after.days)) earned += 1;
  chests += earned;
  return { chests, chestProgress, earned };
}

export type Reward = { kind: "parca"; item: Item } | { kind: "kalkan" };

/**
 * Sandığı açar. `roll` ve `pick` 0..1 arasında sayılardır: önce nadirlik (elde olmayan parçası kalan
 * nadirlikler arasında, ağırlıklarına göre), sonra o nadirlikten bir parça seçilir. Koleksiyon
 * tamamlandıysa sandıktan kalkan çıkar.
 */
export function openChest(owned: readonly string[], roll: number, pick: number): Reward {
  const missing = ITEMS.filter((i) => !owned.includes(i.id));
  if (missing.length === 0) return { kind: "kalkan" };
  const tiers = (Object.keys(RARITY) as Rarity[]).filter((r) => missing.some((i) => i.rarity === r));
  let at = Math.min(0.999999, Math.max(0, roll)) * tiers.reduce((sum, r) => sum + RARITY[r].weight, 0);
  let tier = tiers[tiers.length - 1];
  for (const r of tiers) {
    at -= RARITY[r].weight;
    if (at < 0) {
      tier = r;
      break;
    }
  }
  const pool = missing.filter((i) => i.rarity === tier);
  return { kind: "parca", item: pool[Math.min(pool.length - 1, Math.floor(Math.max(0, pick) * pool.length))] };
}
