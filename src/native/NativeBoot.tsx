"use client";

import { useEffect } from "react";
import { isNative } from "./platform";

/**
 * Uygulamanın (Android, iOS) açılışı: durum çubuğunu ve açılış ekranını ayarlar, Android'in geri
 * tuşunu sayfa geçmişine bağlar. Tarayıcıda hiçbir şey yapmaz. Uygulama derlemesinde kök sayfa mobil
 * uygulamanın kendisidir: Capacitor uzantısız her adrese kökteki index.html'i verdiği için uygulama
 * tam sayfa geçişi yapmaz, tek sayfada kalır.
 */
export function NativeBoot() {
  useEffect(() => {
    if (!isNative()) return;
    let off: (() => void) | undefined;
    void (async () => {
      const [{ SplashScreen }, { StatusBar, Style }, { App }] = await Promise.all([import("@capacitor/splash-screen"), import("@capacitor/status-bar"), import("@capacitor/app")]);
      StatusBar.setStyle({ style: Style.Dark }).catch(() => undefined);
      // Yatay oyunda durum çubuğu yer kaplamasın.
      StatusBar.hide().catch(() => undefined);
      SplashScreen.hide({ fadeOutDuration: 250 }).catch(() => undefined);
      const handle = await App.addListener("backButton", ({ canGoBack }) => {
        // Önce uygulama kendisi geri gider (maçtan çıkma sorusu, ana ekrana dönüş); karşılayan olmazsa
        // önceki sayfaya döner ya da uygulama arka plana alınır.
        const back = new Event(BACK_EVENT, { cancelable: true });
        if (!window.dispatchEvent(back)) return;
        if (canGoBack) history.back();
        else void App.minimizeApp();
      });
      off = () => void handle.remove();
    })();
    return () => off?.();
  }, []);
  return null;
}

/** Android geri tuşu: ekranlar bu olayı dinler, karşıladıklarında `preventDefault` çağırır. */
export const BACK_EVENT = "oynabil:geri";

/** Dokunuşa titreşim: uygulamada telefonun titreşim motoru, tarayıcıda Vibration API. */
export function haptic() {
  if (isNative()) {
    void import("@capacitor/haptics").then(({ Haptics, ImpactStyle }) => Haptics.impact({ style: ImpactStyle.Light })).catch(() => undefined);
    return;
  }
  try {
    navigator.vibrate?.(8);
  } catch {
    // Titreşim desteklenmiyorsa sessizce geçilir.
  }
}
