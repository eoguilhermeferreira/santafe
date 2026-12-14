import { MyOrders } from "@/components/pedido/my-orders";
import { OrderLookup } from "@/components/pedido/order-lookup";

export const metadata = { title: "Meus pedidos" };

export default async function PedidoPage({
  searchParams,
}: {
  searchParams: Promise<{ numero?: string }>;
}) {
  const { numero } = await searchParams;

  return (
    <div className="mx-auto max-w-lg px-4 py-10 sm:py-16">
      <h1 className="font-display text-2xl font-semibold">Meus pedidos</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Veja o que falta pagar, o que está a caminho e o que já foi entregue. Pedido com
        pagamento pendente ou vencido pode ser pago de novo, sem fazer outro pedido.
      </p>

      <div className="mt-6">
        {numero ? (
          <OrderLookup initialOrderNumber={numero} />
        ) : (
          <>
            <MyOrders />
            <details className="mt-8 rounded-lg border border-border p-4 text-sm">
              <summary className="cursor-pointer font-medium">Prefere buscar pelo número do pedido?</summary>
              <OrderLookup />
            </details>
          </>
        )}
      </div>
    </div>
  );
}
