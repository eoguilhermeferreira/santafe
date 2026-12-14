"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import * as React from "react";
import { Barcode, Loader2, Plus, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";

import {
  getProductByBarcode,
  type ProductActionResult,
  type ProductFormInput,
} from "@/app/admin/(protected)/produtos/actions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { compressProductImage, MIN_SHARP_DIMENSION, readImageSize } from "@/lib/compress-image";
import { HOME_SECTION_LABELS } from "@/lib/product-constants";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import type { Category, HomeSection, ProductWithRelations } from "@/types/database.types";

type ProductImageDraft = { url: string; thumbUrl: string };

type Variation = { value: string; price: string; stock: number };
type HomeSectionOption = HomeSection | "__none__";

/** Converte um timestamp ISO (UTC, vindo do banco) pro formato que o input
 * datetime-local espera, já no horário local de quem está vendo a tela. */
function toDatetimeLocalValue(iso: string): string {
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function ProductForm({
  categories,
  product,
  onSave,
}: {
  categories: Category[];
  product?: ProductWithRelations;
  onSave: (input: ProductFormInput) => Promise<ProductActionResult>;
}) {
  const router = useRouter();
  const [barcode, setBarcode] = React.useState(product?.barcode ?? "");
  const [isLookingUpBarcode, setIsLookingUpBarcode] = React.useState(false);
  const [name, setName] = React.useState(product?.name ?? "");
  const [description, setDescription] = React.useState(product?.description ?? "");
  const [categoryId, setCategoryId] = React.useState(product?.category_id ?? "__none__");
  const [price, setPrice] = React.useState(product?.price?.toString() ?? "");
  const [promoPrice, setPromoPrice] = React.useState(product?.promo_price?.toString() ?? "");
  const [hasPromoDeadline, setHasPromoDeadline] = React.useState(Boolean(product?.promo_price_until));
  const [promoUntil, setPromoUntil] = React.useState(
    product?.promo_price_until ? toDatetimeLocalValue(product.promo_price_until) : ""
  );
  const [stock, setStock] = React.useState(product?.stock?.toString() ?? "0");
  const [weight, setWeight] = React.useState(product?.weight_grams?.toString() ?? "200");
  const [isActive, setIsActive] = React.useState(product?.is_active ?? true);
  const [homeSection, setHomeSection] = React.useState<HomeSectionOption>(
    product?.home_section ?? "__none__"
  );
  const [images, setImages] = React.useState<ProductImageDraft[]>(
    product?.product_images.map((i) => ({ url: i.url, thumbUrl: i.thumb_url ?? i.url })) ?? []
  );
  const [variationLabel, setVariationLabel] = React.useState(
    product?.product_variations[0]?.label ?? "Tamanho"
  );
  const [variations, setVariations] = React.useState<Variation[]>(
    product?.product_variations.map((v) => ({
      value: v.value,
      price: v.price?.toString() ?? "",
      stock: v.stock,
    })) ?? []
  );
  const [isUploading, setIsUploading] = React.useState(false);
  const [isSaving, setIsSaving] = React.useState(false);
  const [isDraggingOver, setIsDraggingOver] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  async function handleAddImages(files: FileList) {
    const imageFiles = Array.from(files).filter((file) => file.type.startsWith("image/"));
    if (imageFiles.length === 0) {
      toast.error("Envie arquivos de imagem");
      return;
    }

    setIsUploading(true);
    try {
      const supabase = createClient();
      const uploaded: ProductImageDraft[] = [];
      const small: string[] = [];
      for (const file of imageFiles) {
        const size = await readImageSize(file);
        if (size && Math.max(size.width, size.height) < MIN_SHARP_DIMENSION) {
          small.push(`${file.name} (${size.width}×${size.height})`);
        }
        const { large, thumb } = await compressProductImage(file);
        const id = crypto.randomUUID();

        const { error: largeError } = await supabase.storage
          .from("products")
          .upload(`${id}.webp`, large, { cacheControl: "31536000" });
        if (largeError) throw largeError;

        const { error: thumbError } = await supabase.storage
          .from("products")
          .upload(`${id}-thumb.webp`, thumb, { cacheControl: "31536000" });
        if (thumbError) throw thumbError;

        const url = supabase.storage.from("products").getPublicUrl(`${id}.webp`).data.publicUrl;
        const thumbUrl = supabase.storage
          .from("products")
          .getPublicUrl(`${id}-thumb.webp`).data.publicUrl;
        uploaded.push({ url, thumbUrl });
      }
      setImages((current) => [...current, ...uploaded]);
      if (small.length > 0) {
        toast.warning(
          `${small.length === 1 ? "Essa foto é pequena" : `${small.length} fotos são pequenas`} e vai aparecer borrada na loja: ${small.slice(0, 3).join(", ")}${small.length > 3 ? "…" : ""}. Use uma foto maior — de preferência a original do celular.`,
          { duration: 15000 }
        );
      }
    } catch (error) {
      console.error(error);
      toast.error("Falha ao enviar imagem");
    } finally {
      setIsUploading(false);
    }
  }

  function handleImageDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDraggingOver(false);
    if (event.dataTransfer.files.length) handleAddImages(event.dataTransfer.files);
  }

  /**
   * Disparado ao ler o código de barras (a leitora funciona como um teclado:
   * digita o código e manda Enter) ou ao apertar "Buscar". Se o código já
   * pertence a um produto cadastrado, reconhece na hora: em "Novo produto"
   * abre esse produto pra editar/repor estoque em vez de deixar duplicar; em
   * edição, só avisa se o código já for de OUTRO produto.
   */
  async function handleBarcodeLookup() {
    const trimmed = barcode.trim();
    if (!trimmed) return;

    setIsLookingUpBarcode(true);
    let found: Awaited<ReturnType<typeof getProductByBarcode>>;
    try {
      found = await getProductByBarcode(trimmed);
    } catch (error) {
      console.error(error);
      setIsLookingUpBarcode(false);
      toast.error("Não foi possível verificar o código agora. Tente de novo.");
      return;
    }
    setIsLookingUpBarcode(false);

    if (!found) {
      toast.success("Código novo — preenche o resto e salva pra cadastrar.");
      return;
    }

    if (found.id === product?.id) return;

    if (!product) {
      toast.info(`Esse código já é do produto "${found.name}" — abrindo pra editar.`);
      router.push(`/admin/produtos/${found.id}`);
      return;
    }

    toast.error(`Esse código de barras já está cadastrado em "${found.name}".`);
  }

  function addVariationRow() {
    setVariations((current) => [...current, { value: "", price: "", stock: 0 }]);
  }

  function updateVariation(index: number, patch: Partial<Variation>) {
    setVariations((current) =>
      current.map((v, i) => (i === index ? { ...v, ...patch } : v))
    );
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();

    if (!name.trim() || !price) {
      toast.error("Preencha nome e preço");
      return;
    }

    setIsSaving(true);
    const result = await onSave({
      name: name.trim(),
      barcode: barcode.trim() || null,
      description: description.trim() || null,
      category_id: categoryId === "__none__" ? null : categoryId,
      price: Number(price),
      promo_price: promoPrice ? Number(promoPrice) : null,
      promo_price_until:
        promoPrice && hasPromoDeadline && promoUntil ? new Date(promoUntil).toISOString() : null,
      stock: Number(stock),
      weight_grams: Number(weight),
      is_active: isActive,
      home_section: homeSection === "__none__" ? null : homeSection,
      images: images.map((image) => ({ url: image.url, thumb_url: image.thumbUrl })),
      variations: variations
        .filter((v) => v.value.trim())
        .map((v) => ({
          label: variationLabel.trim() || "Opção",
          value: v.value.trim(),
          price: v.price.trim() ? Number(v.price) : null,
          stock: v.stock,
        })),
    });
    setIsSaving(false);

    if (result.error) {
      toast.error(result.error);
      return;
    }

    toast.success("Produto salvo");
    router.push("/admin/produtos");
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <Card className="space-y-4 p-6">
        <h2 className="font-display text-lg font-semibold">Informações do produto</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label className="mb-1.5 block">Código de barras (opcional)</Label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Barcode className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    handleBarcodeLookup();
                  }}
                  placeholder="Escaneie com o leitor ou digite o código"
                  className="pl-9"
                />
              </div>
              <Button type="button" variant="outline" onClick={handleBarcodeLookup} disabled={isLookingUpBarcode}>
                {isLookingUpBarcode && <Loader2 className="size-4 animate-spin" />}
                Buscar
              </Button>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Lendo com o leitor de código de barras, ele já reconhece se o produto já estiver
              cadastrado (abre pra editar) ou avisa que é um código novo.
            </p>
          </div>
          <div className="sm:col-span-2">
            <Label className="mb-1.5 block">Nome</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div>
            <Label className="mb-1.5 block">Categoria</Label>
            <Select value={categoryId ?? "__none__"} onValueChange={setCategoryId}>
              <SelectTrigger>
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Sem categoria</SelectItem>
                {categories.map((category) => (
                  <SelectItem key={category.id} value={category.id}>
                    {category.parent_id ? `— ${category.name}` : category.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="sm:col-span-2">
            <Label className="mb-1.5 block">Descrição</Label>
            <Textarea rows={4} value={description ?? ""} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </div>
      </Card>

      <Card className="space-y-4 p-6">
        <h2 className="font-display text-lg font-semibold">Preço e estoque</h2>
        <div className="grid gap-4 sm:grid-cols-4">
          <div>
            <Label className="mb-1.5 block">Preço (R$)</Label>
            <Input type="number" min="0" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} required />
          </div>
          <div>
            <Label className="mb-1.5 block">Preço promocional</Label>
            <Input type="number" min="0" step="0.01" value={promoPrice} onChange={(e) => setPromoPrice(e.target.value)} />
          </div>
          <div>
            <Label className="mb-1.5 block">Estoque (sem variação)</Label>
            <Input type="number" min="0" value={stock} onChange={(e) => setStock(e.target.value)} />
          </div>
          <div>
            <Label className="mb-1.5 block">Peso (gramas)</Label>
            <Input type="number" min="1" value={weight} onChange={(e) => setWeight(e.target.value)} />
          </div>
        </div>

        {promoPrice && (
          <div className="rounded-md border border-border p-3">
            <div className="flex items-center gap-2">
              <Switch checked={hasPromoDeadline} onCheckedChange={setHasPromoDeadline} />
              <Label>Colocar prazo pra promoção?</Label>
            </div>
            {hasPromoDeadline && (
              <div className="mt-3 max-w-xs">
                <Label className="mb-1.5 block">Promoção válida até</Label>
                <Input
                  type="datetime-local"
                  value={promoUntil}
                  onChange={(e) => setPromoUntil(e.target.value)}
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Passando desse horário, o preço volta pro normal sozinho.
                </p>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-6">
          <div className="flex items-center gap-2">
            <Switch checked={isActive} onCheckedChange={setIsActive} />
            <Label>Ativo</Label>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Label>Seção da home</Label>
            <Select value={homeSection ?? "__none__"} onValueChange={(v) => setHomeSection(v as typeof homeSection)}>
              <SelectTrigger className="w-full sm:w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Nenhuma</SelectItem>
                {Object.entries(HOME_SECTION_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </Card>

      <Card className="space-y-4 p-6">
        <h2 className="font-display text-lg font-semibold">Imagens</h2>
        <p className="text-sm text-muted-foreground">
          Adicione quantas fotos quiser — a primeira é a capa do produto. Também
          dá pra arrastar as imagens direto pra cá.
        </p>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingOver(true);
          }}
          onDragLeave={() => setIsDraggingOver(false)}
          onDrop={handleImageDrop}
          className={cn(
            "flex flex-wrap gap-3 rounded-md border-2 border-dashed p-3 transition-colors",
            isDraggingOver ? "border-accent bg-accent/10" : "border-transparent"
          )}
        >
          {images.map((image, index) => (
            <div key={image.url} className="relative size-24 overflow-hidden rounded-md border border-border">
              <Image src={image.thumbUrl} alt="" fill className="object-cover" />
              <button
                type="button"
                onClick={() => setImages((current) => current.filter((_, i) => i !== index))}
                className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-full bg-black/60 text-white"
              >
                <Trash2 className="size-3" />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            className="flex size-24 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-input text-xs text-muted-foreground hover:bg-secondary"
          >
            {isUploading ? <Loader2 className="size-5 animate-spin" /> : <Upload className="size-5" />}
            {isDraggingOver ? "Solte aqui" : "Adicionar"}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) handleAddImages(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
      </Card>

      <Card className="space-y-4 p-6">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold">Variações (opcional)</h2>
          <Button type="button" variant="outline" size="sm" onClick={addVariationRow}>
            <Plus className="size-4" /> Adicionar
          </Button>
        </div>
        {variations.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Use variações para tamanhos, cores etc. Deixe vazio se o produto não tiver variação.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="max-w-xs">
              <Label className="mb-1.5 block">Título</Label>
              <Input
                value={variationLabel}
                onChange={(e) => setVariationLabel(e.target.value)}
                placeholder="Ex: Tamanho, Cor"
              />
            </div>
            <div className="space-y-3">
              {variations.map((variation, index) => (
                <div
                  key={index}
                  className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-[1fr_1fr_1fr_40px] sm:items-end"
                >
                  <div>
                    <Label className="mb-1 block text-xs text-muted-foreground">
                      {variationLabel || "Valor"} (ex: G)
                    </Label>
                    <Input
                      value={variation.value}
                      onChange={(e) => updateVariation(index, { value: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label className="mb-1 block text-xs text-muted-foreground">
                      Preço diferente (opcional)
                    </Label>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder={price ? `R$ ${price}` : "0,00"}
                      value={variation.price}
                      onChange={(e) => updateVariation(index, { price: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label className="mb-1 block text-xs text-muted-foreground">Estoque</Label>
                    <Input
                      type="number"
                      min="0"
                      value={variation.stock}
                      onChange={(e) => updateVariation(index, { stock: Number(e.target.value) })}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setVariations((current) => current.filter((_, i) => i !== index))}
                  >
                    <Trash2 className="size-4 text-destructive" />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      <Button type="submit" size="lg" disabled={isSaving}>
        {isSaving && <Loader2 className="size-4 animate-spin" />}
        Salvar produto
      </Button>
    </form>
  );
}
