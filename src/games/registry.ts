import type { GameDefinition, GameSettings } from "./types";

/**
 * Oyun kaydı. Yeni oyun eklemek için:
 * 1. `src/games/<oyun-id>/` altında mantığı (logic.ts) ve ekranı (Game.tsx) yaz,
 * 2. tanımını buraya ekle,
 * 3. ekranını `src/games/screens.ts` içine ekle.
 * Kurulum ekranı, ayarlar ve soru havuzu bağlantısı kendiliğinden çalışır.
 */

export const bilgiYarismasi: GameDefinition = {
  id: "bilgi-yarismasi",
  name: "Bilgi Yarışması",
  tagline: "Takımlar sırayla soru alır; bilemeyen takımın sorusu çalınabilir.",
  howTo: [
    "Sırası gelen takım cevabı söyler, öğretmen ya da öğrenci tahtada şıkka dokunur.",
    "Yanlış cevapta parmak kaldıran ilk takım soruyu çalabilir.",
    "Her takımın bir kez yarı yarıya, ek süre ve pas hakkı vardır.",
    "Her sorudan sonra açıklama gelir; konuyu orada anlatabilirsiniz.",
  ],
  teamCount: { min: 2, max: 4, default: 2 },
  questionTypes: ["multiple-choice", "true-false", "passage"],
  // lgs: 0 kapalı, 1 karışık, 2 yalnızca LGS tarzı paragraf soruları.
  typesFor: (s) => (s.lgs === 0 ? ["multiple-choice", "true-false"] : s.lgs === 2 ? ["passage"] : ["multiple-choice", "true-false", "passage"]),
  settings: [
    {
      key: "rounds",
      label: "Tur",
      kind: "choice",
      options: [
        { value: 3, label: "3" },
        { value: 5, label: "5" },
        { value: 8, label: "8" },
        { value: 10, label: "10" },
      ],
    },
    {
      key: "seconds",
      label: "Soru süresi",
      kind: "choice",
      options: [
        { value: 20, label: "20 sn" },
        { value: 30, label: "30 sn" },
        { value: 45, label: "45 sn" },
        { value: 0, label: "Süresiz" },
      ],
    },
    {
      key: "lgs",
      label: "LGS tarzı paragraf soruları",
      kind: "choice",
      requiresType: "passage",
      options: [
        { value: 1, label: "Karışık" },
        { value: 2, label: "Yalnızca" },
        { value: 0, label: "Kapalı" },
      ],
    },
    { key: "jokers", label: "Jokerler", kind: "toggle", hint: "Yarı yarıya, ek süre, pas" },
    { key: "steal", label: "Soru çalma", kind: "toggle", hint: "Bilemeyen takımın sorusu çalınır" },
  ],
  defaultSettings: { rounds: 5, seconds: 30, lgs: 1, jokers: true, steal: true },
  // Her takım için tur sayısı kadar soru, pas jokerleri için de takım başına bir yedek.
  questionsNeeded: (s, teams) => Number(s.rounds) * teams + (s.jokers ? teams : 0),
  scene3d: true,
};

export const halatCekme: GameDefinition = {
  id: "halat-cekme",
  name: "Halat Çekme",
  tagline: "Tahta ikiye bölünür; iki öğrenci aynı anda yarışır, her doğru ipi çeker. Kaybeden çamura düşer.",
  howTo: [
    "İki takımdan birer öğrenci tahtanın kendi yarısına geçer.",
    "Doğru cevapta takım ipe asılır, ip bir adım kendi tarafına gelir; yeni soru hemen çıkar.",
    "Yanlış cevapta takım kısa bir süre buz kesilir: o sırada doğru cevap tahtada görünür.",
    "Kurdele kendi bayrağınıza ulaşınca karşı takım çamura düşer. Süre biterse ip kimin tarafındaysa o kazanır.",
  ],
  teamCount: { min: 2, max: 2, default: 2 },
  questionTypes: ["multiple-choice", "true-false"],
  settings: [
    {
      key: "target",
      label: "İp uzunluğu",
      kind: "choice",
      options: [
        { value: 4, label: "Kısa" },
        { value: 6, label: "Orta" },
        { value: 9, label: "Uzun" },
      ],
    },
    {
      key: "seconds",
      label: "Süre",
      kind: "choice",
      options: [
        { value: 90, label: "1,5 dk" },
        { value: 180, label: "3 dk" },
        { value: 300, label: "5 dk" },
      ],
    },
  ],
  defaultSettings: { target: 6, seconds: 180 },
  // Deste bitince baştan döner; tekrarı azaltmak için bir miktar soru yeterli.
  questionsNeeded: () => 8,
  scene3d: true,
};

export const kuleYikmaca: GameDefinition = {
  id: "kule-yikmaca",
  name: "Kule Yıkmaca",
  tagline: "İki takıma aynı soru. İlk bilen dev sapanını geri çeker, nişan alır ve karşı kuleyi yıkar.",
  howTo: [
    "İki takıma aynı soru sorulur; iki öğrenci tahtada kendi yarısındaki şıklara aynı anda dokunabilir.",
    "İlk doğru cevaplayan takım atış hakkı kazanır. Yanlış cevap veren takımın sapanı tutukluk yapar ve takım bekler; iki takım da bilemezse kimse atmaz.",
    "Sahnede parmağınızı geri ve aşağı çekin: çekiş uzadıkça taş hızlanır, yönü açıyı belirler. Noktalar yolun başını gösterir; bırakınca taş uçar. Pencereyi vuran en çok hasarı verir, temel en azını. Zor soruyu bilen ateşli gülle atar.",
    "Rüzgâr her soruda değişir: arkadan eserse taş daha ileri gider, önden eserse geri kalır. Kulesi önce yıkılan kaybeder.",
  ],
  teamCount: { min: 2, max: 2, default: 2 },
  // Doğru/yanlış soruları kullanılmaz: bir takımın yanlış cevabı görülünce doğrusu belli olurdu.
  questionTypes: ["multiple-choice"],
  settings: [
    {
      key: "questions",
      label: "Soru sayısı",
      kind: "choice",
      options: [
        { value: 6, label: "6" },
        { value: 10, label: "10" },
        { value: 16, label: "16" },
      ],
    },
    {
      key: "seconds",
      label: "Soru süresi",
      kind: "choice",
      options: [
        { value: 20, label: "20 sn" },
        { value: 30, label: "30 sn" },
        { value: 45, label: "45 sn" },
        { value: 0, label: "Süresiz" },
      ],
    },
  ],
  defaultSettings: { questions: 10, seconds: 30 },
  questionsNeeded: (s) => Number(s.questions),
  scene3d: true,
};

export const penalti: GameDefinition = {
  id: "penalti",
  name: "Penaltı",
  scene3d: true,
  tagline: "İki takıma aynı soru. İlk bilen penaltıyı çeker, topu parmağıyla kalede istediği yere gönderir.",
  howTo: [
    "İki takıma aynı soru sorulur; iki öğrenci tahtada kendi yarısındaki şıklara aynı anda dokunabilir.",
    "İlk doğru cevaplayan takımın oyuncusu topun başına geçer. Yanlış cevap veren takım bekler; iki takım da bilemezse kimse çekmez.",
    "Şutçu parmağıyla kaleye doğru bir çizgi çizer: çizgi nerede biterse top oraya gider, hızlı çizgi sert, yavaş çizgi yavaş vuruştur, kavisli çizgi topa falso verir. Yavaş vuruşa kaleci yetişir, fazla sert vuruş yükselip direğe ya da dışarı gider. Direğin dibine giden top direkten içeri de girebilir, dönebilir de; doksana isabetli giden topa kaleci yetişemez.",
    "Kaleci sola, ortaya ya da sağa atlar ve yakınına giden topa uzanır. Takımın önceki şutlarını aklında tutar: hep aynı köşeye vuran takımı bekler.",
    "Sorular bitince çok gol atan kazanır. Eşitlikte seri penaltıya geçilir: ilk golü atan kazanır.",
  ],
  teamCount: { min: 2, max: 2, default: 2 },
  // Doğru/yanlış soruları kullanılmaz: bir takımın yanlış cevabı görülünce doğrusu belli olurdu.
  questionTypes: ["multiple-choice"],
  settings: [
    {
      key: "questions",
      label: "Soru sayısı",
      kind: "choice",
      options: [
        { value: 6, label: "6" },
        { value: 10, label: "10" },
        { value: 16, label: "16" },
      ],
    },
    {
      key: "seconds",
      label: "Soru süresi",
      kind: "choice",
      options: [
        { value: 20, label: "20 sn" },
        { value: 30, label: "30 sn" },
        { value: 45, label: "45 sn" },
        { value: 0, label: "Süresiz" },
      ],
    },
  ],
  defaultSettings: { questions: 10, seconds: 30 },
  // Seri penaltı için yedek sorular da gerekir.
  questionsNeeded: (s) => Number(s.questions) + 6,
};

export const basketbol: GameDefinition = {
  id: "basketbol",
  name: "Basketbol",
  scene3d: true,
  tagline: "İki takıma aynı soru. İlk bilen potaya atar: yakından 2 sayı mı, üçlük çizgisinden 3 sayı mı?",
  howTo: [
    "İki takıma aynı soru sorulur; iki öğrenci tahtada kendi yarısındaki şıklara aynı anda dokunabilir.",
    "İlk doğru cevaplayan takım atış hakkı kazanır ve mesafeyi seçer: yakından 2 sayı ya da üçlük çizgisinden 3 sayı. Yanlış cevap veren takım bekler.",
    "Topa basılı tutun: oyuncu çömelip güç toplar, güç çubuğu dolar. İğne yeşil bölgedeyken bırakın: ortası tertemiz basket, kenarı çemberden içeri. Erken bırakılan top kısa kalır, geç bırakılan panyaya gider. Üçlükte yeşil bölge daha dardır.",
    "Üst üste iki basket atan takımın eli ateş alır, yeşil bölgesi genişler. Sorular bitince çok sayı atan kazanır; eşitlikte uzatmada ilk basketi atan kazanır.",
  ],
  teamCount: { min: 2, max: 2, default: 2 },
  // Doğru/yanlış soruları kullanılmaz: bir takımın yanlış cevabı görülünce doğrusu belli olurdu.
  questionTypes: ["multiple-choice"],
  settings: [
    {
      key: "questions",
      label: "Soru sayısı",
      kind: "choice",
      options: [
        { value: 6, label: "6" },
        { value: 10, label: "10" },
        { value: 16, label: "16" },
      ],
    },
    {
      key: "seconds",
      label: "Soru süresi",
      kind: "choice",
      options: [
        { value: 20, label: "20 sn" },
        { value: 30, label: "30 sn" },
        { value: 45, label: "45 sn" },
        { value: 0, label: "Süresiz" },
      ],
    },
  ],
  defaultSettings: { questions: 10, seconds: 30 },
  // Uzatma için yedek sorular da gerekir.
  questionsNeeded: (s) => Number(s.questions) + 6,
};

export const okculuk: GameDefinition = {
  id: "okculuk",
  name: "Okçuluk",
  scene3d: true,
  tagline: "İki takıma aynı soru. İlk bilen yayını gerer: rüzgârı hesaba katıp hedefin tam ortasını vurabilecek mi?",
  howTo: [
    "İki takıma aynı soru sorulur; iki öğrenci tahtada kendi yarısındaki şıklara aynı anda dokunabilir.",
    "İlk doğru cevaplayan takım ok atma hakkı kazanır. Yanlış cevap veren takım bekler.",
    "Sahneye ya da BASILI TUT düğmesine basılı tutun: yay gerilir, nişangâh hedefin üstünde sağa sola salınır. Ortaya gelince bırakın. Yay tam gerilmeden bırakılan ok düşer; uzun tutulan yayda kol yorulur, nişangâh daha geniş savrulur. Rüzgâr oku estiği yana iter: rüzgâr sağa esiyorsa nişanı biraz sola alın.",
    "Halkalar ortadan dışa 10'dan 1'e puan verir. Sorular bitince çok puan toplayan kazanır; eşitlikte uzatmada 7 ve üstünü vuran kazanır.",
  ],
  teamCount: { min: 2, max: 2, default: 2 },
  // Doğru/yanlış soruları kullanılmaz: bir takımın yanlış cevabı görülünce doğrusu belli olurdu.
  questionTypes: ["multiple-choice"],
  settings: basketbol.settings,
  defaultSettings: { questions: 10, seconds: 30 },
  // Uzatma için yedek sorular da gerekir.
  questionsNeeded: (s) => Number(s.questions) + 6,
};

export const yediBolge: GameDefinition = {
  id: "yedi-bolge",
  name: "Yedi Bölge",
  tagline: "Türkiye haritasında bölge bölge ilerle: soruyu ilk bilen hamle yapar, bölge alır, rakip kaleyi kuşatır.",
  howTo: [
    "Harita yedi coğrafi bölgeye ayrılır. Soldaki takımın kalesi Ege'de, sağdakinin Doğu Anadolu'dadır; öteki bölgeler başta sahipsizdir.",
    "İki takıma aynı soru sorulur. İlk doğru cevaplayan takım hamle yapar ve haritada parlayan bölgelerden birine dokunur.",
    "Kendi topraklarına komşu sahipsiz bölgeyi alır, rakip bölgeyi fetheder ya da kendi bölgesine burç diker. Burç bir saldırıyı karşılar.",
    "Rakip kaleye komşu olan takım kaleyi kuşatır: her hamle bir sur yıkar, üç suru yıkılan kale düşer. Sorular bitince çok bölgesi olan kazanır.",
  ],
  teamCount: { min: 2, max: 2, default: 2 },
  questionTypes: ["multiple-choice"],
  settings: [
    {
      key: "questions",
      label: "Soru sayısı",
      kind: "choice",
      options: [
        { value: 8, label: "8" },
        { value: 12, label: "12" },
        { value: 16, label: "16" },
      ],
    },
    {
      key: "seconds",
      label: "Soru süresi",
      kind: "choice",
      options: [
        { value: 20, label: "20 sn" },
        { value: 30, label: "30 sn" },
        { value: 45, label: "45 sn" },
        { value: 0, label: "Süresiz" },
      ],
    },
  ],
  defaultSettings: { questions: 12, seconds: 30 },
  questionsNeeded: (s) => Number(s.questions),
};

export const GAMES: GameDefinition[] = [bilgiYarismasi, halatCekme, kuleYikmaca, penalti, basketbol, okculuk, yediBolge];

export function getGame(id: string): GameDefinition | undefined {
  return GAMES.find((g) => g.id === id);
}

export function gameTypes(game: GameDefinition, settings: GameSettings) {
  return game.typesFor ? game.typesFor({ ...game.defaultSettings, ...settings }) : game.questionTypes;
}
