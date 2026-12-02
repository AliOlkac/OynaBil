/**
 * Çevrimiçi oyunun ayarı. Supabase proje adresi ve herkese açık (anon) anahtar derleme sırasında ortam
 * değişkenlerinden gelir; ikisi de yoksa uygulama çevrimdışı çalışır ve rakipler bilgisayardır.
 * Anon anahtar gizli değildir: yetkiyi veritabanındaki satır güvenliği belirler (supabase/migrations).
 */
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
export const onlineConfigured = () => SUPABASE_URL !== "" && SUPABASE_ANON_KEY !== "";

/** Kaydın hangi uygulama sürümünden geldiği: soru havuzu değişirse eski kayıtlar ayıklanabilir. */
export const APP_VERSION = "0.10.0";

/** Takma adda izin verilen karakterler; veritabanındaki denetimle aynıdır. */
const NAME_CHARS = /[^0-9A-Za-zÇĞİÖŞÜÂÎÛçğıöşüâîû._ -]/g;
export const NAME_MAX = 14;

/** Yazılan takma addan izin verilmeyen karakterleri ayıklar. */
export const cleanName = (raw: string) => raw.replace(NAME_CHARS, "").slice(0, NAME_MAX);
