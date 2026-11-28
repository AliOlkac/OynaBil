import { describe, expect, it } from "vitest";
import { recordMove, rivalMove, tracedOption, type Move, type SoloMode } from "@/games/shared/solo";
import type { GameConfig } from "@/games/types";
import { parseRival, recordedConfig } from "./api";
import { cleanName } from "./config";

const row = {
  recording_id: "6f1c2a8e-3b7d-4c1a-9e2f-0a1b2c3d4e5f",
  game_id: "penalti",
  subject_id: "matematik",
  config: { seed: 42, deckIds: ["m7-1", "m7-2"], unitIds: ["u1"], settings: { questions: 6, seconds: 20 } },
  trace: { "cevap:0": { t: 2400, v: [1, 2] }, "sut:0": { t: 800, v: [0.3, 0.1, 0.8, -0.2] } },
  mmr: 1040,
  nickname: "Zeynep34",
  color: "mercan",
  step: 3,
};

describe("gerçek rakip kaydı", () => {
  it("geçerli kaydı okur", () => {
    expect(parseRival(row)).toMatchObject({ recordingId: row.recording_id, gameId: "penalti", nickname: "Zeynep34", step: 3, trace: row.trace });
  });

  it("bozuk ya da zararlı kaydı kullanmaz", () => {
    expect(parseRival({ ...row, game_id: "satranc" })).toBeNull();
    expect(parseRival({ ...row, color: "mor" })).toBeNull();
    expect(parseRival({ ...row, trace: { "cevap:0": { t: Number.NaN, v: [1] } } })).toBeNull();
    expect(parseRival({ ...row, trace: { "cevap:0": { t: 10_000_000, v: [1] } } })).toBeNull();
    expect(parseRival({ ...row, trace: { "cevap:0": { t: 10, v: [1, 2, 3, 4, 5, 6, 7] } } })).toBeNull();
    expect(parseRival({ ...row, config: { ...row.config, deckIds: [] } })).toBeNull();
    expect(parseRival({ ...row, config: { ...row.config, settings: { x: "<b>" } } })).toBeNull();
    expect(parseRival(null)).toBeNull();
  });

  it("kayda takım adları değil, maçı yeniden kurmaya yetenler yazılır", () => {
    const config = {
      gameId: "penalti",
      subjectId: "matematik",
      grade: 7,
      unitIds: ["u1"],
      section: "mobil",
      teams: [
        { id: "sen", name: "Ali", color: "kobalt" },
        { id: "rakip", name: "Bot", color: "mercan" },
      ],
      settings: { questions: 6, seconds: 20 },
      seed: 9,
      deckIds: ["a", "b"],
      sessionId: "s1",
    } as GameConfig;
    expect(recordedConfig(config)).toEqual({ seed: 9, deckIds: ["a", "b"], unitIds: ["u1"], settings: { questions: 6, seconds: 20 } });
  });

  it("kayıtlı cevap, şıklar değişse de bilip bilmediğini korur", () => {
    const q = { correctIndex: 2, options: ["a", "b", "c", "d"] };
    expect(tracedOption({ t: 0, v: [1, 0] }, q)).toBe(2);
    expect(tracedOption({ t: 0, v: [0, 3] }, q)).toBe(3);
    // Kayıttaki "yanlış" şık bu sürümde doğru şıksa ya da yoksa, ilk yanlış şık seçilir.
    expect(tracedOption({ t: 0, v: [0, 2] }, q)).toBe(0);
    expect(tracedOption({ t: 0, v: [0, 9] }, q)).toBe(0);
    expect(tracedOption({ t: 0, v: [0] }, { correctIndex: 0, options: ["a", "b"] })).toBe(1);
  });

  it("hamleler yuvarlanarak kaydedilir ve rakipten okunur", () => {
    const seen: Record<string, Move> = {};
    const solo: SoloMode = { bot: { skill: 0.5, trace: { "atis:1": { t: 5, v: [2] } } }, onResult: () => {}, record: (k, m) => (seen[k] = m) };
    recordMove(solo, "sut:0", 812.6, [0.123456, -1.98765]);
    recordMove(solo, "sut:1", -40);
    expect(seen["sut:0"]).toEqual({ t: 813, v: [0.123, -1.988] });
    expect(seen["sut:1"]).toEqual({ t: 0, v: [] });
    expect(rivalMove(solo, "atis:1")).toEqual({ t: 5, v: [2] });
    expect(rivalMove(solo, "atis:2")).toBeUndefined();
    expect(rivalMove(undefined, "atis:1")).toBeUndefined();
    // Kaydedici yoksa (tahta sürümü) hiçbir şey olmaz.
    expect(() => recordMove(undefined, "x", 1)).not.toThrow();
  });

  it("takma addan izin verilmeyen karakterler ayıklanır", () => {
    expect(cleanName("Kartal_07")).toBe("Kartal_07");
    expect(cleanName("Çağrı Şen")).toBe("Çağrı Şen");
    expect(cleanName("<b>Ali</b>😀")).toBe("bAlib");
    expect(cleanName("çokuzunbirtakmaadyazdım")).toHaveLength(14);
  });
});
