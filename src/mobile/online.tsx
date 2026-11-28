"use client";

import { useEffect, useState } from "react";
import { TeamEmblem } from "@/components/ui/TeamEmblem";
import type { Grade } from "@/core/model";
import { getGame } from "@/games/registry";
import { TEAM_STYLES } from "@/games/teams";
import { deleteMyData, leaderboard, myChallengers, type BoardRow, type ChallengerRow } from "@/online/api";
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
