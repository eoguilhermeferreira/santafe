"use client";

import Image from "next/image";
import * as React from "react";
import { ImageOff, Loader2, Package } from "lucide-react";
import { toast } from "sonner";

import { startPayment } from "@/app/(store)/checkout/actions";
import { listMyOrders, lookupOrder, type MyOrderSummary } from "@/app/(store)/pedido/actions";
import {
  DELIVERY_STATUS_LABEL,
  OrderDetailCard,
  type OrderDetail,
} from "@/components/pedido/order-detail-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDateTime, formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";

const EMAIL_KEY = "santafe:meus-pedidos-email";

type Tab = "todos" | "pagar" | "andamento" | "entregues";

const TABS: { value: Tab; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "pagar", label: "Falta pagar" },
  { value: "andamento", label: "Em andamento" },
  { value: "entregues", label: "Entregues" },
];

function isUnpaid(order: MyOrderSummary) {
  return (
    (order.paymentStatus === "pendente" || order.paymentStatus === "falhou") &&
    order.deliveryStatus !== "cancelado"
  );
}

function isInProgress(order: MyOrderSummary) {
  return (
    order.paymentStatus === "pago" &&
    ["recebido", "preparando", "enviado", "pronto_para_retirar"].includes(order.deliveryStatus)
  );
}

function matchesTab(order: MyOrderSummary, tab: Tab) {
  if (tab === "pagar") return isUnpaid(order);
  if (tab === "andamento") return isInProgress(order);
  if (tab === "entregues") return order.deliveryStatus === "entregue";
  return true;
}

/** Texto e cor do selo que resume a situação do pedido. */
function statusBadge(order: MyOrderSummary): { label: string; variant: "success" | "secondary" | "destructive" | "warning" } {
  if (order.deliveryStatus === "cancelado") return { label: "Cancelado", variant: "destructive" };
  if (order.paymentStatus === "reembolsado") return { label: "Reembolsado", variant: "secondary" };
  if (order.paymentStatus === "falhou") return { label: "Pagamento não concluído", variant: "destructive" };
  if (order.paymentStatus === "pendente") return { label: "Aguardando pagamento", variant: "warning" };
  if (order.deliveryStatus === "enviado") return { label: "A caminho", variant: "success" };
  if (order.deliveryStatus === "entregue") return { label: "Entregue", variant: "success" };
  return { label: DELIVERY_STATUS_LABEL[order.deliveryStatus], variant: "success" };
}

function payLabel(order: MyOrderSummary) {
  if (order.paymentMethod === "pix") {
    return order.paymentStatus === "falhou" ? "Gerar novo Pix" : "Pagar com Pix";
  }
  return "Pagar agora";
}

function formatCpf(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  return digits
    .replace(/^(\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1-$2");
}

export function MyOrders() {
  const [email, setEmail] = React.useState("");
  const [cpf, setCpf] = React.useState("");
  const [orders, setOrders] = React.useState<MyOrderSummary[] | null>(null);
  const [tab, setTab] = React.useState<Tab>("todos");
  const [isLoading, setIsLoading] = React.useState(false);
  const [payingId, setPayingId] = React.useState<string | null>(null);
  const [openId, setOpenId] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState<OrderDetail | null>(null);
  const [detailLoading, setDetailLoading] = React.useState(false);

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem(EMAIL_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- preenche o e-mail lembrado do aparelho
      if (saved) setEmail(saved);
    } catch {
      // sem acesso ao armazenamento do navegador: segue sem lembrar o e-mail
    }
  }, []);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setIsLoading(true);
    const result = await listMyOrders({ email, cpf });
    setIsLoading(false);
    if (result.error || !result.orders) {
      toast.error(result.error ?? "Não foi possível buscar seus pedidos.");
      return;
    }
    try {
      window.localStorage.setItem(EMAIL_KEY, email.trim());
    } catch {
      // ignora: lembrar o e-mail é só uma comodidade
    }
    setOrders(result.orders);
    setOpenId(null);
    setDetail(null);
    // Quem tem algo pra pagar vê isso primeiro.
    setTab(result.orders.some(isUnpaid) ? "pagar" : "todos");
  }

  async function handlePay(orderId: string) {
    setPayingId(orderId);
    const payment = await startPayment(orderId);
    if (payment.error || !payment.redirectUrl) {
      setPayingId(null);
      toast.error(payment.error ?? "Não foi possível iniciar o pagamento.");
      return;
    }
    window.location.assign(payment.redirectUrl);
  }

  async function toggleDetail(order: MyOrderSummary) {
    if (openId === order.id) {
      setOpenId(null);
      setDetail(null);
      return;
    }
    setOpenId(order.id);
    setDetail(null);
    setDetailLoading(true);
    const result = await lookupOrder({ orderNumber: order.orderNumber, email });
    setDetailLoading(false);
    if (result.error || !result.order) {
      toast.error(result.error ?? "Não foi possível abrir o pedido.");
      setOpenId(null);
      return;
    }
    setDetail(result.order);
  }

  function handleReviewSubmitted(
    orderItemId: string,
    review: OrderDetail["items"][number]["review"]
  ) {
    setDetail((current) =>
      current
        ? {
            ...current,
            items: current.items.map((item) =>
              item.orderItemId === orderItemId ? { ...item, review } : item
            ),
          }
        : current
    );
  }

  const visible = orders?.filter((order) => matchesTab(order, tab)) ?? [];
  const counts = {
    pagar: orders?.filter(isUnpaid).length ?? 0,
    andamento: orders?.filter(isInProgress).length ?? 0,
  };

  return (
    <div className="space-y-6">
      {!orders && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="my-email" className="mb-1.5 block">
              E-mail usado na compra
            </Label>
            <Input
              id="my-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="my-cpf" className="mb-1.5 block">
              CPF informado na compra
            </Label>
            <Input
              id="my-cpf"
              inputMode="numeric"
              autoComplete="off"
              placeholder="000.000.000-00"
              value={cpf}
              onChange={(e) => setCpf(formatCpf(e.target.value))}
              required
            />
            <p className="text-xs text-muted-foreground">
              Usamos o CPF só pra confirmar que os pedidos são seus.
            </p>
          </div>
          <Button type="submit" className="w-full" disabled={isLoading}>
            {isLoading && <Loader2 className="size-4 animate-spin" />}
            Ver meus pedidos
          </Button>
        </form>
      )}

      {orders && (
        <>
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-sm text-muted-foreground">{email}</p>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setOrders(null);
                setCpf("");
                setOpenId(null);
                setDetail(null);
              }}
            >
              Trocar conta
            </Button>
          </div>

          <div role="tablist" className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1">
            {TABS.map((item) => {
              const count = item.value === "pagar" ? counts.pagar : item.value === "andamento" ? counts.andamento : 0;
              return (
                <button
                  key={item.value}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.value}
                  onClick={() => setTab(item.value)}
                  className={cn(
                    "flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-colors",
                    tab === item.value
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-input hover:bg-secondary"
                  )}
                >
                  {item.label}
                  {count > 0 && (
                    <span
                      className={cn(
                        "flex size-5 items-center justify-center rounded-full text-[11px]",
                        tab === item.value ? "bg-primary-foreground text-primary" : "bg-accent text-accent-foreground"
                      )}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {visible.length === 0 ? (
            <Card className="flex flex-col items-center gap-2 p-10 text-center text-sm text-muted-foreground">
              <Package className="size-8" />
              Nenhum pedido nesta aba.
            </Card>
          ) : (
            <ul className="space-y-3">
              {visible.map((order) => {
                const badge = statusBadge(order);
                const expanded = openId === order.id;
                return (
                  <li key={order.id}>
                    <Card className="space-y-3 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-base font-semibold">Pedido #{order.orderNumber}</span>
                        <Badge variant={badge.variant}>{badge.label}</Badge>
                      </div>

                      <div className="flex gap-3">
                        <div className="relative size-16 shrink-0 overflow-hidden rounded-md bg-muted">
                          {order.firstItemImage ? (
                            <Image src={order.firstItemImage} alt="" fill sizes="64px" className="object-cover" />
                          ) : (
                            <ImageOff className="absolute inset-0 m-auto size-5 text-muted-foreground" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 text-sm">
                          <p className="line-clamp-2 font-medium leading-snug">{order.firstItemName ?? "Pedido"}</p>
                          <p className="text-xs text-muted-foreground">
                            {order.itemCount} {order.itemCount === 1 ? "item" : "itens"} · {formatDateTime(order.createdAt)}
                          </p>
                          <p className="mt-0.5 font-semibold">{formatPrice(order.total)}</p>
                        </div>
                      </div>

                      {order.paymentStatus === "pago" && order.deliveryStatus === "enviado" && order.trackingCode && (
                        <p className="rounded-md bg-secondary px-3 py-2 text-xs">
                          Código de rastreio: <span className="font-medium">{order.trackingCode}</span>
                        </p>
                      )}

                      <div className="flex flex-col gap-2 sm:flex-row">
                        {isUnpaid(order) && (
                          <Button className="sm:flex-1" disabled={payingId === order.id} onClick={() => handlePay(order.id)}>
                            {payingId === order.id && <Loader2 className="size-4 animate-spin" />}
                            {payLabel(order)}
                          </Button>
                        )}
                        <Button variant="outline" className="sm:flex-1" onClick={() => toggleDetail(order)}>
                          {expanded ? "Fechar detalhes" : "Ver detalhes"}
                        </Button>
                      </div>

                      {expanded && (
                        <div className="pt-1">
                          {detailLoading || !detail ? (
                            <div className="flex justify-center py-6 text-muted-foreground">
                              <Loader2 className="size-5 animate-spin" />
                            </div>
                          ) : (
                            <OrderDetailCard
                              bare
                              order={detail}
                              email={email}
                              onReviewSubmitted={handleReviewSubmitted}
                              onPayAgain={handlePay}
                              isPaying={payingId === detail.id}
                            />
                          )}
                        </div>
                      )}
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
