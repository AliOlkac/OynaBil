"use client";

import { motion } from "motion/react";
import { Radio, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { GameGlyph } from "@/components/game/GameGlyph";
import { TeamEmblem } from "@/components/ui/TeamEmblem";
import { getGame } from "@/games/registry";
import { TEAM_STYLES } from "@/games/teams";
import type { FriendRow } from "@/online/api";
import { hostLive, inviteCompatible, isLiveGame, LIVE_GAMES, type Hosting, type Invite, type LiveGameId, type LivePlayer, type LiveSession, type LiveStart } from "@/online/live";
import { spring } from "@/lib/motion";
import { GameButton, Panel, tap } from "./parts";
import type { ActiveMatch, Profile } from "./profile";

/**
 * Canlı maç kurma: oyuncu oyunu seçer, arkadaşına davet gider; arkadaş katılınca maç iki telefonda
 * aynı anda başlar. Davet beklenirken geri çekilebilir.
 */
export function LiveHost({
  p,
  me,
  friend,
  prepare,
  onStart,
  onClose,
  auto,
}: {
  /** Rövanş: bu oyunla davet hemen gönderilir. */
  auto?: LiveGameId;
  p: Profile;
  me: LivePlayer | null;
  friend: Pick<FriendRow, "friend_id" | "nickname" | "color">;
  /** Seçilen oyunla maçı hazırlar (soru destesi, tohum). */
  prepare: (game: LiveGameId) => Promise<{ active: ActiveMatch; start: LiveStart; adapt?: (guestSeen: string[]) => Promise<LiveStart> } | null>;
  onStart: (active: ActiveMatch, session: LiveSession, room: string) => void;
  onClose: () => void;
}) {
  const [game, setGame] = useState<LiveGameId>(auto ?? (isLiveGame(p.game) ? p.game : "penalti"));
  const [state, setState] = useState<"secim" | "hazirlaniyor" | "bekliyor" | "ret" | "sure" | "eski" | "hata">("secim");
  const hosting = useRef<Hosting | null>(null);
  useEffect(() => () => hosting.current?.cancel(), []);
  const friendStyle = TEAM_STYLES[friend.color];

  const invite = async () => {
    if (!me) return setState("hata");
    setState("hazirlaniyor");
    const ready = await prepare(game);
    if (!ready) return setState("hata");
    const h = await hostLive(friend.friend_id, me, ready.start, {
      onJoined: (session, room, start) => {
        hosting.current = null;
        onStart({ ...ready.active, config: { ...ready.active.config, deckIds: start.config.deckIds } }, session, room);
      },
      onDeclined: (why) => {
        hosting.current = null;
        setState(why);
      },
    }, ready.adapt);
    if (!h) return setState("hata");
    hosting.current = h;
    setState("bekliyor");
  };

  // Rövanşta oyuncu kimliği hazır olur olmaz davet kendiliğinden gider.
  const started = useRef(false);
  useEffect(() => {
    if (!auto || !me || started.current) return;
    started.current = true;
    void invite();
    // Yalnızca kimlik hazır olduğunda bir kez çalışır.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, me]);

  return (
    <div className="board flex h-dvh flex-col bg-ink-950">
      <div className="mx-auto flex w-full max-w-md min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
        <header className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Kapat"
            onClick={() => {
              hosting.current?.cancel();
              onClose();
            }}
            className="grid size-10 place-items-center rounded-xl text-ink-300"
          >
            <X className="size-6" />
          </button>
          <h1 className="flex-1 text-2xl font-bold">Canlı maç</h1>
        </header>

        <div className="flex items-center justify-center gap-4">
          <TeamEmblem color={p.color} className="size-16" />
          <p className="text-4xl font-bold text-kehribar">VS</p>
          <TeamEmblem color={friend.color} className="size-16" />
        </div>
        <p className="-mt-2 text-center text-2xl font-bold" style={{ color: friendStyle.base }}>
          {friend.nickname}
        </p>

        {state === "secim" || state === "hazirlaniyor" || state === "hata" ? (
          <>
            <p className="text-base font-bold text-ink-300">Hangi oyun?</p>
            <div className="grid grid-cols-2 gap-2 yatay:grid-cols-5" role="radiogroup" aria-label="Oyun">
              {LIVE_GAMES.map((g) => (
                <button
                  key={g}
                  type="button"
                  role="radio"
                  aria-checked={game === g}
                  onClick={() => {
                    tap();
                    setGame(g);
                  }}
                  className={`flex flex-col items-center gap-1 rounded-2xl py-3 ${game === g ? "bg-ink-700 outline-3 outline-kehribar" : "bg-ink-850"}`}
                >
                  <GameGlyph id={g} selected={game === g} />
                  <span className="text-base font-bold">{getGame(g)?.name}</span>
                </button>
              ))}
            </div>
            {state === "hata" && <p className="text-center text-base font-semibold text-mercan">Bağlanılamadı. İnternet bağlantını kontrol edip yeniden dene.</p>}
            <GameButton onPress={invite} disabled={state === "hazirlaniyor"} className="mt-auto !text-2xl">
              <Radio className="size-6" /> {state === "hazirlaniyor" ? "Hazırlanıyor…" : "Davet gönder"}
            </GameButton>
          </>
        ) : (
          <Panel className="flex flex-col items-center gap-3 text-center">
            {state === "bekliyor" ? (
              <>
                <motion.span className="size-14 rounded-full border-8 border-ink-700 border-t-kehribar" animate={{ rotate: 360 }} transition={{ duration: 0.9, repeat: Infinity, ease: "linear" }} />
                <p className="text-xl font-bold">{friend.nickname} bekleniyor…</p>
                <p className="text-base text-ink-300">
                  {`${getGame(game)?.name} için davet gitti. ${friend.nickname} uygulamayı açıp "Katıl"a dokununca maç başlar.`}
                </p>
              </>
            ) : (
              <>
                <p className="text-xl font-bold">{state === "ret" ? `${friend.nickname} daveti kabul etmedi.` : state === "eski" ? `${friend.nickname} uygulamayı güncellemeli. Canlı maç için ikinizde de son sürüm olmalı.` : `${friend.nickname} cevap vermedi.`}</p>
                <p className="text-base text-ink-300">Uygulaması açık değilse önce açmasını iste, sonra yeniden davet et.</p>
                <GameButton onPress={() => setState("secim")}>Yeniden dene</GameButton>
              </>
            )}
            <button
              type="button"
              className="text-base font-semibold text-ink-400 underline"
              onClick={() => {
                hosting.current?.cancel();
                onClose();
              }}
            >
              Vazgeç
            </button>
          </Panel>
        )}
      </div>
    </div>
  );
}

/** Gelen canlı maç daveti: ekranın üstünde açılır. */
export function InviteCard({ invite, busy, failed, onAccept, onDecline }: { invite: Invite; busy: boolean; failed: boolean; onAccept: () => void; onDecline: () => void }) {
  const style = TEAM_STYLES[invite.from.color] ?? TEAM_STYLES.mercan;
  return (
    <div className="fixed inset-x-0 top-0 z-40 px-3 pt-[max(0.75rem,env(safe-area-inset-top))]" role="alertdialog" aria-label="Canlı maç daveti">
      <motion.div className="mx-auto flex max-w-md flex-col gap-3 rounded-3xl bg-ink-800 p-4 shadow-[0_1rem_2rem_rgb(0_0_0/0.45)] outline-3 outline-kehribar" initial={{ y: -40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={spring.enter}>
        <div className="flex items-center gap-3">
          <TeamEmblem color={invite.from.color} className="size-12 shrink-0" />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-xl font-bold" style={{ color: style.base }}>
              {invite.from.name}
            </p>
            <p className="text-base font-semibold text-cream">seni canlı maça çağırıyor: {getGame(invite.game)?.name}</p>
          </div>
        </div>
        {failed && <p className="text-base font-semibold text-mercan">Maça bağlanılamadı. Davet süresi dolmuş olabilir.</p>}
        {inviteCompatible(invite) ? (
          <div className="grid grid-cols-2 gap-2">
            <GameButton tone="ghost" onPress={onDecline} disabled={busy}>
              Hayır
            </GameButton>
            <GameButton tone="green" onPress={onAccept} disabled={busy}>
              {busy ? "Bağlanıyor…" : "Katıl"}
            </GameButton>
          </div>
        ) : (
          <>
            <p className="text-base font-semibold text-kehribar">Sürümleriniz farklı. Canlı maç için ikinizde de uygulamanın son sürümü olmalı.</p>
            <GameButton tone="ghost" onPress={onDecline}>
              Tamam
            </GameButton>
          </>
        )}
      </motion.div>
    </div>
  );
}
