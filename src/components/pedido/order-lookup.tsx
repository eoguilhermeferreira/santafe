"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { startPayment } from "@/app/(store)/checkout/actions";
import { lookupOrder, type OrderLookupResult } from "@/app/(store)/pedido/actions";
import { OrderDetailCard } from "@/components/pedido/order-detail-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function OrderLookup({ initialOrderNumber }: { initialOrderNumber?: string }) {
  const [orderNumber, setOrderNumber] = React.useState(initialOrderNumber ?? "");
  const [email, setEmail] = React.useState("");
  const [result, setResult] = React.useState<OrderLookupResult | null>(null);
  const [isLoading, setIsLoading] = React.useState(false);
  const [isPaying, setIsPaying] = React.useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setIsLoading(true);
    setResult(null);
    const response = await lookupOrder({ orderNumber, email });
    setResult(response);
    setIsLoading(false);
    if (response.error) toast.error(response.error);
  }

  async function handlePayAgain(orderId: string) {
    setIsPaying(true);
    const payment = await startPayment(orderId);
    if (payment.error || !payment.redirectUrl) {
      setIsPaying(false);
      toast.error(payment.error ?? "Não foi possível iniciar o pagamento.");
      return;
    }
    window.location.href = payment.redirectUrl;
  }

  function handleReviewSubmitted(orderItemId: string, review: NonNullable<OrderLookupResult["order"]>["items"][number]["review"]) {
    setResult((current) => {
      if (!current?.order) return current;
      return {
        order: {
          ...current.order,
          items: current.order.items.map((item) =>
            item.orderItemId === orderItemId ? { ...item, review } : item
          ),
        },
      };
    });
  }

  const order = result?.order;

  return (
    <div className="mt-6 space-y-6">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="orderNumber" className="mb-1.5 block">
            Número do pedido
          </Label>
          <Input
            id="orderNumber"
            value={orderNumber}
            onChange={(e) => setOrderNumber(e.target.value)}
            inputMode="numeric"
            placeholder="Ex: 1024"
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="email" className="mb-1.5 block">
            E-mail usado na compra
          </Label>
          <Input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>
        <Button type="submit" className="w-full" disabled={isLoading}>
          {isLoading && <Loader2 className="size-4 animate-spin" />}
          Consultar pedido
        </Button>
      </form>

      {order && (
        <OrderDetailCard
          order={order}
          email={email}
          onReviewSubmitted={handleReviewSubmitted}
          onPayAgain={handlePayAgain}
          isPaying={isPaying}
        />
      )}
    </div>
  );
}
