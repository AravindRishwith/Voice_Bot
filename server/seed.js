// Seed data for a fresh install. Pure data, shared by the Node server and the
// browser-only build (GitHub Pages).

const now = () => new Date().toISOString();

// ---------------- seed ----------------
function daysAgo(d, h = 10, m = 0) {
  const t = new Date();
  t.setDate(t.getDate() - d);
  t.setHours(h, m, 0, 0);
  return t.toISOString();
}

export function seed() {
  const orders = [
    { id: "48213", status: "out_for_delivery", items: ["Aura Wireless Headphones"], carrier: "UPS", eta: "today by 8 PM", lastScan: "Left the local depot at 7:42 AM", total: 149.0, placed: "Nov 18" },
    { id: "51907", status: "delayed", items: ["Halo Smart Lamp", "USB-C Cable (2m)"], carrier: "FedEx", eta: "Nov 26 (was Nov 23)", lastScan: "Weather hold at the Memphis hub", total: 84.5, placed: "Nov 15" },
    { id: "39420", status: "delivered", items: ["Pulse Fitness Band"], carrier: "USPS", eta: "Delivered Nov 12", lastScan: "Left at front door, Nov 12, 2:10 PM", total: 59.99, placed: "Nov 8" },
    { id: "60012", status: "processing", items: ["Nova Desk Speaker"], carrier: "Not assigned yet", eta: "Ships within 24 hours", lastScan: "Order confirmed, being packed", total: 199.0, placed: "Nov 21" },
    { id: "55120", status: "shipped", items: ["Echo Charging Dock"], carrier: "DHL", eta: "Nov 25", lastScan: "In transit, Louisville KY", total: 39.0, placed: "Nov 19" },
  ];

  const kb = [
    { id: "kb-reset", title: "Reset your password", keywords: ["password", "reset", "login", "log in", "sign in", "locked"], body: "Tap 'Forgot password' on the sign-in screen. We'll email a link that's valid for 30 minutes." },
    { id: "kb-returns", title: "Returns & refunds policy", keywords: ["return", "refund", "money back", "exchange"], body: "Return most items within 30 days of delivery. Refunds land on the original payment method in 3–5 business days." },
    { id: "kb-shipping", title: "Shipping times", keywords: ["shipping", "delivery", "how long", "arrive", "ship"], body: "Standard shipping takes 3–5 business days. Plus members get free 2-day shipping." },
    { id: "kb-plan", title: "Change or cancel your plan", keywords: ["plan", "cancel", "upgrade", "downgrade", "subscription", "membership"], body: "Manage your plan under Account → Membership. Changes apply at your next renewal date." },
    { id: "kb-2fa", title: "Turn on two-factor sign-in", keywords: ["2fa", "two factor", "security", "verification", "hacked"], body: "Go to Account → Security and turn on two-factor sign-in with an authenticator app or SMS." },
    { id: "kb-warranty", title: "Warranty coverage", keywords: ["warranty", "broken", "defect", "not working", "stopped working", "repair"], body: "All Lumen devices carry a 1-year limited warranty. Plus members get 2 years." },
    { id: "kb-tracking", title: "Track your order status", keywords: ["track", "tracking", "where is my order", "status", "where's my order", "where is my package", "delivery status", "shipment status", "order status"], body: "Track your order on the Orders page: enter your 5-digit order number and we'll show the live status, carrier, and estimated arrival. You'll also get a tracking link by email as soon as it ships." },
    { id: "kb-shipping-delivery", title: "Shipping & delivery times", keywords: ["how long", "shipping time", "delivery time", "when will it arrive", "arrival", "how many days", "express", "next day", "expedited", "free shipping"], body: "Standard shipping takes 3–5 business days. Plus members get free 2-day shipping, and express options arrive in 1–2 business days. Orders ship within 24 hours of confirmation." },
    { id: "kb-returns-refund", title: "Return & refund policy", keywords: ["return", "refund", "money back", "exchange", "send it back", "return policy", "refund policy", "how to return", "refund status"], body: "Return most items within 30 days of delivery for a full refund. Refunds land on the original payment method in 3–5 business days. Free return labels are included for Plus members." },
    { id: "kb-damaged-wrong", title: "Damaged or wrong item received", keywords: ["damaged", "wrong item", "broken", "defective", "missing item", "wrong product", "arrived damaged", "wrong size", "incorrect"], body: "If your order arrived damaged, incorrect, or incomplete, contact us within 48 hours with photos. We'll ship a replacement immediately or issue a full refund — no need to return the original." },
    { id: "kb-cancellation", title: "Cancel or modify your order", keywords: ["cancel order", "cancel my order", "modify order", "change order", "edit order", "stop order", "cancel", "update order"], body: "You can cancel or modify an order within 1 hour of placing it. Go to Orders → select your order → Cancel or Edit. After that window, the order is locked for processing and a return is needed once delivered." },
    { id: "kb-payment", title: "Payment methods & failed transactions", keywords: ["payment", "payment failed", "card declined", "transaction failed", "credit card", "debit card", "paypal", "apple pay", "google pay", "payment method", "billing"], body: "We accept Visa, MasterCard, American Express, PayPal, Apple Pay, and Google Pay. If a payment fails, check your card details and billing address, then retry. You won't be charged again for a failed transaction." },
    { id: "kb-promotions", title: "Promo codes & discounts", keywords: ["promo", "promo code", "discount", "coupon", "voucher", "sale", "code not working", "promotion"], body: "Enter your promo code at checkout in the Discount field. One code per order; codes can't be combined. If a code isn't applying, check the expiry date and minimum spend, or contact us for help." },
    { id: "kb-international", title: "International shipping", keywords: ["international", "worldwide", "overseas", "global shipping", "customs", "duties", "international delivery", "ship to country"], body: "We ship to over 40 countries. International delivery takes 7–14 business days and may include customs duties charged by your local authority. Duties are the customer's responsibility." },
  ].map((a) => ({ ...a, updatedAt: daysAgo(10) }));

  // Sample history so the dashboard isn't empty on day one (flagged sample: true).
  const samples = [
    { d: 6, h: 9, mood: "happy", rating: "up", tools: ["lookup_order"], u: "Where's my order 48213?", a: "Great news! It's out for delivery with UPS and should arrive today by 8 PM." },
    { d: 6, h: 14, mood: "empathetic", rating: "up", tools: ["lookup_order", "create_support_ticket"], esc: true, u: "My lamp order is late again, this is ridiculous.", a: "I'm really sorry. It's on a weather hold, so I've flagged it for a specialist who'll reply within 4 hours." },
    { d: 5, h: 11, mood: "calm", rating: null, tools: ["search_help_center"], u: "How do I reset my password?", a: "Tap 'Forgot password' on the sign-in screen and we'll email you a link that's good for 30 minutes." },
    { d: 5, h: 16, mood: "happy", rating: "up", tools: ["check_refund_eligibility"], u: "Can I return my fitness band?", a: "Yes! It qualifies for a full refund of $59.99 if you send it back by December 12." },
    { d: 4, h: 10, mood: "focused", rating: null, tools: ["get_account_overview"], u: "What plan am I on?", a: "You're on Lumen Plus at $12 a month, renewing December 3." },
    { d: 3, h: 13, mood: "apologetic", rating: "down", tools: ["lookup_order"], u: "Order 77777 please", a: "Hmm, I can't find that order. Could you double-check the number?" },
    { d: 3, h: 15, mood: "warm", rating: "up", tools: ["schedule_callback"], u: "Can someone call me tomorrow morning?", a: "Done. A specialist will call the number on file tomorrow morning." },
    { d: 2, h: 9, mood: "empathetic", rating: "up", tools: ["create_support_ticket"], esc: true, u: "I need to talk to a real person.", a: "Totally fair. I've opened a ticket and a specialist will get back to you within 24 hours." },
    { d: 1, h: 12, mood: "calm", rating: null, tools: ["search_help_center"], u: "Is my speaker under warranty?", a: "All Lumen devices have a 1-year warranty, and Plus members get 2 years." },
    { d: 1, h: 17, mood: "happy", rating: "up", tools: ["lookup_order"], u: "Has 60012 shipped?", a: "It's being packed right now and ships within 24 hours." },
    { d: 0, h: 9, mood: "warm", rating: null, tools: [], u: "Hi there!", a: "Hey! I'm Aria from Lumen. What can I help you with today?" },
  ];

  const conversations = samples.map((s, i) => {
    const start = daysAgo(s.d, s.h, 5 + i);
    return {
      id: `conv-sample-${i + 1}`,
      sample: true,
      startedAt: start,
      updatedAt: start,
      status: s.esc ? "escalated" : s.d > 0 ? "resolved" : "active",
      rating: s.rating,
      messages: [
        { role: "user", text: s.u, at: start },
        { role: "assistant", text: s.a, mood: s.mood, tools: s.tools, at: start },
      ],
    };
  });

  return {
    schemaVersion: 1,
    settings: {
      assistantName: "Aria",
      companyName: "Lumen",
      greeting: "I'm Aria from Lumen. What can I help you with today?",
      fallbackMessage: "I couldn't find an exact answer. Would you like to raise a ticket?",
      botEnabled: true,
      offlineMessage: "Our assistant is taking a short break. Please leave a message and a specialist will get back to you soon.",
      defaultVoiceRate: 1,
      updatedAt: now(),
    },
    customer: { name: "Alex", plan: "Lumen Plus", price: "$12/month", renews: "December 3", memberSince: "2023", loyaltyPoints: 2480 },
    orders,
    kb,
    tickets: [
      { id: "LUM-7302", sample: true, summary: "Lamp order 51907 delayed twice, customer frustrated", category: "order", priority: "high", status: "open", conversationId: "conv-sample-2", createdAt: daysAgo(6, 14, 7), notes: [] },
      { id: "LUM-7309", sample: true, summary: "Customer asked for a human agent", category: "other", priority: "normal", status: "in_progress", conversationId: "conv-sample-8", createdAt: daysAgo(2, 9, 12), notes: [{ at: daysAgo(1, 10), text: "Emailed customer, awaiting reply." }] },
    ],
    callbacks: [
      { id: "cb-sample-1", sample: true, timeWindow: "tomorrow morning", topic: "Follow-up with Lumen Care", status: "scheduled", conversationId: "conv-sample-7", createdAt: daysAgo(3, 15, 11) },
    ],
    conversations,
  };
}
