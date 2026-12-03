import { describe, expect, it } from "vitest";
import { liveStep, type LiveQuestion } from "./solo";

/**
 * İki telefonun aynı soruda aynı sonuca varması: her telefon yalnızca kendi bildiklerini görür
 * (mesajlar geç gelebilir, soru iki telefonda farklı anlarda açılmış olabilir).
 */
type Side = { t: number | null; /** Sorunun bu telefonda açıldığı gerçek an. */ openAt: number; host: boolean };

/** İki telefonu `lag` ms gecikmeli mesajlarla oynatır; her telefonun uyguladığı cevap sırasını döndürür. */
function play(a: Side, b: Side, limit: number, lag: number) {
  const sides = [a, b];
  const order: string[][] = [[], []];
  const st = sides.map(() => ({ mineApplied: false, rivalApplied: false, pass: false, ackAt: null as number | null, passAt: null as number | null, done: false }));
  for (let now = 0; now <= 60_000; now += 10) {
    for (const i of [0, 1]) {
      const me = sides[i], rv = sides[1 - i], S = st[i], R = st[1 - i];
      const elapsed = now - me.openAt;
      if (elapsed < 0 || S.done) continue;
      const answered = me.t !== null && elapsed >= me.t;
      if (!answered && me.t === null && !S.pass && elapsed >= limit) {
        S.pass = true;
        S.passAt = now;
      }
      for (let k = 0; k < 4; k++) {
        const rivalKnown = rv.t !== null && now >= rv.openAt + rv.t + lag;
        const q: LiveQuestion = {
          mine: answered ? me.t : null,
          minePass: S.pass,
          mineApplied: S.mineApplied,
          rival: rivalKnown ? rv.t : null,
          rivalPass: R.passAt !== null && now >= R.passAt + lag,
          rivalAck: R.ackAt !== null && now >= R.ackAt + lag,
          rivalApplied: S.rivalApplied,
          host: me.host,
          elapsed,
        };
        const step = liveStep(q);
        if (step === "mine") {
          S.mineApplied = true;
          order[i].push(i === 0 ? "A" : "B");
        } else if (step === "rival") {
          S.rivalApplied = true;
          if (!answered && S.ackAt === null) S.ackAt = now;
          order[i].push(i === 0 ? "B" : "A");
        } else {
          if (step === "timeout") {
            S.done = true;
            order[i].push("süre");
          }
          break;
        }
      }
    }
  }
  return order;
}

describe("canlı maçta cevap sırası", () => {
  const LIMIT = 15_000;
  const cases: [string, Side, Side][] = [
    ["ikisi de aynı anda bilir", { t: 2000, openAt: 0, host: true }, { t: 2000, openAt: 0, host: false }],
    ["B soruyu 5 sn geç açar ama daha hızlı cevaplar", { t: 3000, openAt: 0, host: true }, { t: 2000, openAt: 5000, host: false }],
    ["A soruyu geç açar, B çok önce cevaplamıştır", { t: 1000, openAt: 8000, host: true }, { t: 4000, openAt: 0, host: false }],
    ["yalnızca A cevaplar", { t: 6000, openAt: 0, host: true }, { t: null, openAt: 300, host: false }],
    ["yalnızca B cevaplar, A geç açmıştır", { t: null, openAt: 4000, host: true }, { t: 9000, openAt: 0, host: false }],
    ["kimse cevaplamaz", { t: null, openAt: 0, host: true }, { t: null, openAt: 2500, host: false }],
    ["B süre dolmak üzereyken cevaplar", { t: null, openAt: 0, host: true }, { t: 14_900, openAt: 3000, host: false }],
  ];
  for (const [name, a, b] of cases)
    for (const lag of [0, 150, 1500, 4000])
      it(`${name} (gecikme ${lag} ms)`, () => {
        const [oa, ob] = play(a, b, LIMIT, lag);
        // İki telefon cevapları aynı sırayla uygular.
        expect(oa).toEqual(ob);
        const want = [
          ...[
            ["A", a.t],
            ["B", b.t],
          ]
            .filter((x): x is [string, number] => x[1] !== null)
            .sort((x, y) => x[1] - y[1] || (x[0] === "A" ? -1 : 1))
            .map((x) => x[0]),
        ];
        expect(oa.filter((x) => x !== "süre")).toEqual(want);
        // Herkes işini bitirince (cevap ya da pas) süre iki telefonda da biter.
        expect(oa.at(-1)).toBe("süre");
      });

  it("rakibin cevabı gelmeden oyuncunun cevabı uygulanmaz", () => {
    const base: LiveQuestion = { mine: 2000, minePass: false, mineApplied: false, rival: null, rivalPass: false, rivalAck: false, rivalApplied: false, host: true, elapsed: 2100 };
    expect(liveStep(base)).toBeNull();
    expect(liveStep({ ...base, rivalAck: true })).toBe("mine");
    expect(liveStep({ ...base, rivalPass: true })).toBe("mine");
    expect(liveStep({ ...base, rival: 1500 })).toBe("rival");
    expect(liveStep({ ...base, rival: 2500 })).toBe("mine");
    expect(liveStep({ ...base, rival: 2000, host: false })).toBe("rival");
  });

  it("oyuncu cevap vermediyse rakibin cevabı, kendi süresi o ana gelince uygulanır", () => {
    const base: LiveQuestion = { mine: null, minePass: false, mineApplied: false, rival: 3000, rivalPass: false, rivalAck: false, rivalApplied: false, host: false, elapsed: 1000 };
    expect(liveStep(base)).toBeNull();
    expect(liveStep({ ...base, elapsed: 3000 })).toBe("rival");
  });
});
