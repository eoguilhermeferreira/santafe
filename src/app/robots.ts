import type { MetadataRoute } from "next";

import { storeConfig } from "@/config/store";

// Bots agressivos de SEO/scraping que não trazem cliente e só geram
// rastreamento pesado (inclusive de imagens embutidas nas páginas) —
// bloqueados por completo, mantendo o Google (regra "*") liberado.
const AGGRESSIVE_CRAWLERS = [
  "AhrefsBot",
  "SemrushBot",
  "MJ12bot",
  "DotBot",
  "PetalBot",
  "BLEXBot",
  "DataForSeoBot",
  "SeznamBot",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/admin", "/checkout", "/api"],
      },
      {
        userAgent: AGGRESSIVE_CRAWLERS,
        disallow: "/",
      },
    ],
    sitemap: `${storeConfig.siteUrl}/sitemap.xml`,
  };
}
