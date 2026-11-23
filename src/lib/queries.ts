import { createClient } from "@/lib/supabase/public";
import { BANNER_SLOT_ORDER } from "@/lib/banner-constants";
import type {
  Banner,
  BannerSlot,
  Category,
  HomeSection,
  ProductWithRelations,
  Review,
} from "@/types/database.types";

const PRODUCT_SELECT = `
  *,
  product_images ( id, url, thumb_url, display_order ),
  product_variations ( id, label, value, price, stock ),
  categories:category_id ( id, name, slug )
`;

function sortImages(product: ProductWithRelations): ProductWithRelations {
  return {
    ...product,
    product_images: [...product.product_images].sort(
      (a, b) => a.display_order - b.display_order
    ),
  };
}

/**
 * Banners ativos agrupados por local (slot) — o carrossel do topo e os
 * banners promocionais espalhados pela home, todos editáveis pelo mesmo
 * painel de admin. Uma consulta só, agrupada em memória por slot.
 */
export async function getBannersBySlot(): Promise<Record<BannerSlot, Banner[]>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("banners")
    .select("*")
    .eq("is_active", true)
    .order("display_order", { ascending: true });

  if (error) throw error;

  const grouped = Object.fromEntries(
    BANNER_SLOT_ORDER.map((slot) => [slot, [] as Banner[]])
  ) as Record<BannerSlot, Banner[]>;

  for (const banner of (data ?? []) as Banner[]) {
    // Se a migração da coluna "slot" ainda não rodou no banco, banner.slot
    // vem undefined — cai no topo em vez de sumir silenciosamente do site.
    const slot = grouped[banner.slot] ? banner.slot : "topo";
    grouped[slot].push(banner);
  }
  return grouped;
}

export async function getCategories(): Promise<Category[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("categories")
    .select("*")
    .order("display_order", { ascending: true });

  if (error) throw error;
  return data;
}

export async function getCategoryBySlug(slug: string): Promise<Category | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("categories")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();

  if (error) throw error;
  return data;
}

/** Subcategorias ativas de uma categoria, pra montar as abas de filtro
 * (ex: Editora Ave Maria / Paulus dentro de Bíblias). */
export async function getSubcategories(parentId: string): Promise<Category[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("categories")
    .select("*")
    .eq("parent_id", parentId)
    .eq("is_active", true)
    .order("display_order", { ascending: true });

  if (error) throw error;
  return data;
}

function shuffle<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export async function getProductsByHomeSection(
  section: HomeSection,
  limit = 8,
  options: { random?: boolean } = {}
): Promise<ProductWithRelations[]> {
  const supabase = await createClient();
  let query = supabase
    .from("products")
    .select(PRODUCT_SELECT)
    .eq("home_section", section)
    .eq("is_active", true);

  // Vitrines da home sorteiam entre todo mundo marcado nessa seção em vez de
  // pegar só os cadastrados mais recentemente — senão, quando ela cadastra
  // vários produtos da mesma categoria de uma vez, a vitrine fica travada
  // mostrando só aquela categoria até cadastrar outra coisa depois.
  query = options.random ? query : query.order("created_at", { ascending: false }).limit(limit);

  const { data, error } = await query;
  if (error) throw error;

  // A vitrine da home só mostra produto que já tem foto — card "Sem imagem"
  // na página principal passa a impressão de loja incompleta. Quando a foto
  // for cadastrada, o produto entra no sorteio sozinho.
  const products = (data as unknown as ProductWithRelations[])
    .map(sortImages)
    .filter((product) => product.product_images.length > 0);
  return options.random ? shuffle(products).slice(0, limit) : products;
}

export async function getProducts(options: {
  search?: string;
  categorySlug?: string;
  homeSection?: HomeSection;
  page?: number;
  pageSize?: number;
} = {}): Promise<{ products: ProductWithRelations[]; total: number }> {
  const { search, categorySlug, homeSection, page = 1, pageSize = 24 } = options;
  const supabase = await createClient();

  let query = supabase
    .from("products")
    .select(PRODUCT_SELECT, { count: "exact" })
    .order("created_at", { ascending: false });

  if (search) {
    query = query.or(`name.ilike.%${search}%,code.ilike.%${search}%`);
  }

  if (homeSection) {
    query = query.eq("home_section", homeSection);
  }

  if (categorySlug) {
    const category = await getCategoryBySlug(categorySlug);
    if (!category) return { products: [], total: 0 };

    const { data: subcategories } = await supabase
      .from("categories")
      .select("id")
      .eq("parent_id", category.id);

    const categoryIds = [category.id, ...(subcategories ?? []).map((c) => c.id)];
    query = query.in("category_id", categoryIds);
  }

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const { data, error, count } = await query.range(from, to);

  if (error) throw error;
  return {
    products: (data as unknown as ProductWithRelations[]).map(sortImages),
    total: count ?? 0,
  };
}

export async function getProductBySlug(slug: string): Promise<ProductWithRelations | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("products")
    .select(PRODUCT_SELECT)
    .eq("slug", slug)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;
  return sortImages(data as unknown as ProductWithRelations);
}

export interface ProductReviewsData {
  reviews: Review[];
  average: number;
  total: number;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
}

export async function getProductReviews(productId: string): Promise<ProductReviewsData> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("reviews")
    .select("*")
    .eq("product_id", productId)
    .eq("status", "publicada")
    .order("created_at", { ascending: false });

  if (error) throw error;

  const reviews = data ?? [];
  const total = reviews.length;
  const average = total > 0 ? reviews.reduce((sum, review) => sum + review.rating, 0) / total : 0;
  const distribution: ProductReviewsData["distribution"] = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const review of reviews) {
    distribution[review.rating as 1 | 2 | 3 | 4 | 5]++;
  }

  return { reviews, average, total, distribution };
}

export async function getRelatedProducts(
  categoryId: string | null,
  excludeProductId: string,
  limit = 4
): Promise<ProductWithRelations[]> {
  const supabase = await createClient();

  if (categoryId) {
    const { data, error } = await supabase
      .from("products")
      .select(PRODUCT_SELECT)
      .eq("category_id", categoryId)
      .eq("is_active", true)
      .neq("id", excludeProductId)
      .limit(limit);

    if (error) throw error;
    if (data.length > 0) return (data as unknown as ProductWithRelations[]).map(sortImages);
  }

  // Sem outros produtos na mesma categoria (ex: catálogo ainda pequeno) —
  // mostra outros produtos ativos da loja em vez de esconder a seção.
  const { data, error } = await supabase
    .from("products")
    .select(PRODUCT_SELECT)
    .eq("is_active", true)
    .neq("id", excludeProductId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw error;
  return (data as unknown as ProductWithRelations[]).map(sortImages);
}
