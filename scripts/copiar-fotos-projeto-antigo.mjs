#!/usr/bin/env node
/**
 * Etapa 2 das fotos (a partir de 1º/12, quando a cota do projeto antigo
 * resetar): copia as fotos originais do Storage do projeto antigo para o
 * projeto novo, já comprimidas (WebP 1200px + miniatura 400px), usando o
 * backup dos links em supabase/backups/links-fotos-projeto-antigo/ para saber
 * qual foto vai em qual produto, banner e categoria.
 *
 * Regras (não apaga nada, em nenhum dos dois projetos):
 * - Produto sem foto no projeto novo: recebe todas as fotos antigas, na ordem original.
 * - Produto que já tem a foto principal nova (etapa 1): as fotos antigas entram
 *   depois dela, SEM a capa antiga (provavelmente a mesma foto). Use
 *   --incluir-capa-antiga para trazer a capa antiga também.
 * - Banner que já existe no projeto novo: fica como está. Banner que falta é
 *   criado com a imagem antiga e os textos/links/posição originais.
 * - Categoria: só recebe a imagem antiga se estiver sem imagem no projeto novo.
 * - Pode rodar de novo sem duplicar: cada foto copiada leva o id antigo no
 *   nome do arquivo ("antigo-<id>") e é pulada se já estiver lá.
 * - Erro ao baixar uma foto antiga entra no relatório e o script segue; erro
 *   ao gravar no projeto novo faz o script parar.
 *
 * Uso:
 *   node scripts/copiar-fotos-projeto-antigo.mjs --simular   (mostra o plano + testa 1 download)
 *   node scripts/copiar-fotos-projeto-antigo.mjs [--incluir-capa-antiga]
 *
 * NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY = projeto NOVO.
 * O projeto antigo é lido pelos links públicos do backup (sem chave).
 */
import { writeFileSync } from "node:fs";

import { parseInsertFile } from "./lib/sql-insert.mjs";
import { LARGE_WIDTH, supabaseFromEnv, THUMB_WIDTH, toWebp, uploadProductPhoto, uploadWebp } from "./lib/fotos.mjs";

const BACKUP_DIR = new URL("../supabase/backups/links-fotos-projeto-antigo/", import.meta.url);
const SIMULAR = process.argv.includes("--simular");
const INCLUIR_CAPA = process.argv.includes("--incluir-capa-antiga");

const supabase = supabaseFromEnv();

async function download(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function selectAll(table, columns) {
  const { data, error } = await supabase.from(table).select(columns);
  if (error) throw new Error(`lendo ${table}: ${error.message}`);
  return data;
}

async function main() {
  console.log(SIMULAR ? "=== SIMULAÇÃO — nada será baixado em lote nem gravado ===" : "=== COPIANDO DE VERDADE ===");

  const oldImages = parseInsertFile(new URL("product_images_rows.sql", BACKUP_DIR)).rows;
  const oldBanners = parseInsertFile(new URL("banners_rows.sql", BACKUP_DIR)).rows;
  const oldCategories = parseInsertFile(new URL("categories_rows.sql", BACKUP_DIR)).rows;

  const products = new Set((await selectAll("products", "id")).map((p) => p.id));
  const currentImages = await selectAll("product_images", "product_id, url, display_order");
  const currentBanners = new Set((await selectAll("banners", "id")).map((b) => b.id));
  const currentCategories = new Map((await selectAll("categories", "id, image_url")).map((c) => [c.id, c]));

  const report = { copiadas: [], puladas: [], falhasDownload: [], produtoSumiu: [], banners: [], categorias: [] };

  const byProduct = new Map();
  for (const image of oldImages) {
    if (!byProduct.has(image.product_id)) byProduct.set(image.product_id, []);
    byProduct.get(image.product_id).push(image);
  }

  const plan = [];
  for (const [productId, images] of byProduct) {
    if (!products.has(productId)) {
      report.produtoSumiu.push(`${productId} (${images.length} fotos)`);
      continue;
    }
    images.sort((a, b) => a.display_order - b.display_order);
    const existing = currentImages.filter((i) => i.product_id === productId);
    const toCopy = existing.length > 0 && !INCLUIR_CAPA ? images.slice(1) : images;
    let nextOrder = existing.length ? Math.max(...existing.map((i) => i.display_order)) + 1 : 0;
    for (const image of toCopy) {
      const baseName = `antigo-${image.id}`;
      if (existing.some((i) => i.url.includes(`/${baseName}.webp`))) {
        report.puladas.push(`${baseName} (já copiada)`);
        continue;
      }
      plan.push({ productId, image, baseName, order: nextOrder++ });
    }
  }

  const bannersToCreate = oldBanners.filter((b) => !currentBanners.has(b.id));
  const categoriesToFill = oldCategories.filter(
    (c) => c.image_url && currentCategories.has(c.id) && !currentCategories.get(c.id).image_url
  );

  console.log(
    `Plano: ${plan.length} fotos de ${new Set(plan.map((p) => p.productId)).size} produtos, ` +
      `${bannersToCreate.length} banners a criar, ${categoriesToFill.length} categorias a preencher.`
  );

  if (SIMULAR) {
    const sample = plan[0]?.image.url ?? bannersToCreate[0]?.image_url;
    if (sample) {
      try {
        const bytes = await download(sample);
        console.log(`Teste de download do projeto antigo: OK (${bytes.length} bytes) — o Storage antigo está liberado.`);
      } catch (error) {
        console.log(`Teste de download do projeto antigo: FALHOU (${error.message}) — o Storage antigo ainda não está acessível.`);
      }
    }
  } else {
    for (const item of plan) {
      let bytes;
      try {
        bytes = await download(item.image.url);
      } catch (error) {
        report.falhasDownload.push(`${item.image.url} (${error.message})`);
        continue;
      }
      const { url, thumbUrl } = await uploadProductPhoto(supabase, bytes, item.baseName, { reuseExisting: true });
      const { error } = await supabase
        .from("product_images")
        .insert({ product_id: item.productId, url, thumb_url: thumbUrl, display_order: item.order });
      if (error) throw new Error(`gravando foto ${item.baseName}: ${error.message}`);
      report.copiadas.push(item.baseName);
      console.log(`foto ${report.copiadas.length}/${plan.length}`);
    }

    for (const banner of bannersToCreate) {
      let bytes;
      try {
        bytes = await download(banner.image_url);
      } catch (error) {
        report.falhasDownload.push(`${banner.image_url} (${error.message})`);
        continue;
      }
      const imageUrl = await uploadWebp(supabase, "banners", `antigo-${banner.id}.webp`, await toWebp(bytes, LARGE_WIDTH), {
        reuseExisting: true,
      });
      const { id, title, description, button_label, button_link, is_active, display_order, slot, eyebrow } = banner;
      const { error } = await supabase.from("banners").insert({
        id, title, description, button_label, button_link, is_active, display_order, slot, eyebrow,
        image_url: imageUrl,
      });
      if (error) throw new Error(`criando banner "${title}": ${error.message}`);
      report.banners.push(`${title} (${slot})`);
    }

    for (const category of categoriesToFill) {
      let bytes;
      try {
        bytes = await download(category.image_url);
      } catch (error) {
        report.falhasDownload.push(`${category.image_url} (${error.message})`);
        continue;
      }
      const imageUrl = await uploadWebp(
        supabase, "categories", `antigo-${category.id}.webp`, await toWebp(bytes, THUMB_WIDTH), { reuseExisting: true }
      );
      const { error } = await supabase.from("categories").update({ image_url: imageUrl }).eq("id", category.id);
      if (error) throw new Error(`categoria "${category.name}": ${error.message}`);
      report.categorias.push(category.name);
    }
  }

  const section = (title, lines) => `\n## ${title} (${lines.length})\n${lines.map((l) => `- ${l}`).join("\n")}`;
  const text = [
    `# Cópia das fotos do projeto antigo — ${new Date().toLocaleString("pt-BR")}${SIMULAR ? " — SIMULAÇÃO" : ""}`,
    `Capa antiga ${INCLUIR_CAPA ? "INCLUÍDA" : "pulada"} nos produtos que já têm foto principal nova.`,
    SIMULAR ? `\nFotos que seriam copiadas: ${plan.length}` : section("Fotos copiadas", report.copiadas),
    SIMULAR ? `Banners que seriam criados: ${bannersToCreate.map((b) => b.title).join(" | ") || "nenhum"}` : section("Banners criados", report.banners),
    SIMULAR ? "" : section("Categorias que receberam imagem", report.categorias),
    section("Já copiadas antes (puladas)", report.puladas),
    section("Falha ao baixar do projeto antigo", report.falhasDownload),
    section("Produto não existe mais no projeto novo", report.produtoSumiu),
  ].join("\n");

  const reportPath = `relatorio-copia-fotos-${Date.now()}.md`;
  writeFileSync(reportPath, text + "\n");
  console.log(text);
  console.log(`\nRelatório salvo em ${reportPath}`);
}

main().catch((error) => {
  console.error("\nPAREI por causa de um erro ao gravar no projeto novo:", error.message);
  process.exit(1);
});
