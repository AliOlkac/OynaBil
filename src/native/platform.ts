import { Capacitor } from "@capacitor/core";

/** Android ya da iOS uygulamasının içinde mi çalışıyor (tarayıcıda false). */
export const isNative = () => typeof window !== "undefined" && Capacitor.isNativePlatform();
