"use client";

// A miniatura precisa ter pelo menos o dobro da largura que o card mostra no
// celular (tela retina), senão fica macia; a grande cobre a foto original do
// WhatsApp (1200×1600) sem reduzir.
export const THUMB_DIMENSION = 640;
export const LARGE_DIMENSION = 1600;
export const BANNER_DIMENSION = 1920;
const WEBP_QUALITY = 0.86;

/** Abaixo disso a foto fica borrada na loja (o card mostra ~500px no celular). */
export const MIN_SHARP_DIMENSION = 600;

/** Tamanho real da foto escolhida, ou null se o navegador não conseguir ler. */
export async function readImageSize(file: File): Promise<{ width: number; height: number } | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return null;
  }
}

async function resizeToWebp(file: File, maxDimension: number, quality: number): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D indisponível");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/webp", quality)
  );
  if (!blob) throw new Error("Falha ao gerar WebP");

  const newName = file.name.replace(/\.[^.]+$/, "") + ".webp";
  return new File([blob], newName, { type: "image/webp" });
}

/**
 * Redimensiona e recomprime pra WebP antes do upload. Cai pro arquivo
 * original se a compressão falhar ou não ajudar (ex: imagem já pequena) —
 * cada visita a uma página consome essa imagem inteira da cota de egress do
 * Supabase, por isso o tamanho do arquivo enviado importa tanto quanto o
 * tamanho exibido na tela.
 */
export async function compressImage(file: File, maxDimension = LARGE_DIMENSION): Promise<File> {
  if (!file.type.startsWith("image/")) return file;

  try {
    const resized = await resizeToWebp(file, maxDimension, WEBP_QUALITY);
    return resized.size < file.size ? resized : file;
  } catch (error) {
    console.error("Erro ao comprimir imagem, enviando original", error);
    return file;
  }
}

/**
 * Pra fotos de produto: gera as duas versões que a loja precisa (miniatura
 * pra grades/listas, grande pra página do produto) a partir do mesmo
 * arquivo original, uma única vez no upload.
 */
export async function compressProductImage(
  file: File
): Promise<{ large: File; thumb: File }> {
  const [large, thumb] = await Promise.all([
    compressImage(file, LARGE_DIMENSION),
    compressImage(file, THUMB_DIMENSION),
  ]);
  return { large, thumb };
}
