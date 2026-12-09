import { randomUUID } from "node:crypto";

import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";

export const LARGE_WIDTH = 1600;
export const THUMB_WIDTH = 640;
const WEBP_QUALITY = 86;
const CACHE_ONE_YEAR = "31536000";

export function supabaseFromEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error("Defina NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no ambiente.");
    process.exit(1);
  }
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

/** "Bíblia Sagrada — Ave-Maria" → "biblia sagrada ave maria" */
export function normalize(text) {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function withoutTrailingNumber(normalized) {
  return normalized.replace(/\s+\d+$/, "");
}

/** Semelhança por palavras em comum — só pra sugerir no relatório, nunca pra ligar sozinho. */
export function similarity(a, b) {
  const wa = new Set(a.split(" "));
  const wb = new Set(b.split(" "));
  const common = [...wa].filter((w) => wb.has(w)).length;
  return common / new Set([...wa, ...wb]).size;
}

/** Gira conforme o EXIF (foto de celular deitada), reduz e converte pra WebP. */
export async function toWebp(bytes, width) {
  return sharp(bytes)
    .rotate()
    .resize({ width, height: width, fit: "inside", withoutEnlargement: true })
    .webp({ quality: WEBP_QUALITY })
    .toBuffer();
}

/**
 * Nunca sobrescreve. Com `reuseExisting`, um arquivo que já está lá (de uma
 * execução anterior interrompida) é reaproveitado em vez de virar erro.
 */
export async function uploadWebp(supabase, bucket, path, bytes, { reuseExisting = false } = {}) {
  const { error } = await supabase.storage.from(bucket).upload(path, bytes, {
    contentType: "image/webp",
    cacheControl: CACHE_ONE_YEAR,
    upsert: false,
  });
  const alreadyThere = error && (String(error.statusCode) === "409" || /exists/i.test(error.message));
  if (error && !(reuseExisting && alreadyThere)) throw new Error(`upload ${bucket}/${path}: ${error.message}`);
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

/** Sobe a versão grande e a miniatura de uma foto de produto; devolve os dois links. */
export async function uploadProductPhoto(supabase, bytes, baseName = randomUUID(), options) {
  const [large, thumb] = await Promise.all([toWebp(bytes, LARGE_WIDTH), toWebp(bytes, THUMB_WIDTH)]);
  const url = await uploadWebp(supabase, "products", `${baseName}.webp`, large, options);
  const thumbUrl = await uploadWebp(supabase, "products", `${baseName}-thumb.webp`, thumb, options);
  return { url, thumbUrl };
}
