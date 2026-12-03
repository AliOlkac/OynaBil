import { describe, expect, it } from "vitest";
import type { PlayableQuestion } from "@/core/deck";
import { defaultTeams } from "../teams";
import type { Team } from "../types";
import {
  AIM_LOCK_MS,
  BANDS,
  TOWER_HP,
  ANGLE,
  FIELD,
  impactOf,
  landingFraction,
  MIN_PULL,
  pathHeight,
  powerFor,
  PREVIEW,
  WIND_PUSH,
  createSiege,
  damageFor,
  dealt,
  siegeReducer,
  windFor,
  windShift,
  zoneAt,
  type SiegeSettings,
  type SiegeState,
} from "./logic";

const deck: PlayableQuestion[] = Array.from({ length: 12 }, (_, i) => ({
  id: `dkab-7-1-${String(i + 1).padStart(2, "0")}`,
  unit: "dkab-7-1",
  type: "multiple-choice",
  difficulty: i === 1 ? 3 : 1,
  prompt: `Soru ${i + 1}`,
  options: ["A", "B", "C", "D"],
  correctIndex: i % 4,
  explanation: "Açıklama",
}));

const teams = defaultTeams(2) as [Team, Team];
const reduce = siegeReducer(deck);
const right = (i: number) => deck[i].correctIndex;
const wrong = (i: number, k = 1) => (deck[i].correctIndex + k) % 4;

/** Rüzgârsız bir tohum: ilk soruların rüzgârı sıfır olan tohumu arar. */
function calmSeed(rounds: number) {
  for (let seed = 1; seed < 10_000; seed++) {
    if (Array.from({ length: rounds }, (_, t) => windFor(seed, t)).every((w) => w === 0)) return seed;
  }
  throw new Error("rüzgârsız tohum bulunamadı");
}

const start = (over: Partial<SiegeSettings> = {}, seed = calmSeed(2)) =>
  reduce(createSiege(teams, { questions: 6, seconds: 30, ...over }, seed), { type: "start", now: 0 });

const DEG45 = Math.PI / 4;
/** Rüzgârsız havada kulenin `aim` yüksekliğine isabet ettiren çekiş. */
const launchFor = (aim: number, side: 0 | 1 = 0) => ({ angle: DEG45, power: powerFor(DEG45, side, 0, aim) });

function fireAt(s: SiegeState, aim: number) {
  return reduce(s, { type: "fire", launch: launchFor(aim, s.shooter ?? 0), now: (s.aimStart ?? 0) + AIM_LOCK_MS });
}

describe("Kule Yıkmaca: atış hesabı", () => {
  it("taş gerçek bir mermi gibi uçar: güç arttıkça kuleye daha yüksekten varır", () => {
    const hits = [0.3, 0.5, 0.7, 0.9].map((power) => impactOf({ angle: DEG45, power }, 0, 0));
    for (let i = 1; i < hits.length; i++) expect(hits[i]).toBeGreaterThan(hits[i - 1]);
    // Çıkış noktasında yol, kepçenin yüksekliğindedir; yolun başı yükselir.
    expect(pathHeight({ angle: DEG45, power: 0.6 }, 0, 0, 0)).toBeCloseTo(FIELD.height);
    expect(pathHeight({ angle: DEG45, power: 0.6 }, 0, 0, PREVIEW / 2)).toBeGreaterThan(FIELD.height);
    // Zayıf atış kuleye varmadan düşer, güçlü atış üstünden aşar.
    expect(landingFraction({ angle: DEG45, power: 0.1 }, 0, 0)).toBeLessThan(1);
    expect(zoneAt(impactOf({ angle: DEG45, power: 0.1 }, 0, 0))).toBe("kisa");
    expect(zoneAt(impactOf({ angle: DEG45, power: 1 }, 0, 0))).toBe("uzun");
    expect(landingFraction({ angle: DEG45, power: 1 }, 0, 0)).toBeGreaterThan(1);
  });

  it("her bölgeye isabet ettiren bir çekiş vardır; açı sınırlanır", () => {
    for (const target of [0.18, 0.31, 0.43, 0.55, 0.68, 0.8]) {
      for (const angle of [DEG45, (52 * Math.PI) / 180]) expect(impactOf({ angle, power: powerFor(angle, 0, 0, target) }, 0, 0)).toBeCloseTo(target, 3);
    }
    expect(impactOf({ angle: 5, power: 0.5 }, 0, 0)).toBe(impactOf({ angle: ANGLE.max, power: 0.5 }, 0, 0));
    // İki taraf için de aynı fizik.
    expect(impactOf({ angle: DEG45, power: 0.6 }, 1, 0)).toBe(impactOf({ angle: DEG45, power: 0.6 }, 0, 0));
  });

  it("bölgeler aralıksız ve sıralı; pencere en çok, temel en az hasar verir", () => {
    for (let i = 1; i < BANDS.length; i++) expect(BANDS[i].from).toBe(BANDS[i - 1].to);
    expect(zoneAt(-0.2)).toBe("kisa");
    expect(zoneAt(0.43)).toBe("pencere");
    expect(zoneAt(1.3)).toBe("uzun");
    const hits = (["temel", "govde", "pencere", "burc", "kulah"] as const).map((z) => damageFor(z, "tas", 5));
    expect(Math.max(...hits)).toBe(damageFor("pencere", "tas", 5));
    expect(Math.min(...hits)).toBe(damageFor("temel", "tas", 5));
    expect(damageFor("kisa", "ates", 5)).toBe(0);
    expect(damageFor("pencere", "ates", 5)).toBeGreaterThan(damageFor("pencere", "tas", 5));
    // Az sorulu oyunda tek isabet daha çok hasar verir ki kule yıkılabilsin.
    expect(damageFor("govde", "tas", 3)).toBeGreaterThan(damageFor("govde", "tas", 8));
  });

  it("rüzgâr tohumdan belirlenir, -3..3 arasıdır ve iki takımı ters yönde etkiler", () => {
    const winds = Array.from({ length: 400 }, (_, t) => windFor(42, t));
    expect(winds).toEqual(Array.from({ length: 400 }, (_, t) => windFor(42, t)));
    expect(Math.min(...winds)).toBe(-3);
    expect(Math.max(...winds)).toBe(3);
    expect(winds.filter((w) => w === 0).length).toBeGreaterThan(20);
    expect(windShift(0, 2)).toBeCloseTo(2 * WIND_PUSH);
    expect(windShift(1, 2)).toBeCloseTo(-2 * WIND_PUSH);
  });
});

describe("Kule Yıkmaca: düello sorusu", () => {
  it("ilk doğru cevaplayan atış hakkı kazanır; nişangâh pencerede durdurulursa kritik hasar olur", () => {
    let s = start();
    expect(s.phase).toBe("question");
    s = reduce(s, { type: "answer", side: 1, option: right(0), now: 1000 });
    expect(s.phase).toBe("aim");
    expect(s.shooter).toBe(1);
    // Karar verildikten sonra öteki takımın cevabı sayılmaz.
    expect(reduce(s, { type: "answer", side: 0, option: right(0), now: 1001 })).toBe(s);
    // Kurulurken atış alınmaz.
    expect(reduce(s, { type: "fire", launch: launchFor(0.43, 1), now: 1000 + AIM_LOCK_MS - 1 }).phase).toBe("aim");
    // Neredeyse hiç çekilmeden bırakılan mancınık ateşlenmez.
    expect(reduce(s, { type: "fire", launch: { angle: DEG45, power: MIN_PULL - 0.01 }, now: 1000 + AIM_LOCK_MS }).phase).toBe("aim");
    s = fireAt(s, 0.43);
    expect(s.phase).toBe("shot");
    expect(s.shots[0]).toMatchObject({ side: 1, zone: "pencere", ammo: "tas" });
    expect(s.hp).toEqual([TOWER_HP - damageFor("pencere", "tas", 3), TOWER_HP]);
    expect(dealt(s, 1)).toBe(damageFor("pencere", "tas", 3));
  });

  it("yanlış cevap veren takım bekler, mancınığı tutukluk yapar; öteki takım bilirse o atar", () => {
    let s = start();
    s = reduce(s, { type: "answer", side: 0, option: wrong(0), now: 500 });
    expect(s.phase).toBe("question");
    expect(s.duel.locked).toEqual([true, false]);
    expect(s.misfireAt).toEqual([500, null]);
    // Bekleyen takım ikinci kez cevaplayamaz.
    expect(reduce(s, { type: "answer", side: 0, option: right(0), now: 600 })).toBe(s);
    s = reduce(s, { type: "answer", side: 1, option: right(0), now: 700 });
    expect(s.phase).toBe("aim");
    expect(s.shooter).toBe(1);
    expect(s.log.map((l) => [l.teamId, l.correct])).toEqual([
      [teams[0].id, false],
      [teams[1].id, true],
    ]);
  });

  it("iki takım da bilemezse kimse atmaz ve sıradaki soruya geçilir", () => {
    let s = start();
    s = reduce(s, { type: "answer", side: 0, option: wrong(0, 1), now: 100 });
    s = reduce(s, { type: "answer", side: 1, option: wrong(0, 2), now: 200 });
    expect(s.phase).toBe("reveal");
    expect(s.misfireAt).toEqual([100, 200]);
    expect(reduce(s, { type: "fire", launch: launchFor(0.43), now: 10_000 }).shots).toHaveLength(0);
    s = reduce(s, { type: "next", now: 300 });
    expect(s.phase).toBe("question");
    expect(s.current).toBe(1);
  });

  it("zor soruyu bilen takım ateşli gülle atar", () => {
    let s = start();
    s = reduce(s, { type: "answer", side: 0, option: wrong(0), now: 0 });
    s = reduce(s, { type: "answer", side: 1, option: wrong(0), now: 1 });
    s = reduce(s, { type: "next", now: 100 });
    s = reduce(s, { type: "answer", side: 0, option: right(1), now: 200 });
    s = fireAt(s, 0.3);
    expect(s.shots[0]).toMatchObject({ side: 0, ammo: "ates", zone: "govde" });
    expect(s.hp[1]).toBe(TOWER_HP - damageFor("govde", "ates", 3));
  });

  it("arkadan esen rüzgâr taşı ileri taşır, önden esen geri iter", () => {
    let seed = 1;
    while (windFor(seed, 0) !== 3) seed++;
    let s = start({}, seed);
    s = reduce(s, { type: "answer", side: 0, option: right(0), now: 0 });
    s = fireAt(s, 0.43);
    // Sağa esen güçlü rüzgâr soldaki takımın taşını pencerenin üstüne taşır.
    expect(s.shots[0].aim).toBeCloseTo(0.43, 3);
    expect(s.shots[0].hit).toBeGreaterThan(0.48);
    expect(s.shots[0].zone).not.toBe("pencere");
    expect(windShift(0, 3)).toBe(3 * WIND_PUSH);
    expect(windShift(1, 3)).toBe(-3 * WIND_PUSH);
    expect(impactOf(launchFor(0.43), 1, 3)).toBeLessThan(0.43);
  });

  it("süre dolunca cevap vermeyen takımlar bilemedi sayılır", () => {
    let s = start();
    s = reduce(s, { type: "answer", side: 1, option: wrong(0), now: 1000 });
    expect(reduce(s, { type: "timeout", now: 29_999 }).phase).toBe("question");
    s = reduce(s, { type: "timeout", now: 30_000 });
    expect(s.phase).toBe("reveal");
    expect(s.outcome).toBe("timeout");
    expect(s.misfireAt).toEqual([30_000, 1000]);
    expect(s.log.filter((l) => !l.correct)).toHaveLength(2);
  });

  it("canı biten kule yıkılır ve oyun hemen biter", () => {
    let s = start();
    s = { ...s, hp: [TOWER_HP, 10] };
    s = reduce(s, { type: "answer", side: 0, option: right(0), now: 0 });
    s = fireAt(s, 0.3);
    expect(s.phase).toBe("finished");
    expect(s.endReason).toBe("collapse");
    expect(s.winner).toBe(teams[0].id);
  });

  it("sorular bitince kulesi daha sağlam olan kazanır; eşitse berabere", () => {
    let s = start({ questions: 2 });
    s = reduce(s, { type: "answer", side: 0, option: right(0), now: 0 });
    s = fireAt(s, 0.2);
    s = reduce(s, { type: "next", now: 5000 });
    s = reduce(s, { type: "answer", side: 0, option: wrong(1), now: 6000 });
    s = reduce(s, { type: "answer", side: 1, option: wrong(1), now: 6100 });
    s = reduce(s, { type: "next", now: 7000 });
    expect(s.phase).toBe("finished");
    expect(s.endReason).toBe("rounds");
    expect(s.winner).toBe(teams[0].id);

    let d = start({ questions: 1 });
    d = reduce(d, { type: "answer", side: 0, option: wrong(0), now: 0 });
    d = reduce(d, { type: "answer", side: 1, option: wrong(0), now: 1 });
    d = reduce(d, { type: "next", now: 3 });
    expect(d.winner).toBe("draw");
  });

  it("duraklatılan süre kaldığı yerden devam eder, duraklamada cevap alınmaz", () => {
    let s = start();
    s = reduce(s, { type: "pause", now: 10_000 });
    expect(s.remaining).toBe(20_000);
    expect(reduce(s, { type: "answer", side: 0, option: 0, now: 11_000 })).toBe(s);
    s = reduce(s, { type: "resume", now: 50_000 });
    expect(s.deadline).toBe(70_000);
  });
});

describe("canlı maçta aynalı sahne", () => {
  it("aynı taş iki telefonda aynı yere düşer: katılanın telefonunda rüzgâr ters eser", async () => {
    const { impactOf, windOf, windFor } = await import("./logic");
    for (let round = 0; round < 30; round++) {
      const seed = 4242 + round * 17;
      const base = { seed, asked: round + 1 };
      const host = windOf({ ...base, settings: { questions: 6, seconds: 15 } });
      const guest = windOf({ ...base, settings: { questions: 6, seconds: 15, mirror: true } });
      expect(host).toBe(windFor(seed, round));
      expect(guest).toBe(host === 0 ? 0 : -host);
      const launch = { angle: 0.7, power: 0.8 };
      // Kuranın telefonunda soldaki (0) atıcı, katılanın telefonunda sağdadır (1); ve tersi.
      expect(impactOf(launch, 0, host)).toBeCloseTo(impactOf(launch, 1, guest), 10);
      expect(impactOf(launch, 1, host)).toBeCloseTo(impactOf(launch, 0, guest), 10);
    }
  });
});
