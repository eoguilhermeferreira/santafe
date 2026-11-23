import Link from "next/link";
import { Plus } from "lucide-react";

import { ProductList } from "@/app/admin/(protected)/produtos/product-list";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";
import type { ProductWithRelations } from "@/types/database.types";

export const metadata = { title: "Produtos" };

const PAGE_SIZE = 30;

export default async function AdminProdutosPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const { page: pageParam } = await searchParams;
  const page = Math.max(1, Number(pageParam) || 1);
  const from = (page - 1) * PAGE_SIZE;
  const to = from + PAGE_SIZE - 1;

  const supabase = await createClient();
  const { data, count } = await supabase
    .from("products")
    .select("*, product_images(*), product_variations(*), categories:category_id(id, name, slug)", {
      count: "exact",
    })
    .order("created_at", { ascending: false })
    .range(from, to);

  const products = (data ?? []) as unknown as ProductWithRelations[];
  const totalPages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-semibold">Produtos</h1>
        <Button asChild>
          <Link href="/admin/produtos/novo">
            <Plus /> Novo produto
          </Link>
        </Button>
      </div>
      <ProductList products={products} />
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-4">
          {page <= 1 ? (
            <Button variant="outline" size="sm" disabled>
              Anterior
            </Button>
          ) : (
            <Button asChild variant="outline" size="sm">
              <Link href={`/admin/produtos?page=${page - 1}`}>Anterior</Link>
            </Button>
          )}
          <span className="text-sm text-muted-foreground">
            Página {page} de {totalPages}
          </span>
          {page >= totalPages ? (
            <Button variant="outline" size="sm" disabled>
              Próxima
            </Button>
          ) : (
            <Button asChild variant="outline" size="sm">
              <Link href={`/admin/produtos?page=${page + 1}`}>Próxima</Link>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
