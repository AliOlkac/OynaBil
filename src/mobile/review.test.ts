import { describe, expect, it } from "vitest";
import { addMisses, dropReviews, dueCount, dueReviews, gradeReview, nextDue, type Reviews } from "./review";

const DAY = 24 * 60 * 60 * 1000;
const T = 1_800_000_000_000;

describe("yanlışların tekrarı", () => {
  it("yanlış yapılan soru ertesi gün gelir", () => {
    const r = addMisses({}, [{ id: "a", unit: "u" }], T);
    expect(dueCount(r, T)).toBe(0);
    expect(nextDue(r, T)).toBe(T + DAY);
    expect(dueReviews(r, T + DAY)).toEqual([{ id: "a", unit: "u" }]);
  });

  it("doğru bilindikçe aralık açılır, üçüncü doğruda listeden çıkar", () => {
    let r: Reviews = addMisses({}, [{ id: "a", unit: "u" }], T);
    r = gradeReview(r, "a", true, T + DAY);
    expect(r.a).toEqual({ unit: "u", box: 1, due: T + 4 * DAY });
    r = gradeReview(r, "a", true, T + 4 * DAY);
    expect(r.a.due).toBe(T + 11 * DAY);
    r = gradeReview(r, "a", true, T + 11 * DAY);
    expect(r.a).toBeUndefined();
  });

  it("tekrarda yanlış yapılan soru baştan başlar", () => {
    let r: Reviews = { a: { unit: "u", box: 2, due: T } };
    r = gradeReview(r, "a", false, T);
    expect(r.a).toEqual({ unit: "u", box: 0, due: T + DAY });
    expect(gradeReview(r, "yok", true, T)).toBe(r);
  });

  it("maçta yeniden yanlış yapılan soru baştan başlar", () => {
    const r = addMisses({ a: { unit: "u", box: 2, due: T + 5 * DAY } }, [{ id: "a", unit: "u" }], T);
    expect(r.a).toEqual({ unit: "u", box: 0, due: T + DAY });
  });

  it("zamanı gelenler en çok bekleyenden başlar ve sınırlanır", () => {
    const r: Reviews = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`q${i}`, { unit: "u", box: 0, due: T - i * 1000 }]));
    const due = dueReviews(r, T);
    expect(due).toHaveLength(8);
    expect(due[0].id).toBe("q11");
  });

  it("liste dolunca ileri kutudaki sorular düşer", () => {
    const old: Reviews = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`q${i}`, { unit: "u", box: i < 5 ? 2 : 0, due: T }]));
    const r = addMisses(old, [{ id: "yeni", unit: "u" }], T);
    expect(Object.keys(r)).toHaveLength(300);
    expect(r.yeni).toBeDefined();
    expect(Object.values(r).filter((c) => c.box === 2)).toHaveLength(4);
  });

  it("bankadan kalkan soru listeden silinir", () => {
    const r: Reviews = { a: { unit: "u", box: 0, due: T } };
    expect(dropReviews(r, ["a"])).toEqual({});
    expect(dropReviews(r, ["b"])).toBe(r);
  });
});
