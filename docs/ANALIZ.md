# OynaBil Mobil: inceleme raporu (sürüm 0.8.0)

Bu rapor, uygulamanın yataya çevrilmesi sırasında yapılan incelemeyi özetler: ne değişti, hangi hatalar bulunup düzeltildi, neler hâlâ açık ve "premium" bir oyun için sıradaki adımlar.

## 1. Yapılanlar

| Alan | Değişiklik |
|---|---|
| Yön | Uygulama Android ve iOS'ta yataya kilitli, sistem çubukları gizli (tam ekran). |
| Oyun ekranı | Sahne bütün ekranı kaplar ve arkada durur; soru öne gelir, cevaplanınca kaybolur. Atış ve sonuç bilgisi alttaki ince şeritte. Üst çubuk yerine köşelerde yüzen düğmeler. |
| Uygulama ekranları | Solda dikey sekme çubuğu; iki sütunlu ana ekran; iki sütuna akan Lig, Çalış, Profil ve Arkadaş ekranları; yatay hoş geldin ve eşleşme ekranları. |
| Yeni oyun | **Yedi Bölge**: Türkiye haritasında bölge alma ve kale kuşatma (özgün kurallar; aşağıda). |
| Ayrıntı | docs/TASARIM.md "Yatay telefon", docs/CEVRIMICI.md. |

## 2. Bulunan ve düzeltilen hatalar

| # | Hata | Etki | Çözüm |
|---|---|---|---|
| 1 | Yatayda oyun düzeni dik ekrana göreydi | Sahne küçücük, soru ekrana sığmıyordu | Yatay düzen (yukarıda) |
| 2 | Bilgi Yarışması'nda şıklar üst üste biniyordu (yatay) | Oynanamıyordu | Soru, şık ve alt çubuk boyutları yataya göre ayarlandı |
| 3 | Tek kişilik maçta süre duraklatılabiliyordu ("Duraklat") | Rakip beklerken düşünme süresi sınırsız oluyordu; dereceli maçta haksız avantaj | Telefonda duraklatma kaldırıldı; yeniden açılan maçta süre kendiliğinden sürer |
| 4 | Canlı harita maçında iki telefon haritayı ters görüyordu | Rakibin hamlesi öbür telefonda geçersiz kalıyor, maç takılıyordu | Kalelerin yeri maçın ortak bilgisi oldu: kuran batıda, katılan doğuda başlar |
| 5 | Cevaplanmayan canlı maç daveti ekranda kalıyordu | Süresi dolmuş davete katılmaya çalışılıyordu | Davet 90 saniyede kendiliğinden kapanır |
| 6 | 3D düğmesi üç boyutlu sahnesi olmayan oyunda da görünüyordu | Kafa karıştırıcı, işlevsiz düğme | Yalnızca 3D sahnesi olan oyunlarda görünür |
| 7 | (0.7.0) Kule Yıkmaca'da sapan gerilemiyordu, kaydırırken şık seçiliyordu, geri tuşu uygulamadan çıkıyordu | — | 0.7.0'da düzeltildi; yatayda yeniden denendi |

## 3. Yedi Bölge: neden özgün

Bölge fethetmeli bilgi yarışması bir türdür; kural ve görünüm bize aittir:

- İki oyuncu, yedi coğrafi bölge (iller değil), kaleler sabit: batıda Ege, doğuda Doğu Anadolu.
- Ayrı "yayılma" ve "savaş" aşamaları, sırayla saldırı ve sayı tahmini soruları **yoktur**. Her tur tek bir ortak soru sorulur; ilk bilen bir hamle yapar.
- Hamle dört türdür: sahipsiz bölgeyi al, rakip bölgeyi fethet, kendi bölgene burç dik (bir saldırıyı karşılar), rakip kaleyi kuşat (üç sur).
- Puan yoktur; kazanan kaleyi düşüren ya da sorular bitince çok bölgesi olandır.
- Harita çizimi açık lisanslı il sınırlarından üretilmiştir (turkey-map-react, MIT); renkler, kale ve burç çizimleri OynaBil'in tasarım sistemindendir.
- Ad, logo, arayüz ve ses başka hiçbir oyundan alınmamıştır.

## 4. Sınananlar

- `npm test` (3 438 sınama), eslint, tip denetimi ve derleme temiz.
- Yatay telefon boyutunda (844×390) tarayıcıda: yedi oyunun soru ve atış anı, ana ekran, sekmeler, eşleşme ve maç sonu.
- Yedi Bölge: bilgisayara karşı baştan sona maç (kale düşüşü), tahta boyutu (1920×1080), gerçek sunucuda iki oyunculu canlı maç (iki telefonda aynı skor).
- Gerçek telefonda denenemeyenler: yön kilidi, sistem çubuklarının gizlenmesi, çentikli ekranlarda kenar boşlukları. İlk kurulumda bunlara bakılmalı.

## 5. Açık konular (öncelik sırasıyla)

1. **Bildirim yok.** Canlı davet yalnızca uygulama açıkken ulaşır. Uygulama kapalıyken haber vermek için anlık bildirim (Firebase Cloud Messaging) gerekir.
2. **Hile koruması zayıf.** Lig puanı telefonda hesaplanır; sunucu yalnızca kaba sınır koyar. Ödül ya da satın alma gelmeden önce maç sonucu sunucuda doğrulanmalıdır.
3. **İlk açılışta öğretici yok.** Oyunlar bir satırlık ipucuyla açılır; her oyunun ilk maçında elle gösterilen kısa bir alıştırma kalıcılığı artırır.
4. **Yatayda Halat Çekme ve Bilgi Yarışması** tahta düzenine yakındır (sahne üstte, soru altta); canlı oynanamazlar.
5. **Hesap kalıcı değil.** Anonim hesap uygulama silinince kaybolur; veli e-postasıyla hesap bağlama mağaza öncesi eklenmelidir.
6. **Uygulama boyutu ve açılış:** 14 MB; üç boyutlu sahneler ilk açılışta indirilmeden gelir, eski telefonlarda çizim sahnesine düşer. Düşük donanımda kare hızı ölçülmedi.
7. **Mağaza hazırlığı:** gizlilik politikası sayfası, KVKK metni, mağaza görselleri (docs/MOBIL-UYGULAMA.md).

## 6. "Premium" için öneriler

- **İlk 60 saniye:** hoş geldin → tek dokunuşla ilk maç (şimdiki gibi) → maç içinde elle gösterilen öğretici → ilk galibiyette lig töreni.
- **Günlük dönüş nedeni:** günlük görev var; haftalık sınıf sıralaması ve sezon ödülü eklenmeli.
- **Sosyal:** arkadaşla canlı maç var; maç sonu "rövanş" düğmesi ve arkadaşın çevrimiçi olduğunu gösteren işaret eklenmeli.
- **Görünüş eşyaları:** forma, top, kale ve harita temaları; oynayarak kazanılır, ileride satılabilir tek şey bunlardır.
- **Gelir (sonra):** OynaBil Artı aboneliği (sınırsız dereceli maç, ders videoları, veli raporu) ve okul lisansı. Çocuk uygulamasında reklam önerilmez.
