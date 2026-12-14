"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import { deleteOrder, getOrders } from "@/app/admin/(protected)/pedidos/actions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { DeliveryStatusBadge, PaymentStatusBadge } from "@/components/admin/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime, formatPrice } from "@/lib/format";
import type { OrderWithItems } from "@/types/database.types";

const POLL_INTERVAL_MS = 30000;

export function OrderList({ initialOrders }: { initialOrders: OrderWithItems[] }) {
  const router = useRouter();
  const [orders, setOrders] = React.useState(initialOrders);
  const [, startTransition] = React.useTransition();

  React.useEffect(() => {
    const interval = setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      const fresh = await getOrders();
      setOrders(fresh);
    }, POLL_INTERVAL_MS);

    return () => clearInterval(interval);
  }, []);

  function handleDelete(id: string) {
    startTransition(async () => {
      const result = await deleteOrder(id);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      setOrders((current) => current.filter((order) => order.id !== id));
      toast.success("Pedido excluído");
    });
  }

  return (
    <>
    <ul className="space-y-2 md:hidden">
      {orders.map((order) => (
        <li key={order.id} className="relative rounded-lg border border-border bg-card">
          <Link href={`/admin/pedidos/${order.id}`} className="block p-3 pr-14">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-semibold">#{order.order_number}</span>
              <span className="text-xs text-muted-foreground">{formatDateTime(order.created_at)}</span>
            </div>
            <p className="mt-0.5 truncate text-sm">{order.customer_name}</p>
            <p className="mt-0.5 text-sm font-semibold">{formatPrice(order.total)}</p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <PaymentStatusBadge status={order.payment_status} />
              <DeliveryStatusBadge status={order.delivery_status} />
              {order.delivery_method === "retirada" && <Badge variant="secondary">Retirada</Badge>}
            </div>
          </Link>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Excluir pedido"
                className="absolute right-1 top-1 size-10"
              >
                <Trash2 className="size-4 text-destructive" />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Excluir pedido #{order.order_number}?</AlertDialogTitle>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction onClick={() => handleDelete(order.id)}>Excluir</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </li>
      ))}
      {orders.length === 0 && (
        <li className="rounded-lg border border-border bg-card py-10 text-center text-sm text-muted-foreground">
          Nenhum pedido ainda.
        </li>
      )}
    </ul>

    <div className="hidden rounded-lg border border-border bg-card md:block">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Pedido</TableHead>
            <TableHead>Cliente</TableHead>
            <TableHead>Data</TableHead>
            <TableHead>Total</TableHead>
            <TableHead>Pagamento</TableHead>
            <TableHead>Entrega</TableHead>
            <TableHead className="w-12" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {orders.map((order) => (
            <TableRow
              key={order.id}
              className="cursor-pointer"
              onClick={() => router.push(`/admin/pedidos/${order.id}`)}
            >
              <TableCell className="p-0">
                <Link
                  href={`/admin/pedidos/${order.id}`}
                  className="block px-3 py-3 font-medium"
                  onClick={(e) => e.stopPropagation()}
                >
                  #{order.order_number}
                </Link>
              </TableCell>
              <TableCell>{order.customer_name}</TableCell>
              <TableCell className="text-muted-foreground">{formatDateTime(order.created_at)}</TableCell>
              <TableCell>{formatPrice(order.total)}</TableCell>
              <TableCell>
                <PaymentStatusBadge status={order.payment_status} />
              </TableCell>
              <TableCell>
                <div className="flex flex-wrap items-center gap-1.5">
                  <DeliveryStatusBadge status={order.delivery_status} />
                  {order.delivery_method === "retirada" && (
                    <Badge variant="secondary">Retirada</Badge>
                  )}
                </div>
              </TableCell>
              <TableCell>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Excluir pedido"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Excluir pedido #{order.order_number}?</AlertDialogTitle>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancelar</AlertDialogCancel>
                      <AlertDialogAction onClick={() => handleDelete(order.id)}>
                        Excluir
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </TableCell>
            </TableRow>
          ))}
          {orders.length === 0 && (
            <TableRow>
              <TableCell colSpan={7} className="py-10 text-center text-muted-foreground">
                Nenhum pedido ainda.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
    </>
  );
}
