import { describe, expect, it } from "vitest";
import type { PlayableQuestion } from "@/core/deck";
import { defaultTeams } from "../teams";
import type { Team } from "../types";
import { autoMove, createRegions, HOMES, MOVE_LOCK_MS, regionCount, regionReducer, REGIONS, targets, WALLS, type RegionState } from "./logic";
import { REGION_PATHS } from "./map";

const deck: PlayableQuestion[] = Array.from({ length: 30 }, (_, i) => ({
  id: `s-${i}`,
  unit: "u1",
  type: "multiple-choice",
  difficulty: 2,
  prompt: `Soru ${i + 1}`,
  options: ["A", "B", "C", "D"],
  correctIndex: i % 4,
  explanation: "Açıklama",
}));

const teams = defaultTeams(2) as [Team, Team];
const reduce = regionReducer(deck);
const right = (s: RegionState) => deck[s.current].correctIndex;
const wrong = (s: RegionState) => (deck[s.current].correctIndex + 1) % 4;
const start = (questions = 10) => reduce(createRegions(teams, { questions, seconds: 20 }, 7), { type: "start", now: 0 });
const id = (name: string) => REGIONS.findIndex((r) => r.id === name);

/** Takım soruyu bilir, bölgeye hamle yapar ve sıradaki soruya geçilir. */
function play(s: RegionState, side: 0 | 1, region: string): RegionState {
  s = reduce(s, { type: "answer", side, option: right(s), now: 1000 });
  s = reduce(s, { type: "move", side, region: id(region), now: 1000 + MOVE_LOCK_MS });
  return s.phase === "finished" ? s : reduce(s, { type: "next", now: 5000 });
}

describe("Yedi Bölge: harita", () => {
  it("komşuluklar karşılıklıdır ve her bölgenin çizimi vardır", () => {
    REGIONS.forEach((r, i) => {
      for (const n of r.near) expect(REGIONS[n].near, `${r.id} - ${REGIONS[n].id}`).toContain(i);
      expect(REGION_PATHS[r.id]?.length).toBeGreaterThan(100);
    });
    expect(REGIONS).toHaveLength(7);
  });

  it("kaleler batıda ve doğudadır, birbirine komşu değildir", () => {
    expect(REGIONS[HOMES[0]].id).toBe("ege");
    expect(REGIONS[HOMES[1]].id).toBe("dogu-anadolu");
    expect(REGIONS[HOMES[0]].near).not.toContain(HOMES[1]);
  });
});

describe("Yedi Bölge: çevrimiçi maçta aynı harita", () => {
  it("kaleler yer değiştirince soldaki takım doğuda başlar; karşı tarafın hamlesi aynı bölgede geçerlidir", () => {
    const host = start();
    const guest = reduce(createRegions(teams, { questions: 10, seconds: 20, swap: true }, 7), { type: "start", now: 0 });
    expect(guest.homes).toEqual([HOMES[1], HOMES[0]]);
    expect(guest.owner[HOMES[1]]).toBe(0);
    // Kuran (kendi telefonunda soldaki, batıdaki takım) Marmara'yı alır; katılanın telefonunda bu hamleyi
    // sağdaki takım yapar ve aynı bölge onun için de geçerlidir.
    expect(targets(host, 0).map((t) => t.region)).toEqual(targets(guest, 1).map((t) => t.region));
    expect(targets(host, 1).map((t) => t.region)).toEqual(targets(guest, 0).map((t) => t.region));
    const moved = play(guest, 1, "marmara");
    expect(moved.owner[id("marmara")]).toBe(1);
    expect(moved.moves.at(-1)!.from).toBe(HOMES[0]);
  });
});

describe("Yedi Bölge: hamleler", () => {
  it("başta yalnız kaleye komşu sahipsiz bölgeler alınabilir", () => {
    const s = start();
    expect(targets(s, 0).map((t) => `${REGIONS[t.region].id}:${t.kind}`)).toEqual(["marmara:al", "akdeniz:al", "ic-anadolu:al"]);
    expect(targets(s, 1).map((t) => REGIONS[t.region].id)).toEqual(["akdeniz", "ic-anadolu", "karadeniz", "guneydogu"]);
  });

  it("soruyu bilen hamle yapar; bilmeyen ve kilit süresindeki dokunuş hamle yapamaz", () => {
    let s = reduce(start(), { type: "answer", side: 0, option: right(start()), now: 1000 });
    expect(s).toMatchObject({ phase: "move", mover: 0 });
    expect(reduce(s, { type: "move", side: 1, region: id("akdeniz"), now: 3000 })).toBe(s);
    expect(reduce(s, { type: "move", side: 0, region: id("akdeniz"), now: 1000 + MOVE_LOCK_MS - 1 })).toBe(s);
    expect(reduce(s, { type: "move", side: 0, region: id("karadeniz"), now: 3000 })).toBe(s);
    s = reduce(s, { type: "move", side: 0, region: id("ic-anadolu"), now: 3000 });
    expect(s.phase).toBe("march");
    expect(s.owner[id("ic-anadolu")]).toBe(0);
    expect(s.moves.at(-1)).toMatchObject({ kind: "al", from: HOMES[0], side: 0 });
    expect(regionCount(s, 0)).toBe(2);
  });

  it("rakip bölge fethedilir; burç bir saldırıyı karşılar", () => {
    let s = play(start(), 0, "ic-anadolu");
    s = play(s, 0, "ic-anadolu");
    expect(s.fort[id("ic-anadolu")]).toBe(true);
    expect(s.moves.at(-1)!.kind).toBe("burc");
    // Burçlu bölgeye yeniden burç dikilemez.
    expect(targets(s, 0).some((t) => t.kind === "burc")).toBe(false);
    s = play(s, 1, "ic-anadolu");
    expect(s.moves.at(-1)!.kind).toBe("burc-yik");
    expect(s.owner[id("ic-anadolu")]).toBe(0);
    expect(s.fort[id("ic-anadolu")]).toBe(false);
    s = play(s, 1, "ic-anadolu");
    expect(s.moves.at(-1)!.kind).toBe("fethet");
    expect(s.owner[id("ic-anadolu")]).toBe(1);
  });

  it("kaleye burç dikilmez; üç suru yıkılan kale düşer ve oyun biter", () => {
    let s = play(start(), 0, "ic-anadolu");
    expect(targets(s, 0).find((t) => t.region === HOMES[0])).toBeUndefined();
    expect(targets(s, 0).find((t) => t.region === HOMES[1])?.kind).toBe("kusat");
    s = play(s, 0, "dogu-anadolu");
    s = play(s, 0, "dogu-anadolu");
    expect(s.walls).toEqual([WALLS, 1]);
    expect(s.owner[HOMES[1]]).toBe(1);
    s = play(s, 0, "dogu-anadolu");
    expect(s).toMatchObject({ phase: "finished", winner: teams[0].id, endReason: "kale" });
    expect(s.walls[1]).toBe(0);
  });

  it("iki takım da bilemezse ya da süre dolarsa hamle yapılmaz", () => {
    let s = start();
    s = reduce(s, { type: "answer", side: 0, option: wrong(s), now: 500 });
    expect(s.phase).toBe("question");
    s = reduce(s, { type: "answer", side: 1, option: wrong(s), now: 800 });
    expect(s).toMatchObject({ phase: "reveal", outcome: "wrong" });
    s = reduce(s, { type: "next", now: 5000 });
    s = reduce(s, { type: "timeout", now: 5000 + 20_000 });
    expect(s).toMatchObject({ phase: "reveal", outcome: "timeout" });
    expect(s.moves).toHaveLength(0);
  });

  it("sorular bitince çok bölgesi olan kazanır; eşitlikte suru sağlam olan", () => {
    let s = play(start(2), 0, "marmara");
    s = play(s, 1, "karadeniz");
    expect(s).toMatchObject({ phase: "finished", winner: "draw", endReason: "tur" });
    let t = play(start(3), 0, "ic-anadolu");
    t = play(t, 0, "dogu-anadolu");
    t = play(t, 1, "ic-anadolu");
    // Sağdaki takım İç Anadolu'yu geri aldı: bir suru yıkık olsa da bölgesi çoktur.
    expect([regionCount(t, 0), regionCount(t, 1)]).toEqual([1, 2]);
    expect(t.winner).toBe(teams[1].id);
  });

  it("kendiliğinden hamle: önce kuşatma, sonra fetih, sonra ortadaki sahipsiz bölge", () => {
    const s = start();
    expect(REGIONS[autoMove(s, 0).region].id).toBe("ic-anadolu");
    const a = play(s, 0, "ic-anadolu");
    expect(autoMove(a, 0).kind).toBe("kusat");
    expect(autoMove(a, 1)).toMatchObject({ kind: "fethet", region: id("ic-anadolu") });
  });
});
