"use server";

import { checkoutSchema, checkoutItemSchema } from "@/lib/checkout-schema";
import { calculateCouponDiscount, calculatePixDiscount, combineDiscounts } from "@/lib/discount";
import { getEffectivePromoPrice } from "@/lib/promo";
import { getMelhorEnvioOptions, type ShippingOption } from "@/lib/melhor-envio";
import { getPaymentClient, getPreferenceClient, mapMercadoPagoStatus } from "@/lib/mercadopago";
import { calculateShipping } from "@/lib/shipping";
import { createAdminClient } from "@/lib/supabase/admin";
import { onlyDigits } from "@/lib/format";
import { fetchAddressByCep } from "@/lib/viacep";
import { storeConfig } from "@/config/store";
import type { PaymentStatus } from "@/types/database.types";
import { z } from "zod";

/**
 * Opção de frete usada quando o cliente escolhe retirar na loja — sem
 * custo, e sem depender de nenhuma cotação por CEP. Não pode ser
 * exportada (arquivo "use server" só pode exportar funções async).
 */
const PICKUP_SHIPPING_OPTION: ShippingOption = {
  id: "retirada",
  label: "Retirar na loja (grátis)",
  cost: 0,
  originalCost: 0,
};

/**
 * Opções de frete por transportadora pra exibir no checkout (o cliente
 * escolhe uma) assim que preenche o CEP — só chamado quando o cliente
 * escolheu "Entrega".
 *
 * Regra: dentro de Avaré/SP a entrega é feita pela própria loja (não por
 * transportadora), então nem consulta o Melhor Envio — mostra direto o
 * frete fixo local. Fora de Avaré, tenta o Melhor Envio (preço real por
 * CEP/peso, só Correios/Jadlog/Loggi, até 2 serviços de cada); sem token
 * configurado ou se a cotação falhar/vier vazia, cai pro frete fixo como
 * única opção.
 *
 * Acima do valor configurado em `storeConfig.shipping.freeShippingThresholdCents`,
 * o cliente continua escolhendo a transportadora (pra ela saber por quem
 * enviar depois), só que o valor cobrado vira R$0 — `originalCost` guarda
 * o preço real pra mostrar riscado na tela.
 */
export async function getShippingOptions(
  cep: string,
  weightGrams: number,
  subtotal: number
): Promise<ShippingOption[]> {
  const address = await fetchAddressByCep(cep);
  const isLocal =
    address?.city.trim().toLowerCase() === storeConfig.address.city.toLowerCase() &&
    address?.state.trim().toUpperCase() === storeConfig.address.state;

  let options: ShippingOption[];
  if (isLocal) {
    const flat = calculateShipping();
    options = [
      {
        id: "flat",
        label: `Entrega em ${storeConfig.address.city}/${storeConfig.address.state}`,
        cost: flat.cost,
        originalCost: flat.cost,
      },
    ];
  } else {
    const melhorEnvio = await getMelhorEnvioOptions({ toCep: cep, weightGrams });
    if (melhorEnvio.length > 0) {
      options = melhorEnvio;
    } else {
      const flat = calculateShipping();
      options = [{ id: "flat", label: flat.label, cost: flat.cost, originalCost: flat.cost }];
    }
  }

  const freeShippingThreshold = storeConfig.shipping.freeShippingThresholdCents / 100;
  if (subtotal >= freeShippingThreshold) {
    return options.map((option) => ({ ...option, cost: 0 }));
  }
  return options;
}

const createOrderInput = z.object({
  customer: checkoutSchema,
  items: z.array(checkoutItemSchema).min(1, "Carrinho vazio"),
  shippingOptionId: z.string().optional(),
  couponCode: z.string().optional(),
});

export interface CreateOrderResult {
  orderId?: string;
  orderNumber?: number;
  total?: number;
  error?: string;
}

/**
 * Cadastra (ou atualiza, se já existir pelo e-mail) o cliente a partir dos
 * dados do checkout. Além do cadastro manual em /admin/clientes, toda
 * compra gera/atualiza automaticamente o cliente correspondente. Nunca
 * bloqueia a criação do pedido — se falhar, o pedido segue sem customer_id.
 */
async function upsertCustomerFromCheckout(
  supabase: ReturnType<typeof createAdminClient>,
  customer: z.infer<typeof checkoutSchema>
): Promise<string | null> {
  try {
    const hasAddress = customer.deliveryMethod === "entrega";
    const customerData = {
      name: customer.customerName,
      email: customer.email,
      phone: onlyDigits(customer.phone),
      cpf: onlyDigits(customer.cpf),
      cep: hasAddress ? onlyDigits(customer.cep) : null,
      street: hasAddress ? customer.street : null,
      address_number: hasAddress ? customer.number : null,
      complement: customer.complement || null,
      neighborhood: hasAddress ? customer.neighborhood : null,
      city: hasAddress ? customer.city : null,
      state: hasAddress ? customer.state.toUpperCase() : null,
    };

    const { data: existing } = await supabase
      .from("customers")
      .select("id")
      .eq("email", customer.email)
      .maybeSingle();

    if (existing) {
      await supabase.from("customers").update(customerData).eq("id", existing.id);
      return existing.id;
    }

    const { data: created, error } = await supabase
      .from("customers")
      .insert(customerData)
      .select("id")
      .single();

    if (error || !created) return null;
    return created.id;
  } catch (error) {
    console.error("Erro ao cadastrar cliente automaticamente", error);
    return null;
  }
}

/**
 * Cria o pedido no banco. Os preços são sempre buscados no servidor a
 * partir dos produtos — nunca confiamos no valor calculado no carrinho do
 * navegador.
 */
export async function createOrder(input: unknown): Promise<CreateOrderResult> {
  const parsed = createOrderInput.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  }
  const { customer, items, shippingOptionId, couponCode } = parsed.data;

  const supabase = createAdminClient();

  const productIds = [...new Set(items.map((item) => item.productId))];
  const { data: products, error: productsError } = await supabase
    .from("products")
    .select("*, product_variations(*)")
    .in("id", productIds);

  if (productsError) {
    console.error("Erro ao carregar produtos no checkout", productsError);
    return { error: "Não foi possível carregar os produtos." };
  }

  const orderItems: {
    product_id: string;
    product_name: string;
    unit_price: number;
    quantity: number;
    variation_label: string | null;
    variation_value: string | null;
  }[] = [];

  let subtotal = 0;
  let totalWeightGrams = 0;

  for (const item of items) {
    const product = products?.find((p) => p.id === item.productId);
    if (!product || !product.is_active) {
      return { error: `Produto indisponível no pedido.` };
    }
    totalWeightGrams += product.weight_grams * item.quantity;

    let stock = product.stock;
    let variationLabel: string | null = null;
    let variationPrice: number | null = null;

    if (item.variationValue) {
      const variation = product.product_variations.find(
        (v) => v.value === item.variationValue
      );
      if (!variation) return { error: `Variação indisponível para ${product.name}.` };
      stock = variation.stock;
      variationLabel = variation.label;
      variationPrice = variation.price;
    }

    if (item.quantity > stock) {
      return { error: `Estoque insuficiente para ${product.name}.` };
    }

    // Bug corrigido: antes ignorava o preço próprio da variação (ex: tamanho
    // GG mais caro) e a promoção com prazo já vencido — mesma prioridade
    // usada na loja (variação > promoção ainda válida > preço normal).
    const unitPrice = variationPrice ?? getEffectivePromoPrice(product) ?? product.price;
    subtotal += unitPrice * item.quantity;

    orderItems.push({
      product_id: product.id,
      product_name: product.name,
      unit_price: unitPrice,
      quantity: item.quantity,
      variation_label: variationLabel,
      variation_value: item.variationValue ?? null,
    });
  }

  const isPickup = customer.deliveryMethod === "retirada";
  let shipping: ShippingOption = PICKUP_SHIPPING_OPTION;
  if (!isPickup) {
    const shippingOptions = await getShippingOptions(customer.cep, totalWeightGrams, subtotal);
    shipping = shippingOptions.find((option) => option.id === shippingOptionId) ?? shippingOptions[0];
  }
  const pixDiscount = calculatePixDiscount(subtotal, customer.paymentMethod);
  const couponDiscount = calculateCouponDiscount(couponCode ?? "", subtotal);
  const discount = combineDiscounts(pixDiscount, couponDiscount);
  const total = subtotal - discount.amount + shipping.cost;
  const customerId = await upsertCustomerFromCheckout(supabase, customer);

  // Pra retirada não coletamos endereço do cliente — o "endereço de
  // entrega" gravado é o da própria loja, já que é lá que o pedido é
  // retirado.
  const shippingAddress = isPickup
    ? {
        cep: storeConfig.address.cep,
        street: storeConfig.address.street,
        number: storeConfig.address.number,
        neighborhood: "",
        city: storeConfig.address.city,
        state: storeConfig.address.state,
      }
    : {
        cep: onlyDigits(customer.cep),
        street: customer.street,
        number: customer.number,
        complement: customer.complement,
        neighborhood: customer.neighborhood,
        city: customer.city,
        state: customer.state.toUpperCase(),
      };

  const { data: order, error: orderError } = await supabase
    .from("orders")
    .insert({
      customer_name: customer.customerName,
      email: customer.email,
      phone: onlyDigits(customer.phone),
      cpf: onlyDigits(customer.cpf),
      customer_id: customerId,
      shipping_address: shippingAddress,
      subtotal,
      shipping_cost: shipping.cost,
      discount: discount.amount,
      discount_label: discount.label,
      total,
      shipping_method: shipping.label,
      payment_method: customer.paymentMethod,
      payment_status: "pendente",
      delivery_status: "recebido",
      delivery_method: isPickup ? "retirada" : "entrega",
    })
    .select("id, order_number, total")
    .single();

  if (orderError || !order) {
    return { error: "Não foi possível criar o pedido. Tente novamente." };
  }

  const { error: itemsError } = await supabase
    .from("order_items")
    .insert(orderItems.map((item) => ({ ...item, order_id: order.id })));

  if (itemsError) {
    return { error: "Não foi possível salvar os itens do pedido." };
  }

  return { orderId: order.id, orderNumber: order.order_number, total: order.total };
}

export interface StartPaymentResult {
  redirectUrl?: string;
  error?: string;
}

/**
 * Pix vai pra nossa página de QR Code (/checkout/pix), que só aceita Pix —
 * o desconto do Pix nunca escapa pra outra forma de pagamento. Cartão e
 * boleto vão pro Checkout Pro (página de pagamento hospedada pelo Mercado
 * Pago), via `init_point` da preferência.
 */
export async function startPayment(orderId: string): Promise<StartPaymentResult> {
  if (!z.string().uuid().safeParse(orderId).success) return { error: "Pedido inválido." };

  const supabase = createAdminClient();
  const { data: order, error: orderError } = await supabase
    .from("orders")
    .select("*, order_items(*)")
    .eq("id", orderId)
    .maybeSingle();

  if (orderError || !order) return { error: "Pedido não encontrado." };
  if (order.payment_status === "pago") return { error: "Este pedido já foi pago." };
  if (order.payment_method === "pix") return { redirectUrl: `/checkout/pix?pedido=${order.id}` };

  const itemizedItems = order.order_items.map((item) => ({
    id: item.id,
    title: item.variation_value ? `${item.product_name} (${item.variation_value})` : item.product_name,
    quantity: item.quantity,
    unit_price: item.unit_price,
    currency_id: "BRL",
  }));

  if (order.shipping_cost > 0) {
    itemizedItems.push({
      id: "frete",
      title: order.shipping_method || "Frete",
      quantity: 1,
      unit_price: order.shipping_cost,
      currency_id: "BRL",
    });
  }

  // O Mercado Pago não aceita item com preço negativo, então não dá pra
  // detalhar um "desconto" linha a linha — com desconto aplicado, manda um
  // item só no valor final, garantindo que o cobrado bate com order.total.
  const items =
    order.discount > 0
      ? [
          {
            id: "pedido",
            title: `Pedido #${order.order_number} — ${storeConfig.name}`,
            quantity: 1,
            unit_price: order.total,
            currency_id: "BRL",
          },
        ]
      : itemizedItems;

  const isProduction = storeConfig.siteUrl.startsWith("https://");

  try {
    const preference = getPreferenceClient();
    const response = await preference.create({
      body: {
        items,
        external_reference: order.id,
        payer: { name: order.customer_name, email: order.email },
        back_urls: {
          success: `${storeConfig.siteUrl}/checkout/sucesso?pedido=${order.order_number}`,
          pending: `${storeConfig.siteUrl}/checkout/pendente?pedido=${order.order_number}`,
          failure: `${storeConfig.siteUrl}/checkout/erro?pedido=${order.order_number}`,
        },
        ...(isProduction ? { auto_return: "approved" as const } : {}),
        notification_url: `${storeConfig.siteUrl}/api/webhooks/mercadopago`,
        statement_descriptor: storeConfig.shortName,
      },
    });

    if (!response.init_point) {
      return { error: "Não foi possível iniciar o pagamento." };
    }

    return { redirectUrl: response.init_point };
  } catch (error) {
    console.error("Erro ao criar preferência no Mercado Pago", error);
    return { error: "Não foi possível iniciar o pagamento. Tente novamente." };
  }
}

const PIX_EXPIRATION_MS = 30 * 60 * 1000;
const PIX_ERROR = "Não foi possível gerar o Pix agora. Tente de novo em instantes ou fale com a loja.";

export interface PixPaymentResult {
  status?: PaymentStatus;
  orderNumber?: number;
  amount?: number;
  discountLabel?: string | null;
  qrCode?: string;
  qrCodeBase64?: string;
  expiresAt?: string;
  error?: string;
}

/** O Mercado Pago espera o horário com fuso explícito (Brasília, sem horário de verão). */
function toMercadoPagoDate(date: Date): string {
  return new Date(date.getTime() - 3 * 60 * 60 * 1000).toISOString().replace("Z", "-03:00");
}

async function loadPixOrder(orderId: string) {
  if (!z.string().uuid().safeParse(orderId).success) return null;
  const { data } = await createAdminClient()
    .from("orders")
    .select("id, order_number, total, discount_label, email, customer_name, cpf, payment_method, payment_status, delivery_status, mercadopago_payment_id")
    .eq("id", orderId)
    .maybeSingle();
  return data;
}

/**
 * Gera (ou reaproveita, se ainda estiver valendo) a cobrança Pix do pedido
 * direto na API de pagamentos do Mercado Pago e devolve o QR Code e o código
 * copia e cola pra mostrar no nosso site. O pagamento leva o id do pedido
 * como external_reference, então o webhook já existente o reconhece.
 */
export async function getOrCreatePixPayment(orderId: string): Promise<PixPaymentResult> {
  const order = await loadPixOrder(orderId);
  if (!order) return { error: "Pedido não encontrado." };
  if (order.payment_method !== "pix") return { error: "Este pedido não foi feito com Pix." };

  const base = { orderNumber: order.order_number, amount: order.total, discountLabel: order.discount_label };
  if (order.payment_status === "pago") return { ...base, status: "pago" };
  if (order.payment_status === "reembolsado") return { error: "Este pedido foi reembolsado." };
  if (order.delivery_status === "cancelado") return { error: "Este pedido foi cancelado." };

  const payments = getPaymentClient();
  const admin = createAdminClient();
  try {
    if (order.mercadopago_payment_id) {
      const existing = await payments.get({ id: order.mercadopago_payment_id });
      if (existing.status === "approved") return { ...base, status: "pago" };
      const data = existing.point_of_interaction?.transaction_data;
      const notExpired = !existing.date_of_expiration || new Date(existing.date_of_expiration) > new Date();
      if (existing.status === "pending" && data?.qr_code && notExpired) {
        // Código ainda valendo: se o pedido tinha ficado como "falhou", volta a esperar o pagamento.
        if (order.payment_status !== "pendente") {
          await admin.from("orders").update({ payment_status: "pendente" }).eq("id", order.id);
        }
        return {
          ...base,
          status: "pendente",
          qrCode: data.qr_code,
          qrCodeBase64: data.qr_code_base64,
          expiresAt: existing.date_of_expiration,
        };
      }
    }

    const [firstName, ...lastNames] = order.customer_name.trim().split(/\s+/);
    const cpf = onlyDigits(order.cpf);
    const payment = await payments.create({
      body: {
        transaction_amount: Number(order.total.toFixed(2)),
        description: `Pedido #${order.order_number} — ${storeConfig.name}`,
        payment_method_id: "pix",
        external_reference: order.id,
        notification_url: `${storeConfig.siteUrl}/api/webhooks/mercadopago`,
        date_of_expiration: toMercadoPagoDate(new Date(Date.now() + PIX_EXPIRATION_MS)),
        payer: {
          email: order.email,
          first_name: firstName,
          ...(lastNames.length ? { last_name: lastNames.join(" ") } : {}),
          ...(cpf.length === 11 ? { identification: { type: "CPF", number: cpf } } : {}),
        },
      },
      // Mesma chave pra mesma tentativa: dois cliques/abas não geram duas cobranças.
      requestOptions: { idempotencyKey: `pix-${order.id}-${order.mercadopago_payment_id ?? "1"}` },
    });

    const data = payment.point_of_interaction?.transaction_data;
    if (!payment.id || !data?.qr_code) {
      console.error("Mercado Pago não devolveu o QR Code do Pix", { paymentId: payment.id, status: payment.status });
      return { error: PIX_ERROR };
    }

    // Código novo = pedido volta a "pendente" (esperando o pagamento). Se ele
    // vencer sem pagar, o Mercado Pago avisa e o status vira "falhou" de novo.
    await admin
      .from("orders")
      .update({ mercadopago_payment_id: String(payment.id), payment_status: "pendente" })
      .eq("id", order.id);

    return {
      ...base,
      status: "pendente",
      qrCode: data.qr_code,
      qrCodeBase64: data.qr_code_base64,
      expiresAt: payment.date_of_expiration,
    };
  } catch (error) {
    console.error("Erro ao gerar Pix no Mercado Pago", error);
    return { error: PIX_ERROR };
  }
}

/**
 * Consultado pela página do Pix a cada poucos segundos. Além do status já
 * gravado pelo webhook, confere direto no Mercado Pago — assim o "pago"
 * aparece na hora mesmo se o webhook atrasar.
 */
export async function getPixPaymentStatus(orderId: string): Promise<PixPaymentResult> {
  const order = await loadPixOrder(orderId);
  if (!order) return { error: "Pedido não encontrado." };

  const base = { orderNumber: order.order_number };
  // Pago ou reembolsado já é definitivo. Pendente e "falhou" são conferidos no
  // Mercado Pago: um Pix pago continua valendo mesmo se o pedido estava "falhou".
  if (
    order.payment_status === "pago" ||
    order.payment_status === "reembolsado" ||
    !order.mercadopago_payment_id
  ) {
    return { ...base, status: order.payment_status };
  }

  try {
    const payment = await getPaymentClient().get({ id: order.mercadopago_payment_id });
    const status = mapMercadoPagoStatus(payment.status ?? "pending");
    if (status !== order.payment_status) {
      await createAdminClient().from("orders").update({ payment_status: status }).eq("id", order.id);
    }
    return { ...base, status };
  } catch (error) {
    console.error("Erro ao consultar Pix no Mercado Pago", error);
    return { ...base, status: order.payment_status };
  }
}
