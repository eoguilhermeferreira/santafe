import type { ProductImage } from "@/types/database.types";

/** Fotos antigas, de antes da miniatura existir, caem pro link original. */
export function productThumbUrl(image: Pick<ProductImage, "url" | "thumb_url">): string {
  return image.thumb_url ?? image.url;
}
