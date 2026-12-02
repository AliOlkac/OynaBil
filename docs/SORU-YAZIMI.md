# Ek soru yazımı

Soru havuzu dar kalınca aynı sorular birkaç oyunda bir tekrar eder. Her ünitede en az **40 ayrı bilgiyi
soran çoktan seçmeli soru** olması hedeflenir. Eksikler `docs/soru-ihtiyaci.tsv` dosyasındadır
(`yazilacak` sütunu, o ünite için yazılacak en az soru sayısı).

Ek sorular `src/content/<ders>/sorular/<sınıf>-ek.json` dosyasına yazılır. Bu dosya oyunlara
otomatik yüklenir (bkz. `src/content/index.ts`).

## Biçim

```json
{
  "id": "fen-6-1-e01",
  "unit": "fen-6-1",
  "type": "multiple-choice",
  "difficulty": 2,
  "prompt": "Ay'ın evreleri oluşurken aşağıdakilerden hangisi değişir?",
  "choices": ["Ay'ın Dünya'dan görünen aydınlık kısmı", "Ay'ın büyüklüğü", "Ay'ın kütlesi", "Ay'ın Güneş'e uzaklığı"],
  "answer": 0,
  "explanation": "Ay, Dünya etrafında dolanırken Güneş'ten aldığı ışıkla aydınlanan yüzünün Dünya'dan görünen kısmı değişir; bu görünümlere evre denir."
}
```

- `id`: ünite kimliği + `-e` + iki ya da üç haneli sıra (`fen-6-1-e01`, `fen-6-1-e02`…). Bir dosyada benzersizdir.
- `type`: yalnızca `multiple-choice`.
- `difficulty`: 1 kolay, 2 orta, 3 zor. Ünite içinde aşağı yukarı üçte bir dağıtın.
- `prompt` en çok 220, her şık en çok 80, `explanation` en çok 320 karakter.
- 4 şık. `answer` doğru şıkkın sırasıdır (0-3); oyunlar şıkları karıştırır, yine de hep 0 yazmayın.
- "Hepsi", "Hiçbiri", "A ve B" gibi sıraya bağlı şık kullanmayın.

## İçerik kuralları

- MEB öğretim programına ve sınıf düzeyine uygun; ünite başlığının kapsadığı kazanımlar.
- **Tek ve kesin doğru cevap.** Tartışmalı, yoruma açık ya da kaynağa göre değişen bilgi sorulmaz.
- Çeldiriciler aynı türden ve inandırıcı olsun (hepsi şehir, hepsi sayı, hepsi organ…); açıkça saçma şık olmasın.
- Doğru şık ötekilerden belirgin uzun ya da ayrıntılı olmasın.
- Kısa, açık Türkçe; telefonda tek bakışta okunur. "Aşağıdakilerden hangisi…" kalıbını sık kullanmayın, kökü çeşitlendirin.
- Açıklama öğretir: neden doğru olduğunu bir iki cümleyle söyler.
- Aynı bilgiyi iki kez sormayın; mevcut `sorular/<sınıf>.json` ve `kartlar/<sınıf>.json` dosyalarındaki soruları tekrar etmeyin.
- Matematikte işlem sonuçlarını iki kez kontrol edin; çeldiriciler tipik hatalardan gelsin.
- İngilizce derslerinde soru kökü İngilizce ya da Türkçe olabilir; düzey A1-A2.
- Din Kültürü: mezhepler üstü, mezhebe göre değişen hüküm sorulmaz.

## Kontrol

```bash
npx vitest run src/content -t "Fen Bilimleri"
```

Test, şemayı, kimlikleri, aynı soru kökünün iki kez yazılmadığını ve aynı şıkkın tekrar etmediğini denetler.
