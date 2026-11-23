"use client";

import Link from "next/link";
import * as React from "react";
import { Loader2 } from "lucide-react";

import {
  getOrCreatePixPayment,
  getPixPaymentStatus,
  type PixPaymentResult,
} from "@/app/(store)/checkout/actions";
import { PixQrPanel } from "@/components/checkout/pix-qr-panel";
import { WhatsAppIcon } from "@/components/icons/whatsapp-icon";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { storeConfig } from "@/config/store";

const POLL_INTERVAL_MS = 5000;

export function PixPayment({ orderId }: { orderId: string }) {
  const [pix, setPix] = React.useState<PixPaymentResult | null>(null);
  const [expired, setExpired] = React.useState(false);
  const [isLoading, setIsLoading] = React.useState(true);

  const load = React.useCallback(async () => {
    setIsLoading(true);
    setExpired(false);
    const result = await getOrCreatePixPayment(orderId);
    setPix(result);
    setIsLoading(false);
  }, [orderId]);

  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca inicial do Pix ao abrir a página
    load();
  }, [load]);

  const paidOrderNumber = pix?.status === "pago" ? pix.orderNumber : null;
  React.useEffect(() => {
    if (paidOrderNumber != null) window.location.replace(`/checkout/sucesso?pedido=${paidOrderNumber}`);
  }, [paidOrderNumber]);

  const waiting = pix?.status === "pendente" && Boolean(pix.qrCode) && !expired;
  React.useEffect(() => {
    if (!waiting) return;
    const interval = setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      if (pix?.expiresAt && new Date(pix.expiresAt) <= new Date()) {
        setExpired(true);
        return;
      }
      const result = await getPixPaymentStatus(orderId);
      if (result.status === "pago") setPix((current) => ({ ...current, ...result }));
      else if (result.status === "falhou") setExpired(true);
    }, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [waiting, orderId, pix?.expiresAt]);

  if (isLoading || paidOrderNumber != null) {
    return (
      <Card className="flex flex-col items-center gap-3 p-10 text-center text-muted-foreground">
        <Loader2 className="size-8 animate-spin" />
        {paidOrderNumber != null ? "Pagamento confirmado! Abrindo seu pedido..." : "Gerando seu Pix..."}
      </Card>
    );
  }

  if (!pix || pix.error || !pix.qrCode || expired) {
    return (
      <Card className="space-y-4 p-6 text-center">
        <h1 className="font-display text-xl font-semibold">
          {expired ? "Este Pix expirou" : "Não deu pra gerar o Pix"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {expired
            ? "Gere um novo código para pagar — o pedido e o desconto continuam os mesmos."
            : (pix?.error ?? "Tente de novo em instantes.")}
        </p>
        <div className="flex flex-col gap-2">
          <Button size="lg" onClick={load}>
            {expired ? "Gerar novo Pix" : "Tentar de novo"}
          </Button>
          <Button asChild size="lg" variant="outline">
            <a href={`https://wa.me/${storeConfig.contact.whatsapp}`} target="_blank" rel="noreferrer">
              <WhatsAppIcon className="size-4" /> Falar com a loja
            </a>
          </Button>
          <Button asChild variant="ghost">
            <Link href="/carrinho">Voltar ao carrinho</Link>
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <PixQrPanel
      orderNumber={pix.orderNumber!}
      amount={pix.amount!}
      discountLabel={pix.discountLabel}
      qrCode={pix.qrCode}
      qrCodeBase64={pix.qrCodeBase64}
      expiresAt={pix.expiresAt}
    />
  );
}
