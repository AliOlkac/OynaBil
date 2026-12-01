import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * Çevrimiçi şemanın sınaması: göç dosyaları gömülü bir Postgres'te (PGlite) çalıştırılır. Supabase'in
 * `auth` şeması ve rolleri küçük bir taklitle kurulur; satır güvenliği `authenticated` rolüyle denenir.
 */
const DIR = join(__dirname, "..", "migrations");
const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";
const D = "00000000-0000-4000-8000-00000000000d";
const E = "00000000-0000-4000-8000-00000000000e";
const F = "00000000-0000-4000-8000-00000000000f";

let db: PGlite;

async function as<T>(user: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [user ?? ""]);
    await tx.exec(`set local role ${user ? "authenticated" : "anon"}`);
    return (await tx.query<T>(sql, params)).rows;
  });
}

const config = JSON.stringify({ seed: 7, deckIds: ["a", "b"], unitIds: ["u1"], settings: { questions: 6, seconds: 20 } });
const trace = JSON.stringify({ "cevap:0": { t: 3100, v: [1, 2] }, "atis:0": { t: 900, v: [400] } });
const record = (user: string, mmr: number, game = "basketbol") =>
  as(user, `insert into recordings (player_id, game_id, subject_id, grade, config, trace, score, outcome, mmr, step) values ($1, $2, 'matematik', 7, $3, $4, '{6,4}', 'win', $5, 2) returning id`, [user, game, config, trace, mmr]);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
    insert into auth.users values ('${A}'), ('${B}'), ('${C}'), ('${D}'), ('${E}'), ('${F}');
  `);
  for (const f of readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort()) await db.exec(readFileSync(join(DIR, f), "utf8"));
  // Supabase'de tablo izinleri varsayılan olarak bu rollere verilir; satır güvenliği sınırı çizer.
  await db.exec(`grant select, insert, update, delete on all tables in schema public to anon, authenticated;`);
});

describe("çevrimiçi şema", () => {
  it("oyuncu kaydını yalnızca sync_player açar ve takma adı denetler", async () => {
    await expect(as(A, `insert into players (id, nickname, grade, color) values ($1, 'Ali', 7, 'kobalt')`, [A])).rejects.toThrow();
    const [a] = await as<{ nickname: string; matches: number }>(A, `select * from sync_player('Ali_K', 7::smallint, 'kobalt')`);
    expect(a).toMatchObject({ nickname: "Ali_K", matches: 0 });
    await as(B, `select sync_player('Zeynep', 7::smallint, 'mercan')`);
    await as(C, `select sync_player('Can', 5::smallint, 'zumrut')`);
    await expect(as(A, `select sync_player('<script>', 7::smallint, 'kobalt')`)).rejects.toThrow();
    await expect(as(A, `select sync_player('Ali', 7::smallint, 'mor')`)).rejects.toThrow();
  });

  it("lig durumu bir maçta ancak bir maçlık değişir", async () => {
    const [r] = await as<{ step: number; lp: number; mmr: number; matches: number; wins: number }>(
      A,
      `select * from sync_player('Ali_K', 7::smallint, 'kobalt', 1::smallint, 20::smallint, 1028, 'win')`,
    );
    expect(r).toMatchObject({ step: 1, lp: 20, mmr: 1028, matches: 1, wins: 1 });
    // On beş saniye dolmadan ikinci maç sayılmaz.
    const [same] = await as<{ step: number; matches: number }>(A, `select * from sync_player('Ali_K', 7::smallint, 'kobalt', 2::smallint, 0::smallint, 1056, 'win')`);
    expect(same).toMatchObject({ step: 1, matches: 1 });
    await db.exec(`update players set last_match_at = now() - interval '1 minute'`);
    const [jump] = await as<{ step: number; mmr: number; matches: number }>(A, `select * from sync_player('Ali_K', 7::smallint, 'kobalt', 9::smallint, 50::smallint, 1900, 'loss')`);
    expect(jump).toMatchObject({ step: 1, mmr: 1028, matches: 2 });
    // Başkasının kaydı doğrudan değiştirilemez.
    await as(B, `update players set step = 15 where id = $1`, [A]);
    const [still] = await as<{ step: number }>(A, `select step from players where id = $1`, [A]);
    expect(still.step).toBe(1);
  });

  it("kayıtlar yalnızca sahibine görünür, rakip eşleşmeyle bulunur", async () => {
    await record(B, 1010);
    await expect(as(A, `insert into recordings (player_id, game_id, subject_id, grade, config, trace, score, outcome, mmr, step) values ($1, 'basketbol', 'matematik', 7, '{}', '{}', '{1,0}', 'win', 1000, 0)`, [B])).rejects.toThrow();
    expect(await as(A, `select id from recordings`)).toHaveLength(0);
    expect(await as(B, `select id from recordings`)).toHaveLength(1);
    const found = await as<{ nickname: string; trace: Record<string, unknown>; config: { seed: number } }>(A, `select * from find_rival(7::smallint, 'basketbol')`);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ nickname: "Zeynep", config: { seed: 7 } });
    expect(found[0].trace["cevap:0"]).toEqual({ t: 3100, v: [1, 2] });
    // Kendi kaydı, başka sınıf ve başka oyun eşleşmez; oturumsuz çağrı bir şey döndürmez.
    expect(await as(B, `select * from find_rival(7::smallint, 'basketbol')`)).toHaveLength(0);
    expect(await as(C, `select * from find_rival(5::smallint)`)).toHaveLength(0);
    expect(await as(A, `select * from find_rival(7::smallint, 'penalti')`)).toHaveLength(0);
    await expect(as(null, `select * from find_rival(7::smallint)`)).rejects.toThrow();
  });

  it("düello sonucu bir kez yazılır ve kaydın sahibine görünür", async () => {
    const [rival] = await as<{ recording_id: string }>(A, `select * from find_rival(7::smallint)`);
    await as(A, `select report_duel($1, 'win', '{5,3}')`, [rival.recording_id]);
    await as(A, `select report_duel($1, 'loss', '{1,3}')`, [rival.recording_id]);
    const seen = await as<{ nickname: string; outcome: string }>(B, `select * from my_challengers()`);
    expect(seen).toEqual([expect.objectContaining({ nickname: "Ali_K", outcome: "win" })]);
    expect(await as(C, `select * from duels`)).toHaveLength(0);
    // Oynanan kayıt aynı oyuncuya bir daha gelmez.
    expect(await as(A, `select * from find_rival(7::smallint)`)).toHaveLength(0);
  });

  it("sıralama sınıf grubuna göredir ve çağıranı işaretler", async () => {
    const rows = await as<{ nickname: string; me: boolean; rank: number }>(A, `select * from leaderboard(8::smallint)`);
    expect(rows.map((r) => r.nickname)).toEqual(["Ali_K"]);
    expect(rows[0].me).toBe(true);
    expect(await as(C, `select * from leaderboard(5::smallint)`)).toHaveLength(0);
  });

  it("çok sık kayıt eklenemez", async () => {
    await record(C, 1000);
    await record(C, 1000);
    await record(C, 1000);
    await record(C, 1000);
    await expect(record(C, 1000)).rejects.toThrow(/çok sık/);
  });

  it("oyuncu bütün verisini siler", async () => {
    await as(B, `select delete_me()`);
    expect(await db.query(`select * from players where id = $1`, [B]).then((r) => r.rows)).toHaveLength(0);
    expect(await db.query(`select * from recordings where player_id = $1`, [B]).then((r) => r.rows)).toHaveLength(0);
    expect(await db.query(`select * from duels`).then((r) => r.rows)).toHaveLength(0);
    expect(await db.query(`select * from auth.users where id = $1`, [B]).then((r) => r.rows)).toHaveLength(0);
  });
});

describe("arkadaşlar ve meydan okuma", () => {
  const codeOf = async (u: string) => (await as<{ my_friend_code: string }>(u, `select my_friend_code()`))[0].my_friend_code;
  const recordFor = (user: string, extra: { for_friend?: string; rematch_of?: string } = {}) =>
    as<{ id: string }>(
      user,
      `insert into recordings (player_id, game_id, subject_id, grade, config, trace, score, outcome, mmr, step, for_friend, rematch_of)
       values ($1, 'penalti', 'matematik', 5, $2, $3, '{3,1}', 'win', 1000, 0, $4, $5) returning id`,
      [user, config, trace, extra.for_friend ?? null, extra.rematch_of ?? null],
    );

  it("her oyuncunun yalnızca kendisinin gördüğü bir arkadaş kodu olur", async () => {
    await as(D, `select sync_player('Deniz', 5::smallint, 'kobalt')`);
    await as(E, `select sync_player('Ece', 6::smallint, 'mercan')`);
    await as(F, `select sync_player('Fatih', 5::smallint, 'zumrut')`);
    const d = await codeOf(D);
    expect(d).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(await codeOf(E)).not.toBe(d);
    expect(await as(E, `select * from friend_codes`)).toHaveLength(1);
    // Eski oyuncuların da kodu vardır.
    expect(await codeOf(A)).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
  });

  it("kodla iki yönlü arkadaş eklenir; yanlış kod ve kendi kodu reddedilir", async () => {
    const [{ add_friend }] = await as<{ add_friend: string }>(D, `select add_friend($1)`, [(await codeOf(E)).toLowerCase()]);
    expect(add_friend).toBe("Ece");
    expect((await as<{ nickname: string }>(D, `select * from my_friends()`)).map((f) => f.nickname)).toEqual(["Ece"]);
    expect((await as<{ nickname: string }>(E, `select * from my_friends()`)).map((f) => f.nickname)).toEqual(["Deniz"]);
    expect((await as<{ add_friend: string | null }>(D, `select add_friend('ZZZZZZ')`))[0].add_friend).toBeNull();
    await expect(as(D, `select add_friend($1)`, [await codeOf(D)])).rejects.toThrow(/kendi kodun/);
    // Başkasının arkadaş listesi görülmez.
    expect(await as(F, `select * from friendships`)).toHaveLength(0);
  });

  it("arkadaşa gönderilen kayıt ona meydan okuma olur, başkasına çıkmaz", async () => {
    const [sent] = await recordFor(D, { for_friend: E });
    const challenges = await as<{ recording_id: string; nickname: string }>(E, `select * from my_challenges()`);
    expect(challenges).toEqual([expect.objectContaining({ recording_id: sent.id, nickname: "Deniz" })]);
    // Fatih aynı sınıfta olsa da Ece'ye gönderilen kaydı rastgele eşleşmede bulamaz.
    expect(await as(F, `select * from find_rival(5::smallint)`)).toHaveLength(0);
    // Arkadaş olmayana gönderilen kaydın alıcısı boşaltılır.
    const [stray] = await recordFor(D, { for_friend: F });
    expect((await db.query<{ for_friend: string | null }>(`select for_friend from recordings where id = $1`, [stray.id])).rows[0].for_friend).toBeNull();
  });

  it("arkadaş eşleşmesi önce gönderilen kaydı verir, sınıf farkını önemsemez", async () => {
    const [first] = await as<{ recording_id: string; grade: number; nickname: string }>(E, `select * from friend_rival($1)`, [D]);
    expect(first).toMatchObject({ nickname: "Deniz", grade: 5 });
    const [{ recording_id }] = await as<{ recording_id: string }>(E, `select recording_id from my_challenges()`);
    expect(first.recording_id).toBe(recording_id);
    // Arkadaş olmayanın kaydı istenemez.
    expect(await as(F, `select * from friend_rival($1)`, [D])).toHaveLength(0);
  });

  it("oynanan meydan okuma düşer, sonuç iki tarafın arkadaş listesine işlenir", async () => {
    const [{ recording_id }] = await as<{ recording_id: string }>(E, `select recording_id from my_challenges()`);
    await as(E, `select report_duel($1, 'win', '{4,3}')`, [recording_id]);
    expect(await as(E, `select * from my_challenges()`)).toHaveLength(0);
    const [ece] = await as<{ wins: number; losses: number }>(E, `select * from my_friends()`);
    expect(ece).toMatchObject({ wins: 1, losses: 0 });
    const [deniz] = await as<{ wins: number; losses: number }>(D, `select * from my_friends()`);
    expect(deniz).toMatchObject({ wins: 0, losses: 1 });
  });

  it("bir kayda karşı oynanmış maçın kaydı (aynı sorular) ilk kaydın sahibine gelmez", async () => {
    const [mine] = await recordFor(D);
    await recordFor(E, { rematch_of: mine.id });
    expect(await as(D, `select * from friend_rival($1)`, [E])).toHaveLength(0);
    expect(await as(D, `select * from find_rival(6::smallint)`)).toHaveLength(0);
  });

  it("arkadaşlıktan çıkarma iki yönlüdür", async () => {
    await as(E, `select remove_friend($1)`, [D]);
    expect(await as(D, `select * from my_friends()`)).toHaveLength(0);
    expect(await as(E, `select * from my_friends()`)).toHaveLength(0);
  });

  it("kod tahmini saatte 20 denemeyle sınırlıdır", async () => {
    for (let i = 0; i < 20; i++) await as(F, `select add_friend('AAAAAA')`);
    await expect(as(F, `select add_friend('AAAAAA')`)).rejects.toThrow(/çok deneme/);
  });
});
