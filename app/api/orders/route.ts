import { NextResponse, after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { supabaseServer } from '@/lib/supabase/server';
import { sendOrderConfirmationEmail, sendAdminOrderNotification } from '@/lib/email';
import { createClient } from "@supabase/supabase-js";
import { DELIVERY_RATES } from "@/lib/delivery-rates";
import { normalizePromoCode } from "@/lib/utils";

// Force dynamic rendering
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key);
}

// GET /api/orders - Fetch orders (admin sees all, users see their own)
export async function GET() {
  try {
    const supabase = await supabaseServer();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single();

    let query = supabase
      .from('orders')
      .select('*, order_items(*), deliveries(*)');

    if (!profile || (profile.role !== 'admin' && profile.role !== 'staff')) {
      query = query.eq('user_id', user.id);
    }

    const { data, error } = await query.order('created_at', { ascending: false });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ orders: data });
  } catch {
    return NextResponse.json(
      { error: 'Failed to fetch orders' },
      { status: 500 }
    );
  }
}

// POST /api/orders - Create new order (guest checkout supported)
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const {
      customer_name,
      customer_email,
      customer_phone,
      city,
      address,
      landmark,
      order_note,
      items,
      promo_code,
    } = body;

    // Validate required fields
    if (!customer_name || !customer_phone || !city || !address || !items || items.length === 0) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400 }
      );
    }

    // Validate items structure — only accept productId, quantity, size, color from client
    const itemInputs: { productId: string; quantity: number; size?: string; color?: string }[] = [];
    for (const item of items) {
      if (!item.productId || typeof item.quantity !== 'number' || item.quantity < 1) {
        return NextResponse.json({ error: "Invalid item in cart" }, { status: 400 });
      }
      itemInputs.push({
        productId: item.productId,
        quantity: Math.floor(item.quantity),
        size: item.size || undefined,
        color: item.color || undefined,
      });
    }

    const supabaseAdmin = getSupabaseAdmin();
    if (!supabaseAdmin) {
      return NextResponse.json({ error: "Server configuration error" }, { status: 500 });
    }

    // Fetch authoritative product data from the database
    const productIds = [...new Set(itemInputs.map(i => i.productId))];
    const { data: products, error: productsError } = await supabaseAdmin
      .from("products")
      .select("id, name, slug, base_price, free_delivery, has_sizes, is_active")
      .in("id", productIds);

    if (productsError || !products) {
      return NextResponse.json({ error: "Failed to verify products" }, { status: 500 });
    }

    const productMap = new Map(products.map(p => [p.id, p]));

    // Verify all products exist and are active
    for (const input of itemInputs) {
      const product = productMap.get(input.productId);
      if (!product) {
        return NextResponse.json({ error: `Product not found: ${input.productId}` }, { status: 400 });
      }
      if (!product.is_active) {
        return NextResponse.json({ error: `Product is no longer available: ${product.name}` }, { status: 400 });
      }
      // Sized products need a size; other products must not carry one (stock lives elsewhere)
      if (product.has_sizes && !input.size) {
        return NextResponse.json({ error: `Please choose a size for ${product.name}` }, { status: 400 });
      }
      if (!product.has_sizes) input.size = undefined;
    }

    // Compute subtotal using server-side prices
    let subtotal = 0;
    const resolvedItems: {
      productId: string;
      name: string;
      quantity: number;
      unit_price: number;
      size?: string;
      color?: string;
      image_url?: string;
    }[] = [];

    for (const input of itemInputs) {
      const product = productMap.get(input.productId)!;
      const unit_price = Number(product.base_price as number);
      subtotal += unit_price * input.quantity;
      resolvedItems.push({
        productId: input.productId,
        name: product.name as string,
        quantity: input.quantity,
        unit_price,
        size: input.size,
        color: input.color,
        image_url: items.find((i: { productId: string }) => i.productId === input.productId)?.image_url || null,
      });
    }

    // Compute delivery charge server-side from city rate
    const allFreeDelivery = resolvedItems.every(
      i => productMap.get(i.productId)?.free_delivery === true
    );
    let delivery_charge = 0;
    if (!allFreeDelivery) {
      const rate = DELIVERY_RATES.find(
        r => r.city.toUpperCase() === String(city).toUpperCase()
      );
      delivery_charge = rate?.rate ?? 150;
    }

    // Validate and compute promo discount server-side
    let promo_discount = 0;
    let validated_promo_code: string | null = null;
    let validated_promo_id: string | null = null;
    const normalizedPromo = normalizePromoCode(promo_code);
    if (normalizedPromo) {
      // Exact match only: wildcards must not match codes the customer doesn't know
      const { data: promo } = await supabaseAdmin
        .from("promo_codes")
        .select("*")
        .eq("code", normalizedPromo)
        .maybeSingle();

      if (
        promo &&
        promo.is_active &&
        (!promo.starts_at || new Date(promo.starts_at) <= new Date()) &&
        (!promo.expires_at || new Date(promo.expires_at) >= new Date()) &&
        (promo.usage_limit === null || promo.used_count < promo.usage_limit) &&
        (!promo.min_order_amount || subtotal >= promo.min_order_amount)
      ) {
        if (promo.discount_type === "percentage") {
          promo_discount = subtotal * (promo.discount_value / 100);
          if (promo.max_discount_amount && promo_discount > promo.max_discount_amount) {
            promo_discount = promo.max_discount_amount;
          }
        } else {
          promo_discount = Math.min(promo.discount_value, subtotal);
        }
        promo_discount = Math.round(promo_discount * 100) / 100;
        validated_promo_code = promo.code;
        validated_promo_id = promo.id;
      }
    }

    const total = subtotal - promo_discount + delivery_charge;

    const shipping_address = landmark
      ? `${address}, ${landmark}, ${city}`
      : `${address}, ${city}`;

    // Reserve stock for every item in one transaction (fails if any item is short)
    const stockItems = resolvedItems.map(item => ({
      product_id: item.productId,
      size: item.size ?? null,
      quantity: item.quantity,
    }));
    const { error: stockError } = await supabaseAdmin.rpc("reserve_stock", { p_items: stockItems });
    if (stockError) {
      const match = stockError.message.match(/OUT_OF_STOCK:([^:]+):(.*)/);
      if (match) {
        const name = productMap.get(match[1])?.name ?? "An item";
        const size = match[2] ? ` (size ${match[2]})` : "";
        return NextResponse.json(
          { error: `${name}${size} doesn't have enough stock left. Please update your cart.` },
          { status: 409 }
        );
      }
      console.error("Stock reservation error:", stockError);
      return NextResponse.json({ error: "Failed to create order" }, { status: 500 });
    }
    const releaseStock = () => supabaseAdmin.rpc("release_stock", { p_items: stockItems });

    // Sequential order number from a database sequence (no duplicates under load)
    const { data: orderNumber, error: numberError } = await supabaseAdmin.rpc("next_order_number");
    if (numberError || !orderNumber) {
      console.error("Order number error:", numberError);
      await releaseStock();
      return NextResponse.json({ error: "Failed to create order" }, { status: 500 });
    }

    const orderNotes = validated_promo_code
      ? `${order_note ? order_note + ' | ' : ''}Promo: ${validated_promo_code}`
      : order_note;

    // Create order with server-computed totals
    const { data: order, error: orderError } = await supabaseAdmin
      .from("orders")
      .insert({
        order_number: orderNumber,
        customer_name,
        customer_email: customer_email || null,
        customer_phone,
        city,
        shipping_address,
        notes: orderNotes,
        prepaid_amount: 0,
        cod_amount: total,
        payment_status: 'unpaid',
        status: 'pending',
        subtotal,
        shipping_fee: delivery_charge,
        discount_amount: promo_discount,
        total,
      })
      .select()
      .single();

    if (orderError) {
      console.error("Order creation error:", orderError);
      await releaseStock();
      return NextResponse.json(
        { error: "Failed to create order" },
        { status: 500 }
      );
    }

    // Create order items with server-fetched prices
    const orderItems = resolvedItems.map(item => ({
      order_id: order.id,
      product_id: item.productId,
      product_name: item.name,
      size: item.size || null,
      unit_price: item.unit_price,
      quantity: item.quantity,
      total_price: item.unit_price * item.quantity,
    }));

    const { error: itemsError } = await supabaseAdmin
      .from("order_items")
      .insert(orderItems);

    if (itemsError) {
      console.error("Order items creation error:", itemsError);
      await supabaseAdmin.from("orders").delete().eq("id", order.id);
      await releaseStock();
      return NextResponse.json(
        { error: "Failed to create order items" },
        { status: 500 }
      );
    }

    // Increment promo code usage if one was validated
    if (validated_promo_id && promo_discount > 0) {
      try {
        for (let attempt = 0; attempt < 3; attempt++) {
          const { data: currentPromo } = await supabaseAdmin
            .from('promo_codes')
            .select('used_count')
            .eq('id', validated_promo_id)
            .single();
          if (!currentPromo) break;
          // Only succeeds if nobody else incremented in between
          const { data: updated } = await supabaseAdmin
            .from('promo_codes')
            .update({ used_count: currentPromo.used_count + 1 })
            .eq('id', validated_promo_id)
            .eq('used_count', currentPromo.used_count)
            .select('id');
          if (updated && updated.length > 0) break;
        }
      } catch (promoError) {
        console.error("Failed to increment promo code usage:", promoError);
      }
    }

    // Stock changed: refresh the cached pages of the products in this order
    for (const product of products) {
      if (product.slug) revalidatePath(`/products/${product.slug}`);
    }

    // Emails go out after the response is sent, so the customer isn't kept waiting
    after(async () => {
      if (customer_email) {
        try {
          await sendOrderConfirmationEmail({
            orderNumber: order.order_number,
            customerName: customer_name,
            customerEmail: customer_email,
            customerPhone: customer_phone,
            city,
            address,
            landmark,
            orderNote: order_note,
            items: resolvedItems.map(item => ({
              name: item.name,
              price: item.unit_price,
              quantity: item.quantity,
              size: item.size || null,
              image_url: item.image_url || null,
            })),
            subtotal,
            deliveryCharge: delivery_charge,
            discount: promo_discount,
            promoCode: validated_promo_code,
            total,
            createdAt: order.created_at,
          });
        } catch (emailError) {
          console.error("Failed to send order confirmation email:", emailError);
        }
      }

      // Tell the shop owner about the new order
      await sendAdminOrderNotification({
        orderNumber: order.order_number,
        customerName: customer_name,
        customerPhone: customer_phone,
        customerEmail: customer_email || null,
        shippingAddress: shipping_address,
        city,
        items: resolvedItems.map(item => ({
          product_name: item.name,
          quantity: item.quantity,
          unit_price: item.unit_price,
          size: item.size || null,
        })),
        subtotal,
        shippingFee: delivery_charge,
        discountAmount: promo_discount,
        total,
        notes: orderNotes || null,
        createdAt: new Date(order.created_at).toLocaleString("en-NP", { timeZone: "Asia/Kathmandu" }),
      });
    });

    return NextResponse.json({
      success: true,
      order: {
        id: order.id,
        order_number: order.order_number,
        total: order.total,
      },
    });
  } catch (error) {
    console.error("Order creation error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
