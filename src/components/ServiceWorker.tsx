"use client";

import { useEffect } from "react";
import { isNative } from "@/native/platform";

/** Yalnızca derlenmiş sürümde kaydolur; geliştirme sırasında önbellek karışıklığı yaratmaz. */
export function ServiceWorker() {
  useEffect(() => {
    // Uygulamada (Android, iOS) dosyalar zaten cihazdadır; önbellek yalnızca tarayıcıda gerekir.
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator) || isNative()) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // çevrimdışı destek olmadan da uygulama çalışır
    });
  }, []);
  return null;
}
