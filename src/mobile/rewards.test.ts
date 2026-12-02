import { describe, expect, it } from "vitest";
import { chestsAfter, CHEST_WINS, ITEMS, openChest, shownStreak, streakAfter, type Streak } from "./rewards";

const day = (d: number, h = 12) => new Date(2026, 11, d, h).getTime();

describe("günlük seri", () => {
  it("aynı gün artmaz, ertesi gün artar, gün atlanırsa baştan başlar", () => {
    let s: Streak = { days: 0, last: null };
    s = streakAfter(s, day(1));
    expect(s.days).toBe(1);
    expect(streakAfter(s, day(1, 23))).toBe(s);
    s = streakAfter(s, day(2, 8));
    expect(s.days).toBe(2);
    s = streakAfter(s, day(4));
    expect(s.days).toBe(1);
  });

  it("dün oynayanın serisi görünür, iki gün önce oynayanınki sıfırdır", () => {
    const s = streakAfter(streakAfter({ days: 0, last: null }, day(1)), day(2));
    expect(shownStreak(s, day(2))).toBe(2);
    expect(shownStreak(s, day(3))).toBe(2);
    expect(shownStreak(s, day(4))).toBe(0);
  });
});

describe("sandık", () => {
  it("her üç galibiyette bir sandık; yenilgi ilerletmez", () => {
    const same: Streak = { days: 1, last: "x" };
    let c = { chests: 0, chestProgress: 0 };
    for (let i = 0; i < CHEST_WINS - 1; i++) c = chestsAfter(c, true, same, same);
    expect(c).toMatchObject({ chests: 0, chestProgress: CHEST_WINS - 1 });
    expect(chestsAfter(c, false, same, same)).toMatchObject({ chests: 0, earned: 0 });
    expect(chestsAfter(c, true, same, same)).toMatchObject({ chests: 1, chestProgress: 0, earned: 1 });
  });

  it("serinin üçüncü günü yenilgide bile sandık verir, aynı gün ikinci kez vermez", () => {
    const c = { chests: 0, chestProgress: 0 };
    expect(chestsAfter(c, false, { days: 2, last: "a" }, { days: 3, last: "b" }).earned).toBe(1);
    expect(chestsAfter(c, false, { days: 3, last: "b" }, { days: 3, last: "b" }).earned).toBe(0);
    expect(chestsAfter(c, false, { days: 3, last: "b" }, { days: 4, last: "c" }).earned).toBe(0);
  });

  it("sandıktan elde olmayan bir parça çıkar; nadirlik zara göredir", () => {
    const common = openChest([], 0, 0);
    expect(common).toMatchObject({ kind: "parca", item: { rarity: "siradan" } });
    expect(openChest([], 0.7, 0)).toMatchObject({ item: { rarity: "nadir" } });
    expect(openChest([], 0.99, 0.99)).toMatchObject({ item: { rarity: "efsane" } });
    const owned = ITEMS.filter((i) => i.rarity !== "efsane").map((i) => i.id);
    // Sıradan ve nadir parçalar bitince düşük zar da efsane verir.
    expect(openChest(owned, 0, 0)).toMatchObject({ item: { rarity: "efsane" } });
  });

  it("bütün parçalar tek tek toplanır; koleksiyon bitince kalkan çıkar", () => {
    const owned: string[] = [];
    for (let i = 0; i < ITEMS.length; i++) {
      const r = openChest(owned, (i * 0.37) % 1, (i * 0.61) % 1);
      expect(r.kind).toBe("parca");
      if (r.kind === "parca") {
        expect(owned).not.toContain(r.item.id);
        owned.push(r.item.id);
      }
    }
    expect(openChest(owned, 0.5, 0.5)).toEqual({ kind: "kalkan" });
  });
});
