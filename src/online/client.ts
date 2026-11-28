"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { onlineConfigured, SUPABASE_ANON_KEY, SUPABASE_URL } from "./config";

/**
 * Supabase istemcisi: ilk çağrıda yüklenir (çevrimdışı derlemede paket hiç indirilmez) ve oturum yoksa
 * anonim oturum açar. Oturum telefonda saklanır; uygulama silinince yeni bir anonim hesap açılır.
 */
let ready: Promise<SupabaseClient | null> | null = null;

/** Ağ yavaşsa ya da yoksa maç beklemez: bu süreyi aşan istek boş döner. */
export const ONLINE_TIMEOUT_MS = 4500;

export function withTimeout<T>(p: PromiseLike<T>, ms = ONLINE_TIMEOUT_MS): Promise<T | null> {
  return Promise.race([Promise.resolve(p), new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

async function connect(): Promise<SupabaseClient | null> {
  const { createClient } = await import("@supabase/supabase-js");
  const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "oynabil.cevrimici.oturum" },
  });
  const { data } = await client.auth.getSession();
  if (!data.session) {
    const { error } = await client.auth.signInAnonymously();
    if (error) throw error;
  }
  return client;
}

/** Bağlı istemci; ayar yoksa, ağ yoksa ya da oturum açılamazsa `null` (sonraki çağrı yeniden dener). */
export async function online(): Promise<SupabaseClient | null> {
  if (!onlineConfigured() || typeof window === "undefined") return null;
  if (!ready) {
    ready = withTimeout(connect()).catch(() => null);
    ready.then((c) => {
      if (!c) ready = null;
    });
  }
  return ready;
}

/** Oturumu unutur (veriler silindikten sonra): bir sonraki bağlantı yeni bir anonim hesap açar. */
export async function forget() {
  const c = await ready;
  ready = null;
  await c?.auth.signOut().catch(() => {});
}
