"use client";

import Image from "next/image";
import Link from "next/link";
import * as React from "react";
import { ImageOff, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { deleteProduct, toggleProductActive } from "@/app/admin/(protected)/produtos/actions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatPrice } from "@/lib/format";
import { productThumbUrl } from "@/lib/image-url";
import type { ProductWithRelations } from "@/types/database.types";

function DeleteProductButton({ onConfirm }: { onConfirm: () => void }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button size="icon" variant="ghost" aria-label="Remover produto" className="size-10">
          <Trash2 className="size-4 text-destructive" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remover produto?</AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>Remover</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function ProductList({ products }: { products: ProductWithRelations[] }) {
  const [, startTransition] = React.useTransition();

  function handleToggle(id: string, next: boolean) {
    startTransition(async () => {
      const result = await toggleProductActive(id, next);
      if (result?.error) toast.error(result.error);
    });
  }

  function handleDelete(id: string) {
    startTransition(async () => {
      const result = await deleteProduct(id);
      if (result?.error) toast.error(result.error);
      else toast.success("Produto removido");
    });
  }

  return (
    <>
    <ul className="space-y-2 md:hidden">
      {products.map((product) => (
        <li key={product.id} className="flex items-center gap-3 rounded-lg border border-border bg-card p-3">
          <div className="relative size-16 shrink-0 overflow-hidden rounded-md bg-muted">
            {product.product_images[0] ? (
              <Image src={productThumbUrl(product.product_images[0])} alt="" fill sizes="64px" className="object-cover" />
            ) : (
              <ImageOff aria-label="Sem foto" className="absolute inset-0 m-auto size-5 text-muted-foreground" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-sm font-medium leading-snug">{product.name}</p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {product.categories?.name ?? "Sem categoria"} · estoque {product.stock}
            </p>
            <p className="mt-0.5 text-sm font-semibold">{formatPrice(product.promo_price ?? product.price)}</p>
            <div className="mt-1 flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <Switch
                  checked={product.is_active}
                  onCheckedChange={(checked) => handleToggle(product.id, checked)}
                />
                {product.is_active ? "Ativo" : "Inativo"}
              </label>
              <div className="flex">
                <Button asChild size="icon" variant="ghost" className="size-10">
                  <Link href={`/admin/produtos/${product.id}`} aria-label="Editar produto">
                    <Pencil className="size-4" />
                  </Link>
                </Button>
                <DeleteProductButton onConfirm={() => handleDelete(product.id)} />
              </div>
            </div>
          </div>
        </li>
      ))}
    </ul>

    <div className="hidden rounded-lg border border-border bg-card md:block">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead />
            <TableHead>Produto</TableHead>
            <TableHead>Categoria</TableHead>
            <TableHead>Preço</TableHead>
            <TableHead>Estoque</TableHead>
            <TableHead>Ativo</TableHead>
            <TableHead className="w-24" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {products.map((product) => (
            <TableRow key={product.id}>
              <TableCell>
                <div className="relative size-10 overflow-hidden rounded-md bg-muted">
                  {product.product_images[0] ? (
                    <Image
                      src={productThumbUrl(product.product_images[0])}
                      alt=""
                      fill
                      className="object-cover"
                    />
                  ) : (
                    <ImageOff
                      aria-label="Sem foto"
                      className="absolute inset-0 m-auto size-4 text-muted-foreground"
                    />
                  )}
                </div>
              </TableCell>
              <TableCell className="max-w-56 truncate font-medium">{product.name}</TableCell>
              <TableCell className="text-muted-foreground">{product.categories?.name ?? "—"}</TableCell>
              <TableCell>{formatPrice(product.promo_price ?? product.price)}</TableCell>
              <TableCell>{product.stock}</TableCell>
              <TableCell>
                <Switch
                  checked={product.is_active}
                  onCheckedChange={(checked) => handleToggle(product.id, checked)}
                />
              </TableCell>
              <TableCell>
                <div className="flex justify-end gap-1">
                  <Button asChild size="icon" variant="ghost">
                    <Link href={`/admin/produtos/${product.id}`}>
                      <Pencil className="size-4" />
                    </Link>
                  </Button>
                  <DeleteProductButton onConfirm={() => handleDelete(product.id)} />
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
    </>
  );
}
