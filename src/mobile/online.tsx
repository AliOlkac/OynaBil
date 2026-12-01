"use client";

import { Copy, Radio, Share2, Swords, UserPlus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { TeamEmblem } from "@/components/ui/TeamEmblem";
import type { Grade } from "@/core/model";
import { getGame } from "@/games/registry";
import { TEAM_STYLES } from "@/games/teams";
import {
  addFriend,
  deleteMyData,
  leaderboard,
  myChallengers,
  myChallenges,
  myFriendCode,
  myFriends,
  removeFriend,
  type BoardRow,
  type ChallengeRow,
  type ChallengerRow,
  type FriendRow,
} from "@/online/api";
import { onlineConfigured } from "@/online/config";
import { rankName, tierOf } from "./league";
import { GameButton, Panel, Toggle } from "./parts";
import { updateProfile, type Profile } from "./profile";

/** Sınıf grubu: sıralama bu gruplar içinde yapılır (supabase/migrations, leaderboard). */
export function gradeBand(grade: Grade): string {
  if (grade <= 4) return "1–4. sınıflar";
  if (grade <= 6) return "5–6. sınıflar";
  if (grade <= 8) return "7–8. sınıflar";
  return "9–12. sınıflar";
}

type Loaded<T> = { state: "loading" } | { state: "failed" } | { state: "ok"; rows: T[] };

/** Çevrimiçi sıralama ve oyuncunun kayıtlarına karşı oynayanlar (Lig sekmesi). */
export function OnlineBoard({ p }: { p: Profile }) {
  const [board, setBoard] = useState<Loaded<BoardRow>>({ state: "loading" });
  const [challengers, setChallengers] = useState<ChallengerRow[]>([]);
  useEffect(() => {
    let live = true;
    leaderboard(p.grade).then((rows) => live && setBoard(rows ? { state: "ok", rows } : { state: "failed" }));
    myChallengers().then((rows) => live && setChallengers(rows ?? []));
    return () => {
      live = false;
    };
  }, [p.grade]);

  const rows = board.state === "ok" ? board.rows : [];
  const top = rows.filter((r) => r.rank <= 10);
  const mine = rows.find((r) => r.me && r.rank > 10);
  return (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-xl font-bold">Sıralama</h2>
        <p className="text-sm font-semibold text-ink-300">{gradeBand(p.grade)}</p>
      </div>
      {board.state === "loading" && (
        <div className="flex flex-col gap-2" aria-label="Sıralama yükleniyor">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-2xl bg-ink-850 motion-reduce:animate-none" />
          ))}
        </div>
      )}
      {board.state === "failed" && <p className="text-base text-ink-300">Sıralama şu an açılamadı. İnternet bağlantını kontrol et.</p>}
      {board.state === "ok" && rows.length === 0 && <p className="text-base text-ink-300">Henüz sıralamada kimse yok. İlk maçını oynayan listeye girer.</p>}
      {top.length > 0 && (
        <ol className="flex flex-col gap-1.5">
          {top.map((r) => (
            <BoardLine key={`${r.rank}-${r.nickname}`} row={r} />
          ))}
          {mine && (
            <>
              <li aria-hidden className="text-center text-ink-500">
                ⋯
              </li>
              <BoardLine row={mine} />
            </>
          )}
        </ol>
      )}
      {challengers.length > 0 && (
        <>
          <h2 className="text-xl font-bold">Sana meydan okuyanlar</h2>
          <ul className="flex flex-col gap-1.5">
            {challengers.map((c, i) => {
              // Sonuç rakibin gözündendir; burada oyuncunun gözünden yazılır.
              const mine = c.outcome === "win" ? "loss" : c.outcome === "loss" ? "win" : "draw";
              return (
                <li key={`${c.created_at}-${i}`} className="flex items-center gap-3 rounded-2xl bg-ink-850 px-3 py-2">
                  <TeamEmblem color={c.color} className="size-8 shrink-0" />
                  <div className="min-w-0 flex-1 leading-tight">
                    <p className="truncate text-base font-bold" style={{ color: TEAM_STYLES[c.color].base }}>
                      {c.nickname}
                    </p>
                    <p className="truncate text-sm text-ink-300">
                      {getGame(c.game_id)?.name} · {rankName(c.step)}
                    </p>
                  </div>
                  <p className={`tabular text-base font-bold ${mine === "win" ? "text-zumrut" : mine === "loss" ? "text-mercan" : "text-ink-300"}`}>
                    {mine === "win" ? "Kaydın kazandı" : mine === "loss" ? "Seni yendi" : "Berabere"} · {c.score[1]}–{c.score[0]}
                  </p>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </>
  );
}

function BoardLine({ row }: { row: BoardRow }) {
  return (
    <li className={`flex items-center gap-3 rounded-2xl px-3 py-2 ${row.me ? "bg-ink-700 outline-2 outline-kehribar" : "bg-ink-850"}`}>
      <span className={`tabular w-7 shrink-0 text-center text-lg font-bold ${row.rank <= 3 ? "text-kehribar" : "text-ink-300"}`}>{row.rank}</span>
      <TeamEmblem color={row.color} className="size-8 shrink-0" />
      <p className="min-w-0 flex-1 truncate text-base font-bold">{row.me ? `${row.nickname} (sen)` : row.nickname}</p>
      <p className="shrink-0 text-sm font-bold" style={{ color: tierOf(row.step).color }}>
        {rankName(row.step)}
      </p>
    </li>
  );
}

/** Profil sekmesi: çevrimiçi oyunu aç/kapa ve sunucudaki verileri sil. */
export function OnlineSettings({ p }: { p: Profile }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <Toggle label="Gerçek rakipler (çevrimiçi)" on={p.online} onChange={(online) => updateProfile({ online })} />
      <p className="px-1 text-sm leading-snug text-ink-400">
        Takma adın, sınıfın, lig durumun ve maçlardaki hamlelerin sunucuda saklanır. E-posta, telefon ya da konum alınmaz.
      </p>
      {confirming ? (
        <Panel className="flex flex-col gap-3">
          <p className="text-lg font-bold">Sunucudaki bütün verilerin silinsin mi?</p>
          <p className="text-base text-ink-300">Sıralamadan çıkarsın, kayıtların başkalarına rakip olmaz. Telefondaki ligin kalır.</p>
          <div className="grid grid-cols-2 gap-3">
            <GameButton tone="ghost" onPress={() => setConfirming(false)} disabled={busy}>
              Vazgeç
            </GameButton>
            <GameButton
              tone="red"
              disabled={busy}
              onPress={async () => {
                setBusy(true);
                const ok = await deleteMyData();
                setBusy(false);
                setConfirming(false);
                if (ok) updateProfile({ online: false });
                setNotice(ok ? "Çevrimiçi verilerin silindi. Çevrimiçi oyun kapatıldı." : "Silinemedi. İnternete bağlanıp yeniden dene.");
              }}
            >
              Sil
            </GameButton>
          </div>
        </Panel>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className="self-start rounded-xl px-2 py-1 text-base font-semibold text-ink-400 underline">
          Çevrimiçi verilerimi sil
        </button>
      )}
      {notice && (
        <p className="px-1 text-base font-semibold text-firuze" role="status">
          {notice}
        </p>
      )}
    </div>
  );
}

const ADD_MESSAGE = {
  yok: "Bu kodla bir oyuncu bulunamadı. Harfleri kontrol et.",
  kendi: "Bu senin kendi kodun.",
  "cok-deneme": "Çok fazla deneme yaptın. Biraz sonra yeniden dene.",
  "cok-arkadas": "En fazla 50 arkadaş ekleyebilirsin.",
  ag: "Bağlanılamadı. İnternet bağlantını kontrol et.",
} as const;

/** Arkadaş kodunda kullanılan harfler (karışmasın diye I, O, 0 ve 1 yok). */
const cleanCode = (raw: string) =>
  raw
    .toLocaleUpperCase("tr")
    .replace(/İ/g, "I")
    .replace(/[^A-HJ-NP-Z2-9]/g, "")
    .slice(0, 6);

type Friend = Pick<FriendRow, "friend_id" | "nickname">;

/**
 * Arkadaşlar sekmesi: oyuncunun arkadaş kodu, kodla arkadaş ekleme, gelen meydan okumalar ve arkadaş
 * listesi. Meydan okunan arkadaşın bekleyen maçı varsa ona karşı oynanır, yoksa maç ona gönderilir.
 */
export function FriendsTab({
  p,
  busy,
  notice,
  onChallenge,
  onLive,
}: {
  p: Profile;
  busy: boolean;
  notice: string | null;
  onChallenge: (friend: Friend) => void;
  /** Canlı maça davet: arkadaş aynı anda oynar. */
  onLive: (friend: Pick<FriendRow, "friend_id" | "nickname" | "color">) => void;
}) {
  const [code, setCode] = useState<string | null>(null);
  const [friends, setFriends] = useState<Loaded<FriendRow>>({ state: "loading" });
  const [challenges, setChallenges] = useState<ChallengeRow[]>([]);
  const [input, setInput] = useState("");
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const live = p.online && onlineConfigured();

  const load = useCallback(() => {
    if (!live) return;
    myFriendCode().then(setCode);
    myFriends().then((rows) => setFriends(rows ? { state: "ok", rows } : { state: "failed" }));
    myChallenges().then((rows) => setChallenges(rows ?? []));
  }, [live]);
  useEffect(load, [load]);

  if (!onlineConfigured()) return <p className="text-base text-ink-300">Bu sürümde çevrimiçi oyun yok.</p>;
  if (!p.online)
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-3xl font-bold">Arkadaşlar</h1>
        <Panel className="flex flex-col gap-3">
          <p className="text-lg font-bold">Arkadaşlarınla oynamak için çevrimiçi oyunu aç.</p>
          <GameButton onPress={() => updateProfile({ online: true })}>Çevrimiçi oyunu aç</GameButton>
        </Panel>
      </div>
    );

  const add = async () => {
    if (input.length !== 6 || adding) return;
    setAdding(true);
    const r = await addFriend(input);
    setAdding(false);
    setMessage(r.ok ? { ok: true, text: `${r.name} artık arkadaşın!` } : { ok: false, text: ADD_MESSAGE[r.reason] });
    if (r.ok) {
      setInput("");
      load();
    }
  };
  const share = async () => {
    if (!code) return;
    const text = `OynaBil'de benimle oyna! Arkadaş kodum: ${code}`;
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(code);
        setCopied(true);
      }
    } catch {
      // Paylaşım kapatıldı ya da izin verilmedi: kod ekranda yazılı kalır.
    }
  };
  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const rows = friends.state === "ok" ? friends.rows : [];
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-3xl font-bold">Arkadaşlar</h1>

      <Panel className="flex flex-col gap-2 text-center">
        <p className="text-sm font-bold tracking-wide text-ink-400 uppercase">Arkadaş kodun</p>
        <p className="tabular text-5xl font-bold tracking-[0.18em] text-kehribar" aria-label={code ? `Arkadaş kodun: ${code.split("").join(" ")}` : "Arkadaş kodun yükleniyor"}>
          {code ?? "······"}
        </p>
        <p className="text-sm text-ink-300">Bu kodu arkadaşına ver; o da seni eklesin.</p>
        <div className="mt-1 grid grid-cols-2 gap-2">
          <GameButton tone="ghost" onPress={copy} disabled={!code}>
            <Copy className="size-5" /> {copied ? "Kopyalandı" : "Kopyala"}
          </GameButton>
          <GameButton tone="ghost" onPress={share} disabled={!code}>
            <Share2 className="size-5" /> Paylaş
          </GameButton>
        </div>
      </Panel>

      <div className="flex flex-col gap-2">
        <label htmlFor="arkadas-kodu" className="text-base font-bold text-ink-300">
          Arkadaş ekle
        </label>
        <div className="flex gap-2">
          <input
            id="arkadas-kodu"
            value={input}
            onChange={(e) => {
              setInput(cleanCode(e.target.value));
              setMessage(null);
            }}
            onKeyDown={(e) => e.key === "Enter" && void add()}
            placeholder="Arkadaşının kodu"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            className="tabular min-w-0 flex-1 rounded-2xl bg-ink-950 px-4 py-3 text-2xl font-bold tracking-[0.15em] text-cream placeholder:text-base placeholder:tracking-normal placeholder:text-ink-600"
          />
          <GameButton tone="blue" onPress={add} disabled={input.length !== 6 || adding} className="shrink-0">
            <UserPlus className="size-5" /> Ekle
          </GameButton>
        </div>
        {message && (
          <p role="status" className={`px-1 text-base font-semibold ${message.ok ? "text-zumrut" : "text-mercan"}`}>
            {message.text}
          </p>
        )}
      </div>

      {notice && <p className="text-center text-base font-semibold text-mercan">{notice}</p>}

      {challenges.length > 0 && (
        <>
          <h2 className="text-xl font-bold">Sana meydan okudular</h2>
          <ul className="flex flex-col gap-2">
            {challenges.map((c) => (
              <li key={c.recording_id} className="flex items-center gap-3 rounded-2xl bg-ink-700 px-3 py-2.5 outline-2 outline-kehribar">
                <TeamEmblem color={c.color} className="size-10 shrink-0" />
                <div className="min-w-0 flex-1 leading-tight">
                  <p className="truncate text-lg font-bold" style={{ color: TEAM_STYLES[c.color].base }}>
                    {c.nickname}
                  </p>
                  <p className="truncate text-sm text-ink-300">{getGame(c.game_id)?.name} oynadı, sıra sende</p>
                </div>
                <GameButton onPress={() => onChallenge({ friend_id: c.friend_id, nickname: c.nickname })} disabled={busy} className="shrink-0 !px-4">
                  Oyna
                </GameButton>
              </li>
            ))}
          </ul>
        </>
      )}

      <h2 className="text-xl font-bold">Arkadaşların</h2>
      {friends.state === "loading" && (
        <div className="flex flex-col gap-2" aria-label="Arkadaşlar yükleniyor">
          {[0, 1].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-2xl bg-ink-850 motion-reduce:animate-none" />
          ))}
        </div>
      )}
      {friends.state === "failed" && <p className="text-base text-ink-300">Arkadaşların şu an yüklenemedi. İnternet bağlantını kontrol et.</p>}
      {friends.state === "ok" && rows.length === 0 && <p className="text-base text-ink-300">Henüz arkadaşın yok. Kodunu arkadaşına ver ya da onun kodunu yukarıya yaz.</p>}
      {rows.length > 0 && (
        <ul className="flex flex-col gap-2">
          {rows.map((f) => (
            <li key={f.friend_id} className="flex flex-col gap-2 rounded-2xl bg-ink-850 px-3 py-2.5">
              <div className="flex items-center gap-3">
                <TeamEmblem color={f.color} className="size-10 shrink-0" />
                <div className="min-w-0 flex-1 leading-tight">
                  <p className="truncate text-lg font-bold" style={{ color: TEAM_STYLES[f.color].base }}>
                    {f.nickname}
                  </p>
                  <p className="truncate text-sm text-ink-300">
                    {f.grade}. sınıf · {rankName(f.step)}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <GameButton onPress={() => onLive(f)} disabled={busy} className="!px-3">
                  <Radio className="size-5" /> Canlı oyna
                </GameButton>
                <GameButton tone="green" onPress={() => onChallenge(f)} disabled={busy} className="!px-3">
                  <Swords className="size-5" /> {f.waiting > 0 ? "Bekleyen maç" : "Meydan oku"}
                </GameButton>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold text-ink-300">
                <span className="tabular whitespace-nowrap">
                  Sen <span className="text-zumrut">{f.wins}</span> – <span className="text-mercan">{f.losses}</span> {f.nickname}
                  {f.draws > 0 && ` · ${f.draws} berabere`}
                </span>
                {f.waiting > 0 && <span className="rounded-full bg-kehribar px-2 py-0.5 text-xs font-bold text-ink-950">{f.waiting} maç seni bekliyor</span>}
                <span className="flex-1" />
                {removing === f.friend_id ? (
                  <>
                    <button type="button" className="font-bold text-mercan underline" onClick={() => removeFriend(f.friend_id).then(() => (setRemoving(null), load()))}>
                      Çıkar
                    </button>
                    <button type="button" className="underline" onClick={() => setRemoving(null)}>
                      Vazgeç
                    </button>
                  </>
                ) : (
                  <button type="button" className="text-ink-400 underline" onClick={() => setRemoving(f.friend_id)} aria-label={`${f.nickname} arkadaşlıktan çıkar`}>
                    Çıkar
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Panel className="text-base text-ink-300">
        <p>
          <b className="text-cream">Canlı oyna:</b> {"arkadaşına davet gider; o da uygulamada Katıl'a dokununca ikiniz aynı anda, aynı soruları oynarsınız."}
        </p>
        <p className="mt-1.5">
          <b className="text-cream">Meydan oku:</b> arkadaşın şu an oynamıyorsa onun bekleyen maçına karşı oynarsın; yoksa maçın ona gider, o da sonra sana karşı oynar.
        </p>
      </Panel>
    </div>
  );
}

/** Lobide gelen meydan okumaların duyurusu: dokununca Arkadaşlar sekmesi açılır. */
export function ChallengeBanner({ p, onOpen }: { p: Profile; onOpen: () => void }) {
  const [list, setList] = useState<ChallengeRow[]>([]);
  useEffect(() => {
    if (!p.online || !onlineConfigured()) return;
    let live = true;
    myChallenges().then((rows) => live && setList(rows ?? []));
    return () => {
      live = false;
    };
  }, [p.online]);
  if (list.length === 0) return null;
  const names = [...new Set(list.map((c) => c.nickname))];
  return (
    <button type="button" onClick={onOpen} className="flex items-center gap-3 rounded-2xl bg-ink-700 px-4 py-3 text-left outline-2 outline-kehribar">
      <Swords className="size-7 shrink-0 text-kehribar" />
      <span className="min-w-0 flex-1 text-base font-bold">
        {names.length === 1 ? `${names[0]} sana meydan okudu!` : `${names.length} arkadaşın sana meydan okudu!`}
        <span className="block text-sm font-semibold text-ink-300">Dokun ve cevap ver</span>
      </span>
    </button>
  );
}
