import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Android ve iOS uygulaması: durağan site (`out/`) uygulamanın içine gömülür, internetsiz açılır.
 * Uygulama doğrudan mobil lobiyle (`/mobil`) başlar (bkz. src/native/NativeBoot.tsx).
 * `appId` mağazaya ilk yüklemeden sonra değiştirilemez (bkz. docs/MOBIL-UYGULAMA.md).
 */
const config: CapacitorConfig = {
  appId: "com.oynabil.app",
  appName: "OynaBil",
  webDir: "out",
  backgroundColor: "#0c1b3a",
  android: { allowMixedContent: false },
  ios: { contentInset: "never", scrollEnabled: false },
  plugins: {
    SplashScreen: { launchAutoHide: false, backgroundColor: "#0c1b3a", showSpinner: false },
    // Oyun yatay ve tam ekran oynanır: sistem çubukları gizlenir (kenardan kaydırınca kısa süre görünür).
    SystemBars: { hidden: true, insetsHandling: "css" },
    StatusBar: { style: "DARK", backgroundColor: "#0c1b3a", overlaysWebView: false },
  },
};

export default config;
