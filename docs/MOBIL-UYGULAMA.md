# Mobil uygulama: Google Play ve App Store

OynaBil Mobil, mevcut web kodunun **Capacitor** ile sarılmış hâlidir. Oyunlar, sesler ve sorular uygulamanın içindedir; internet yalnızca çevrimiçi rakipler ve sıralama için gerekir (docs/CEVRIMICI.md).

| | |
|---|---|
| Uygulama kimliği | `com.oynabil.app` (ilk yüklemeden sonra **değiştirilemez**) |
| Android | `android/` · en az Android 7 (API 24), hedef API 36 |
| iOS | `ios/` · en az iOS 15 |
| Simge ve açılış ekranı | `assets/` → `npx capacitor-assets generate` |
| Ücret | Şimdilik her şey ücretsiz; reklam ve uygulama içi satın alma yok |

## Derleme

```bash
npm run build:app      # uygulama derlemesi (kök sayfa mobil uygulama) ve cap sync
npm run android:apk    # deneme APK'sı: android/app/build/outputs/apk/debug/app-debug.apk
npm run android:aab    # mağaza paketi: android/app/build/outputs/bundle/release/app-release.aab
```

`build:app`, `NEXT_PUBLIC_APP_SHELL=1` ile derler: Android'in yerel sunucusu uzantısız her adreste kökteki `index.html`'i açtığı için uygulamanın kök sayfası doğrudan mobil uygulamadır. Çevrimiçi oyun için `.env.local` dosyası derlemeden önce hazır olmalıdır.

Sürüm her yüklemede artırılır: Android'de `android/app/build.gradle` (`versionCode` +1, `versionName`), iOS'ta Xcode'da Version ve Build.

## Yol haritası

| Aşama | İş | Süre |
|---|---|---|
| 1 | Supabase projesi, çevrimiçi oyunun denenmesi (docs/CEVRIMICI.md) | 1 gün |
| 2 | Gizlilik politikası ve KVKK aydınlatma metni yayında (bir web adresi) | 1–2 gün |
| 3 | Google Play hesabı, kapalı test (en az 12 kişi, 14 gün) | 2–3 hafta |
| 4 | Apple Developer hesabı, bulutta iOS derlemesi, TestFlight | 1–2 hafta (3 ile paralel) |
| 5 | Mağaza sayfaları: ekran görüntüleri, açıklama, yaş derecelendirmesi, veri formları | 2–3 gün |
| 6 | Yayın; ilk hafta çökme ve yorum takibi | — |
| 7 | Canlı maç, arkadaşla oynama, sezonlar; para kazanma (aşağıda) | sonra |

## Google Play

1. **Hesap:** [play.google.com/console](https://play.google.com/console) → kişisel hesap, tek seferlik 25 dolar. Kimlik doğrulaması istenir (kimlik belgesi, adres). Şirket kurulursa kurumsal hesap D-U-N-S numarası ister ve kapalı test şartı yoktur.
2. **Kapalı test şartı (yeni kişisel hesaplar):** Üretime çıkmadan önce kapalı testte **en az 12 test kullanıcısı 14 gün kesintisiz** katılmış olmalıdır. Test kullanıcıları Gmail adresleriyle eklenir; öğretmen arkadaşlar, aile, öğrenci velileri uygundur. Bu sürede çıkan sorunlar düzeltilir, sonra "Üretime erişim başvurusu" yapılır.
3. **İmza anahtarı (bir kez, güvenle saklanır):**
   ```bash
   keytool -genkey -v -keystore android/oynabil-upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias oynabil
   ```
   `android/keystore.properties`:
   ```
   storeFile=oynabil-upload.jks
   storePassword=...
   keyAlias=oynabil
   keyPassword=...
   ```
   İkisi de `.gitignore`'dadır. Anahtar dosyasının ve parolanın yedeği ayrı bir yerde tutulur. Play App Signing açık kalır (Google asıl anahtarı saklar; yükleme anahtarı kaybolursa sıfırlanabilir).
4. **Paket:** `npm run android:aab` → `app-release.aab` Play Console'a yüklenir.
5. **Uygulama içeriği formları:**
   - **Hedef kitle:** 6–12 ve 13–15 yaş grupları seçilirse uygulama **Aileler Politikası**'na tabidir. OynaBil buna uygundur: reklam yok, konum yok, kişisel veri yok, anonim hesap.
   - **Veri güvenliği:** Toplanan veri: "Uygulama etkinliği → Uygulama içi etkileşimler" (maç hamleleri, lig durumu) ve "Kişisel bilgiler → Kullanıcı kimlikleri" (anonim kullanıcı kimliği, takma ad). Aktarımda şifrelenir. Kullanıcı silme isteyebilir: evet (uygulama içinde "Çevrimiçi verilerimi sil").
   - **İçerik derecelendirmesi (IARC):** Şiddet yok, sohbet yok, satın alma yok → "Herkes / 3+" beklenir.
   - **Hesap silme:** Uygulama hesap açtığı için (anonim de olsa) silme yolu istenir: uygulama içi düğme ve gizlilik sayfasında açıklama.
6. **Mağaza sayfası:** Kısa açıklama (80 karakter), uzun açıklama, 512×512 simge (`assets/icon-only.png`'den), 1024×500 tanıtım görseli, en az 2 telefon ekran görüntüsü (öneri: lobi, eşleşme, maç, maç sonu, lig).

## App Store

1. **Hesap:** [developer.apple.com/programs](https://developer.apple.com/programs/) → bireysel üyelik, yıllık 99 dolar. Apple Kimliğinde iki adımlı doğrulama açık olmalıdır.
2. **Mac olmadan derleme:** iOS paketi yalnızca macOS'ta Xcode ile derlenir. Bilgisayarında Mac yoksa bulut derlemesi kullanılır:
   - **Codemagic** (önerilen; Capacitor şablonu var, aylık ücretsiz macOS dakikası verir). Depo bağlanır, App Store Connect API anahtarı eklenir, iş akışı `npm ci && npm run build:app && npx cap sync ios`, ardından Xcode imzalama ve TestFlight'a yükleme.
   - Alternatif: GitHub Actions macOS çalıştırıcısı ya da kiralık Mac.
3. **App Store Connect:** Yeni uygulama, paket kimliği `com.oynabil.app`. Önce **TestFlight** ile iç test (100 kişiye kadar, inceleme gerekmez).
4. **Gizlilik etiketi:** Google'daki veri güvenliği formunun aynısı: kullanıcı kimliği ve oyun etkinliği, kimlikle ilişkilendirilmez, izleme (tracking) yok.
5. **Yaş derecelendirmesi:** 4+. **Kids kategorisi** seçilirse ek kurallar gelir (dış bağlantılara ebeveyn kapısı, üçüncü taraf analiz yok). İlk sürüm "Eğitim" kategorisinde yayınlanır; Kids kategorisi sonra değerlendirilir.
6. **İnceleme notu:** "Hesap anonimdir, giriş gerekmez. Çevrimiçi rakipler başka öğrencilerin önceden oynadığı maçların kaydıdır; sohbet yoktur."

## Gizlilik ve KVKK

- Gizlilik politikası her iki mağazada **zorunludur** ve herkese açık bir adreste durmalıdır (ör. web sitesinde `/gizlilik`). İçeriği: hangi veri (takma ad, sınıf, lig, maç kayıtları, anonim kimlik), neden (eşleşme, sıralama), nerede (Supabase, AB bölgesi), ne kadar süre (kayıtlar 60 gün), nasıl silinir (uygulama içi düğme, e-posta).
- Kullanıcılar çocuk olduğu için KVKK kapsamında veli bilgilendirmesi gerekir. Kişisel veri en aza indirildi; yine de aydınlatma metni ve gerekiyorsa VERBİS yükümlülüğü için bir hukukçuya danışılmalıdır.
- Uygulama, iletişim adresi olarak bir e-posta ister (mağaza sayfasında görünür); kişisel adres yerine ayrı bir destek adresi açılması önerilir.

## Para kazanma (sonra)

Şimdilik her şey ücretsiz. Kullanıcı tabanı oluşunca seçenekler:

1. **OynaBil Artı aboneliği** (aylık/yıllık): sınırsız dereceli maç, ek ders videoları, ayrıntılı zayıf konu raporu, veli paneli. Mağaza içi satın alma **RevenueCat** ile iki mağazada tek kodla yönetilir.
2. **Okul lisansı:** Öğretmen paneli ve sınıf ligi okullara yıllık lisansla satılır (mağaza dışı; ödeme web üzerinden).
3. **Görünüş eşyaları:** Forma, top, kale süsü; güç satılmaz (MOBIL-PLATFORM.md, ilke 3).

Çocuklara yönelik uygulamalarda reklam (özellikle kişiselleştirilmiş) mağaza kurallarıyla çok sınırlıdır; önerilmez.
