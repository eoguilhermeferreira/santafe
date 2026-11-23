#!/usr/bin/env node
/**
 * Etapa 1 das fotos: sobe a foto principal de cada produto e os banners a
 * partir de uma pasta com as fotos enviadas pela cliente.
 *
 * Como nomear os arquivos:
 * - Produto: o nome do produto, como está cadastrado (ex.: "Terço de madeira.jpg").
 *   Acento, maiúscula, pontuação e um número no fim ("... 1.jpg") são ignorados.
 * - Banner: "banner" + o título do banner (ex.: "banner Sagrada Família.jpg").
 *
 * Para cada foto gera a versão grande (1200px) e a miniatura (400px) em WebP,
 * sobe no Storage e liga ao produto como foto principal (ou cria o banner com
 * os textos, links e posição originais, do backup). Não apaga nada: produto
 * que já tem foto e banner que já existe são pulados. Arquivo que não casar
 * com nada vai para o relatório, para conferência manual — nunca é "chutado".
 *
 * Uso:
 *   node scripts/upload-fotos-principais.mjs <pasta> --simular   (confere tudo, não sobe nada)
 *   node scripts/upload-fotos-principais.mjs <pasta>
 *
 * Precisa de NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY (chave secreta).
 */
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";

import { parseInsertFile } from "./lib/sql-insert.mjs";
import {
  LARGE_WIDTH,
  normalize,
  similarity,
  supabaseFromEnv,
  toWebp,
  uploadProductPhoto,
  uploadWebp,
  withoutTrailingNumber,
} from "./lib/fotos.mjs";

const BANNERS_BACKUP = new URL("../supabase/backups/links-fotos-projeto-antigo/banners_rows.sql", import.meta.url);
const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif", ".gif", ".avif", ".tif", ".tiff"]);

const args = process.argv.slice(2);
const SIMULAR = args.includes("--simular");
const folder = args.find((a) => !a.startsWith("--"));
if (!folder) {
  console.error("Uso: node scripts/upload-fotos-principais.mjs <pasta> [--simular]");
  process.exit(1);
}

const supabase = supabaseFromEnv();

function listImages(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath ?? entry.path, entry.name))
    .filter((path) => !path.includes("__MACOSX") && !basename(path).startsWith("."))
    .filter((path) => IMAGE_EXTENSIONS.has(extname(path).toLowerCase()))
    .sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
}

async function loadState() {
  const { data: products, error: productsError } = await supabase.from("products").select("id, name, slug");
  if (productsError) throw productsError;
  const { data: images, error: imagesError } = await supabase.from("product_images").select("product_id");
  if (imagesError) throw imagesError;
  const { data: banners, error: bannersError } = await supabase.from("banners").select("id");
  if (bannersError) throw bannersError;
  return {
    products,
    productsWithPhoto: new Set(images.map((i) => i.product_id)),
    existingBanners: new Set(banners.map((b) => b.id)),
  };
}

function buildIndex(items, keysOf) {
  const index = new Map();
  for (const item of items) {
    for (const key of new Set(keysOf(item))) {
      if (!index.has(key)) index.set(key, []);
      index.get(key).push(item);
    }
  }
  return index;
}

function lookup(index, normalized) {
  return index.get(normalized) ?? index.get(withoutTrailingNumber(normalized)) ?? [];
}

function suggestions(normalized, candidates) {
  return candidates
    .map((c) => ({
      name: c.label,
      score: c.key.startsWith(normalized) || normalized.startsWith(c.key) ? 1 : similarity(normalized, c.key),
    }))
    .filter((s) => s.score > 0.2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((s) => s.name);
}

async function main() {
  console.log(SIMULAR ? "=== SIMULAÇÃO — nada será enviado nem gravado ===" : "=== ENVIANDO DE VERDADE ===");

  const files = listImages(folder);
  const { products, productsWithPhoto, existingBanners } = await loadState();
  const bannerBackup = parseInsertFile(BANNERS_BACKUP).rows;

  const productIndex = buildIndex(products, (p) => [normalize(p.name), normalize(p.slug)]);
  const bannerIndex = buildIndex(bannerBackup, (b) => [normalize(b.title ?? "")]);
  const productCandidates = products.map((p) => ({ label: p.name, key: normalize(p.name) }));
  const bannerCandidates = bannerBackup.map((b) => ({ label: `banner ${b.title}`, key: normalize(b.title ?? "") }));

  const report = { enviados: [], jaTinham: [], extras: [], semPar: [], ambiguos: [], ilegiveis: [] };
  const chosenProducts = new Set();
  const chosenBanners = new Set();

  for (const file of files) {
    const name = basename(file, extname(file));
    const normalized = normalize(name);
    const isBanner = normalized.startsWith("banner ");
    const key = isBanner ? normalized.slice("banner ".length) : normalized;
    const matches = lookup(isBanner ? bannerIndex : productIndex, key);

    if (matches.length === 0) {
      const tips = suggestions(key, isBanner ? bannerCandidates : productCandidates);
      report.semPar.push(`${basename(file)}${tips.length ? `  → parecido com: ${tips.join(" | ")}` : ""}`);
      continue;
    }
    if (matches.length > 1) {
      report.ambiguos.push(`${basename(file)}  → casa com: ${matches.map((m) => m.name ?? m.title).join(" | ")}`);
      continue;
    }

    const target = matches[0];
    const chosen = isBanner ? chosenBanners : chosenProducts;
    if (chosen.has(target.id)) {
      report.extras.push(`${basename(file)}  (já usei outra foto como principal de "${target.name ?? target.title}")`);
      continue;
    }
    const alreadyDone = isBanner ? existingBanners.has(target.id) : productsWithPhoto.has(target.id);
    if (alreadyDone) {
      report.jaTinham.push(`${basename(file)}  → "${target.name ?? target.title}" já tem foto, pulei`);
      chosen.add(target.id);
      continue;
    }

    let bytes;
    try {
      bytes = readFileSync(file);
      await toWebp(bytes, 64);
    } catch (error) {
      report.ilegiveis.push(`${basename(file)}  (${error.message}) — peça em JPG ou PNG`);
      continue;
    }
    chosen.add(target.id);

    if (SIMULAR) {
      report.enviados.push(`${basename(file)}  → ${isBanner ? `banner "${target.title}"` : `"${target.name}"`}`);
      continue;
    }

    if (isBanner) {
      const imageUrl = await uploadWebp(supabase, "banners", `${randomUUID()}.webp`, await toWebp(bytes, LARGE_WIDTH));
      const { id, title, description, button_label, button_link, is_active, display_order, slot, eyebrow } = target;
      const { error } = await supabase.from("banners").insert({
        id, title, description, button_label, button_link, is_active, display_order, slot, eyebrow,
        image_url: imageUrl,
      });
      if (error) throw new Error(`banner "${title}": ${error.message}`);
    } else {
      const { url, thumbUrl } = await uploadProductPhoto(supabase, bytes);
      const { error } = await supabase
        .from("product_images")
        .insert({ product_id: target.id, url, thumb_url: thumbUrl, display_order: 0 });
      if (error) throw new Error(`produto "${target.name}": ${error.message}`);
    }
    report.enviados.push(`${basename(file)}  → ${isBanner ? `banner "${target.title}"` : `"${target.name}"`}`);
    console.log(`ok ${report.enviados.length}: ${basename(file)}`);
  }

  const productsMissing = products
    .filter((p) => !productsWithPhoto.has(p.id) && !chosenProducts.has(p.id))
    .map((p) => p.name)
    .sort((a, b) => a.localeCompare(b, "pt-BR"));
  const bannersMissing = bannerBackup
    .filter((b) => !existingBanners.has(b.id) && !chosenBanners.has(b.id))
    .map((b) => `banner ${b.title}  (${b.slot})`);

  const section = (title, lines) => `\n## ${title} (${lines.length})\n${lines.map((l) => `- ${l}`).join("\n")}`;
  const text = [
    `# Upload das fotos principais — ${new Date().toLocaleString("pt-BR")}${SIMULAR ? " — SIMULAÇÃO" : ""}`,
    `Arquivos de imagem na pasta: ${files.length}`,
    section(SIMULAR ? "Seriam enviados" : "Enviados", report.enviados),
    section("Sem par — conferir o nome do arquivo", report.semPar),
    section("Ambíguos — casam com mais de um produto", report.ambiguos),
    section("Não consegui ler", report.ilegiveis),
    section("Fotos extras do mesmo produto (etapa 1 sobe só a principal)", report.extras),
    section("Já tinham foto (pulados)", report.jaTinham),
    section("Produtos que continuam SEM foto", productsMissing),
    section("Banners que continuam faltando", bannersMissing),
  ].join("\n");

  const reportPath = `relatorio-upload-fotos-${Date.now()}.md`;
  writeFileSync(reportPath, text + "\n");
  console.log(text);
  console.log(`\nRelatório salvo em ${reportPath}`);
}

main().catch((error) => {
  console.error("\nPAREI por causa de um erro — o que já foi enviado está listado acima:", error.message);
  process.exit(1);
});
