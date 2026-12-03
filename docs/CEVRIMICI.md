# Çevrimiçi oyun: gerçek rakipler

Mobil uygulamada (ve `/mobil` sayfasında) dereceli maçın rakibi önce **gerçek bir oyuncudur**. Sunucu Supabase'dir (Postgres, anonim oturum, satır güvenliği). Ayar yoksa ya da ağ yoksa uygulama eskisi gibi bilgisayar rakiple çalışır.

## Maç modeli: kayıtla düello

Canlı (aynı anda) maç, az oyuncu varken boş kalır ve fizik oyunlarında iki telefonun aynı sonucu görmesi zordur. Bu yüzden ilk aşama **kayıtla düello**dur (MOBIL-PLATFORM.md, "sıralı düello"):

1. Her dereceli maçta oyuncunun hamleleri kaydedilir: soruya ne kadar sürede, doğru mu cevap verdiği; basketboldaki mesafe seçimi ve güç çubuğu zamanlaması; okun gerildiği ve bırakıldığı an; şutun yönü, gücü, falsosu; sapanın açısı ve gücü. Kayıt küçüktür (birkaç kilobayt).
2. Maç bitince kayıt sunucuya yazılır (`recordings`).
3. Başka bir oyuncu OYNA'ya bastığında sunucu aynı sınıftan, beceri puanı yakın bir kayıt seçer (`find_rival`). Maç o kaydın tohumu ve destesiyle kurulur: iki oyuncu **aynı soruları aynı sırayla** görür.
4. Rakibin hamleleri kayıttaki zamanlamayla birebir tekrarlanır. Kayıtta olmayan anlar (o maçta hiç gelmemiş bir atış hakkı) rakibin beceri puanına göre bilgisayar kararıyla doldurulur.
5. Sonuç kaydın sahibine bildirilir (`duels`); Lig sekmesinde "Sana meydan okuyanlar" listesinde görünür.

Kod: `src/games/shared/solo.ts` (`Trace`, `recordMove`, `rivalMove`), her oyunun `Game.tsx` dosyasındaki `rivalMove` satırları, `src/online/` (istemci), `src/mobile/online.tsx` (sıralama, ayarlar), `supabase/migrations/` (şema).

Sonraki adım canlı maçtır: aynı hamle biçimi Supabase Realtime kanalından anında gönderilir.

## Canlı maç

İki arkadaş aynı anda, aynı maçı oynar (Yedi Bölge, Penaltı, Basketbol, Okçuluk, Kule Yıkmaca). Arkadaş sekmesinde **Canlı oyna** → oyun seçilir → arkadaşa davet gider; arkadaşın ekranında "… seni canlı maça çağırıyor" kartı çıkar, **Katıl**'a dokununca maç iki telefonda başlar.

- Bağlantı Supabase Realtime yayın kanallarıyladır, veritabanına yazılmaz (`src/online/live.ts`). `davet:<oyuncu>` kanalı davet kutusudur; `oda:<kod>` maçın kanalıdır (`katil`, `basla`, `hamle`, `nabiz`, `cik`).
- Maçı kuran tarafın oyunu, dersi, sınıfı, tohumu ve destesi kullanılır; iki telefon aynı soruları aynı sırayla görür. Her telefonda oyuncu soldadır.
- Hamlelerin biçimi kayıtlı düelloyla aynıdır.
- **Kim önce bildi (0.12.0):** İki telefonun saati ve sorunun açıldığı an aynı değildir. Karar mesajın varış sırasına
  değil, cevap sürelerine (sorunun o telefonda açılışından cevaba kadar geçen süre) göre verilir ve bir cevap ancak
  ötekinin daha hızlı bir cevabı olamayacağı kesinleşince uygulanır (`liveStep`, `src/games/shared/solo.ts`):
  rakibin cevabı geldiyse kısa süre kazanır (eşitlikte maçı kuran); rakip "cevap vermedim" (`pas`) ya da "senin süreni
  cevapsız geçtim" (`onay`) dediyse oyuncunun cevabı işlenir. Oyuncu bu arada seçtiği şıkkı "gönderildi" olarak görür.
  Süre de iki tarafta dolunca biter. Eski kural (cevap + 1,2 sn pay) gecikmede ve soru iki telefonda farklı anda
  açıldığında iki tarafı da "bilen" sayıyor, maç takılıyordu.
- **Sıradaki soru (0.12.0):** İki oyuncu da "geç"e basınca (ya da ikisinin de bekleme süresi dolunca) açılır
  (`useLiveNext`); ilk basan "Rakip bekleniyor…" yazısını görür. Soru iki telefonda birlikte açılır.
- **Kural sürümü:** Davet ve katılma mesajı `LIVE_PROTOCOL` taşır; sürümler farklıysa maç başlamaz, ekranda
  "uygulamayı güncelle" yazar.
- Kule Yıkmaca'da katılanın telefonunda sahne aynalıdır; rüzgâr da ters eser (`mirror` ayarı), yoksa aynı taş iki
  telefonda farklı yere düşer. Atış değerleri iki telefonda aynı duyarlılıkla (binde bir) kullanılır.
- Penaltıda şutçu ve kaleci 5 saniyede gizlice seçer; süre dolunca seçmeyen taraf "seçmedim" bildirir, penaltı iki tarafın da durumu bilinince çekilir.
- Yedi Bölge'de harita iki telefonda aynı olmalıdır: kuran batıda (Ege), katılan doğuda (Doğu Anadolu) başlar (`swap` ayarı); hamleler bölge numarasıyla gider.
- Canlı maçta duraklatma yoktur. Kaybolan mesaj iki saniyede bir gelen nabızla yeniden gelir. 12 saniye ses gelmezse ya da rakip maçtan çıkarsa maç bilgisayarla sürer ve ekranda yazar. Gerçek sunucuda sınandı (0.11.0): rakip uygulamayı kapatınca maç bilgisayarla biter; 6 saniyelik kesintide iki telefon aynı sonucu görür; 20 saniyelik kesintide iki taraf da maçı bilgisayara karşı bitirir, sonuçlar ayrışabilir.

### Çevrimiçi işareti ve rövanş

- Uygulama açıkken her oyuncu kendi `varlik:<oyuncu>` kanalında durumunu yayınlar (Realtime Presence): lobide ya da maçta. Arkadaş listesi açıkken arkadaşların kanalları izlenir; yeşil nokta "Çevrimiçi", sarı "Maçta", işaret yoksa çevrimdışı. Çevrimiçi arkadaşlar listenin üstündedir.
- Canlı maç bitince maç sonu ekranında **Rövanş** düğmesi vardır: aynı arkadaşa aynı oyunla davet hemen gider. Davet kartı maç dışındaki her ekranda (maç sonu dahil) görünür.
- İki taraf aynı anda rövanş isterse davetler çakışmaz: kimliği büyük olan kendiliğinden ötekinin davetine katılır.

## Arkadaşlar ve meydan okuma

- Her oyuncunun 6 harflik bir **arkadaş kodu** vardır (`friend_codes`; yalnızca sahibi görür). Kodu bilen oyuncuyu **Arkadaş** sekmesinden ekler; arkadaşlık iki yönlüdür ve iki taraf da çıkarabilir. Kod tahmini saatte 20 denemeyle sınırlıdır.
- **Meydan oku** (uygulamadan kaldırıldı, sunucu işlevleri duruyor; arkadaşla oyun artık canlı maçtır): arkadaşın bekleyen bir kaydı varsa ona karşı oynanır (önce sana gönderilenler). Yoksa bilgisayara karşı oynanır ve maçın kaydı arkadaşa meydan okuma olarak gider (`recordings.for_friend`); arkadaş lobide "… sana meydan okudu!" duyurusunu görür.
- Arkadaşa gönderilen kayıt rastgele eşleşmede başkasına çıkmaz. Bir kayda karşı oynanmış maçın kaydı (`rematch_of`) aynı soruları içerdiği için ilk kaydın sahibine rakip olarak gelmez.
- Arkadaşların sınıfı farklı olabilir: maç kaydın sınıfının sorularıyla oynanır.
- Arkadaş listesinde aradaki galibiyet ve yenilgiler görünür (`my_friends`). Sohbet yoktur.
- Şema: `supabase/migrations/20261201000000_arkadaslar.sql` (ilk göçten sonra SQL Editor'da çalıştırılır). `20261202000000_yedi_bolge.sql`, Yedi Bölge maç kayıtlarının saklanmasına izin verir.

## Veri ve çocuk güvenliği

- Hesap **anonimdir**: e-posta, telefon, gerçek ad, konum, reklam kimliği alınmaz.
- Sunucuda tutulan: takma ad (2–16 harf/rakam), sınıf, amblem rengi, lig durumu, maç kayıtları ve düello sonuçları.
- Sohbet ve serbest metin yoktur; takma ad dışında oyuncular arasında yazı geçmez. Takma ad girerken "Gerçek adını yazma" uyarısı vardır.
- Profil sekmesinde **Çevrimiçi verilerimi sil**: oyuncuyu, kayıtlarını, düellolarını ve anonim hesabı siler (`delete_me`). Mağazaların hesap silme şartını karşılar.
- Başka oyunculardan gelen kayıtlar istemcide şemayla denetlenir (`src/online/api.ts`, `parseRival`); bozuk kayıt kullanılmaz.

## Kurulum (bir kez)

OynaBil'in projesi kuruldu (`rplsuvgycbgtjweuoqwt`, Frankfurt); adres ve yayın anahtarı `.env.production` dosyasındadır, her derlemeye kendiliğinden girer. Aşağıdaki adımlar yeni bir proje için.

1. **Proje aç:** [supabase.com](https://supabase.com) → New project. Bölge olarak Avrupa (ör. Frankfurt) seç. Ücretsiz plan başlangıç için yeter.
2. **Anonim oturumu aç:** Authentication → Sign In / Providers → "Allow anonymous sign-ins" açık. İsteğe bağlı: Attack Protection → CAPTCHA (hCaptcha/Turnstile) ile kötüye kullanımı sınırla.
3. **Şemayı kur:** SQL Editor → `supabase/migrations/20261128000000_cevrimici.sql` dosyasının içeriğini yapıştır → Run. (Supabase CLI kullanılıyorsa: `supabase link` ve `supabase db push`.)
4. **Anahtarları al:** Project Settings → API → Project URL ve `anon` `public` anahtar.
5. **Derlemeye ver:** Proje kökünde `.env.local` dosyası (`.env.example`'dan kopyala):
   ```
   NEXT_PUBLIC_SUPABASE_URL=https://<proje>.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon anahtar>
   ```
   Sonra `npm run build:app` (mobil uygulama) ya da `npm run build` (web). Web sürümü yayındaysa aynı iki değişken yayın ortamına da eklenir.

`service_role` anahtarı **asla** uygulamaya ya da depoya konmaz.

## Bakım

- Eski kayıtlar: 30 günden eski kayıtlar eşleşmede kullanılmaz. Yer açmak için ayda bir: `delete from recordings where created_at < now() - interval '60 days';` (Database → Cron ile otomatikleştirilebilir).
- Lig durumu istemcide hesaplanır; sunucu bir maçta ancak bir maçlık değişime izin verir ve iki maç arasında 15 saniye ister (`sync_player`). Kaba hileyi önler, tam güvence değildir. Ödül ya da para işin içine girerse maç sonucu sunucuda doğrulanmalıdır.
- Kayıt ekleme dakikada 4, günde 60 ile sınırlıdır.

## Sınama

- `supabase/test/cevrimici.test.ts`: göç dosyası gömülü Postgres'te (PGlite) çalıştırılır; satır güvenliği, eşleşme, düello, sıralama, hız sınırı ve veri silme `npm test` ile denenir.
- `src/online/online.test.ts`: kayıt doğrulama, hamle kaydı ve kayıtlı cevabın tekrarı.
