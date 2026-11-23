"use client";

import * as React from "react";
import { Check, Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatDateTime, formatPrice } from "@/lib/format";

export function PixQrPanel({
  orderNumber,
  amount,
  discountLabel,
  qrCode,
  qrCodeBase64,
  expiresAt,
}: {
  orderNumber: number;
  amount: number;
  discountLabel?: string | null;
  qrCode: string;
  qrCodeBase64?: string;
  expiresAt?: string;
}) {
  const [copied, setCopied] = React.useState(false);
  const codeRef = React.useRef<HTMLTextAreaElement>(null);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(qrCode);
    } catch {
      codeRef.current?.select();
      document.execCommand("copy");
    }
    setCopied(true);
    toast.success("Código Pix copiado! Agora é só colar no app do seu banco.");
    setTimeout(() => setCopied(false), 3000);
  }

  return (
    <Card className="space-y-5 p-6 text-center">
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">Pedido #{orderNumber}</p>
        <h1 className="font-display text-2xl font-semibold">Pague com Pix</h1>
        <p className="font-display text-3xl font-semibold text-primary">{formatPrice(amount)}</p>
        {discountLabel && <p className="text-xs text-muted-foreground">Já com {discountLabel}</p>}
      </div>

      {qrCodeBase64 && (
        // eslint-disable-next-line @next/next/no-img-element -- QR Code em data: URI vindo do Mercado Pago
        <img
          src={`data:image/png;base64,${qrCodeBase64}`}
          alt="QR Code do Pix"
          className="mx-auto size-56 rounded-md border border-border bg-white p-2 sm:size-64"
        />
      )}

      <Button size="lg" className="w-full" onClick={handleCopy}>
        {copied ? <Check /> : <Copy />}
        {copied ? "Código copiado" : "Copiar código Pix"}
      </Button>

      <textarea
        ref={codeRef}
        readOnly
        value={qrCode}
        aria-label="Código Pix copia e cola"
        className="h-20 w-full resize-none rounded-md border border-input bg-secondary/40 p-2 text-xs text-muted-foreground"
        onFocus={(e) => e.currentTarget.select()}
      />

      <ol className="space-y-1 text-left text-sm text-muted-foreground">
        <li>1. Abra o app do seu banco e escolha pagar com Pix.</li>
        <li>2. Leia o QR Code ou cole o código copiado (Pix Copia e Cola).</li>
        <li>3. Confira o valor e confirme.</li>
      </ol>

      <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        Aguardando o pagamento — esta tela atualiza sozinha.
      </div>
      {expiresAt && (
        <p className="text-xs text-muted-foreground">Este Pix vale até {formatDateTime(expiresAt)}.</p>
      )}
    </Card>
  );
}
