const express = require("express");
const crypto = require("crypto");
const axios = require("axios");

const app = express();

// ============================================================
// CONFIG — Fill these in with your real values
// ============================================================
const CONFIG = {
  WHATSAPP_NUMBER: "+201113014307",   // Your WhatsApp number
  CALLMEBOT_APIKEY: "YOUR_API_KEY",   // From Step 1
  SHOPIFY_SECRET: "YOUR_WEBHOOK_SECRET", // From Step 5
  PORT: process.env.PORT || 3000,
};
// ============================================================

// Parse raw body for webhook verification
app.use(express.json({
  verify: (req, res, buf) => { req.rawBody = buf; }
}));

// Health check
app.get("/", (req, res) => {
  res.send("✅ Elshemy WhatsApp Bot is running!");
});

// Shopify Webhook Endpoint
app.post("/webhook/orders", async (req, res) => {
  try {
    // 1. Verify the request is really from Shopify
    const hmac = req.headers["x-shopify-hmac-sha256"];
    const verified = verifyShopifyWebhook(req.rawBody, hmac, CONFIG.SHOPIFY_SECRET);
    if (!verified) {
      console.log("❌ Invalid webhook signature");
      return res.status(401).send("Unauthorized");
    }

    const order = req.body;

    // 2. Only process Cash on Delivery orders
    const isCOD = order.payment_gateway === "cash_on_delivery" 
               || order.payment_gateway === "cod"
               || order.gateway === "cash_on_delivery"
               || (order.payment_gateway || "").toLowerCase().includes("cash");

    if (!isCOD) {
      console.log(`⏭️ Skipping order #${order.order_number} — not COD`);
      return res.status(200).send("Not COD, skipped");
    }

    // 3. Build the WhatsApp message
    const message = buildOrderMessage(order);

    // 4. Send WhatsApp notification
    await sendWhatsApp(message);

    console.log(`✅ WhatsApp sent for order #${order.order_number}`);
    res.status(200).send("OK");

  } catch (err) {
    console.error("Error:", err.message);
    res.status(500).send("Server Error");
  }
});

// ─── Helper: Verify Shopify Webhook Signature ───────────────
function verifyShopifyWebhook(rawBody, hmacHeader, secret) {
  if (!hmacHeader) return false;
  const hash = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("base64");
  return hash === hmacHeader;
}

// ─── Helper: Build WhatsApp Message ─────────────────────────
function buildOrderMessage(order) {
  const customer = order.billing_address || order.shipping_address || {};
  const name = order.customer
    ? `${order.customer.first_name} ${order.customer.last_name}`
    : customer.name || "Unknown";

  const phone = customer.phone || order.customer?.phone || "No phone";

  const address = [
    customer.address1,
    customer.city,
    customer.province,
    customer.country,
  ].filter(Boolean).join(", ");

  const items = (order.line_items || [])
    .map(i => `  • ${i.name} x${i.quantity} — ${i.price} EGP`)
    .join("\n");

  const total = order.total_price;
  const orderNum = order.order_number;
  const orderDate = new Date(order.created_at).toLocaleString("ar-EG", {
    timeZone: "Africa/Cairo",
  });

  return (
    `🛒 *طلب جديد - متجر Elshemy*\n` +
    `━━━━━━━━━━━━━━━━━━\n` +
    `📦 رقم الطلب: #${orderNum}\n` +
    `📅 التاريخ: ${orderDate}\n\n` +
    `👤 العميل: ${name}\n` +
    `📞 الهاتف: ${phone}\n` +
    `📍 العنوان: ${address}\n\n` +
    `🛍️ *المنتجات:*\n${items}\n\n` +
    `💰 *الإجمالي: ${total} EGP*\n` +
    `💵 الدفع: كاش عند الاستلام\n` +
    `━━━━━━━━━━━━━━━━━━\n` +
    `✅ رد YES للتأكيد | ❌ رد NO للإلغاء`
  );
}

// ─── Helper: Send WhatsApp via CallMeBot ────────────────────
async function sendWhatsApp(message) {
  const encoded = encodeURIComponent(message);
  const url = `https://api.callmebot.com/whatsapp.php?phone=${CONFIG.WHATSAPP_NUMBER}&text=${encoded}&apikey=${CONFIG.CALLMEBOT_APIKEY}`;
  const response = await axios.get(url);
  console.log("CallMeBot response:", response.data);
}

// ─── Start Server ────────────────────────────────────────────
app.listen(CONFIG.PORT, () => {
  console.log(`🚀 Server running on port ${CONFIG.PORT}`);
});
