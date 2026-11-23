import { ClearCartOnMount } from "@/components/cart/clear-cart-on-mount";
import { PixPayment } from "@/components/checkout/pix-payment";

export const metadata = { title: "Pagar com Pix" };

export default async function CheckoutPixPage({
  searchParams,
}: {
  searchParams: Promise<{ pedido?: string }>;
}) {
  const { pedido } = await searchParams;

  return (
    <div className="mx-auto max-w-md px-4 py-10">
      <ClearCartOnMount />
      <PixPayment orderId={pedido ?? ""} />
    </div>
  );
}
