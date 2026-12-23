// Commonplace Stationery: Cloudflare Worker.
// Pages, styles and images are static assets served by Cloudflare directly.
// This script only handles /api/* requests:
//   GET  /api/square/status  is the Square connection working? (yes/no only)
//   GET  /api/events         spots left for each event in events-config.js
//   POST /api/register       register for an event: a Square checkout link for
//                            paid tickets, or a $0 Square order for free ones
//
// Secret (set in Cloudflare: Workers & Pages > commonplace > Settings >
// Variables and Secrets): SQUARE_ACCESS_TOKEN, the shop's Square production
// access token. It is never sent to the browser.

import { EVENTS, LOCATION_ID, MAX_TICKETS_PER_ORDER, SITE } from "./events-config.js";

const SQUARE_API = "https://connect.squareup.com/v2";
const SQUARE_VERSION = "2025-01-23";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

async function square(env, path) {
  return fetch(SQUARE_API + path, {
    headers: {
      Authorization: `Bearer ${env.SQUARE_ACCESS_TOKEN}`,
      "Square-Version": SQUARE_VERSION,
      Accept: "application/json",
    },
  });
}

// ---------- Event registration ----------

async function sq(env, method, path, body) {
  const res = await fetch(SQUARE_API + path, {
    method,
    headers: {
      Authorization: `Bearer ${env.SQUARE_ACCESS_TOKEN}`,
      "Square-Version": SQUARE_VERSION,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = (data.errors || []).map((e) => e.code).join(",");
    throw new Error(`square_${res.status}${detail ? ":" + detail : ""}`);
  }
  return data;
}

// Spots left = the ticket's IN_STOCK count at the shop.
async function spotsLeft(env, variationIds) {
  const left = {};
  if (!variationIds.length) return left;
  const data = await sq(env, "POST", "/inventory/counts/batch-retrieve", {
    catalog_object_ids: variationIds,
    location_ids: [LOCATION_ID],
    states: ["IN_STOCK"],
  });
  for (const id of variationIds) left[id] = 0;
  for (const c of data.counts || []) left[c.catalog_object_id] = Math.max(0, Math.floor(Number(c.quantity || 0)));
  return left;
}

async function eventsStatus(env) {
  const ids = Object.values(EVENTS).map((e) => e.ticketVariationId).filter(Boolean);
  const left = await spotsLeft(env, ids);
  const out = {};
  for (const [slug, e] of Object.entries(EVENTS)) {
    out[slug] = e.ticketVariationId ? { open: true, spotsLeft: left[e.ticketVariationId] ?? 0 } : { open: false };
  }
  return out;
}

// Find the customer by email, or add them, so the order shows who registered.
async function customerFor(env, name, email) {
  const found = await sq(env, "POST", "/customers/search", {
    limit: 1,
    query: { filter: { email_address: { exact: email } } },
  });
  if (found.customers && found.customers[0]) return found.customers[0].id;
  const [given, ...rest] = name.split(/\s+/);
  const made = await sq(env, "POST", "/customers", {
    idempotency_key: crypto.randomUUID(),
    given_name: given,
    family_name: rest.join(" ") || undefined,
    email_address: email,
    note: "Added by the website when registering for an event.",
  });
  return made.customer.id;
}

// One ticket per person: has this customer already completed an order with this ticket?
async function alreadyRegistered(env, customerId, variationId) {
  let cursor;
  do {
    const page = await sq(env, "POST", "/orders/search", {
      location_ids: [LOCATION_ID],
      limit: 100,
      ...(cursor ? { cursor } : {}),
      query: { filter: { customer_filter: { customer_ids: [customerId] }, state_filter: { states: ["COMPLETED"] } } },
    });
    for (const o of page.orders || []) {
      if ((o.line_items || []).some((li) => li.catalog_object_id === variationId)) return true;
    }
    cursor = page.cursor;
  } while (cursor);
  return false;
}

async function register(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: "bad_request" }, 400);
  }
  if (body.website) return json({ ok: true, registered: true }); // spam trap: a hidden field people never fill in

  const slug = String(body.event || "");
  const e = EVENTS[slug];
  if (!e || !e.ticketVariationId) return json({ ok: false, error: "not_open" }, 400);

  const name = String(body.name || "").trim().slice(0, 100);
  const email = String(body.email || "").trim().toLowerCase().slice(0, 200);
  const qty = parseInt(body.qty, 10);
  const addOn = Boolean(body.addOn && e.addOn && e.addOn.variationId);
  if (!name) return json({ ok: false, error: "name" }, 400);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ ok: false, error: "email" }, 400);
  if (!(qty >= 1 && qty <= MAX_TICKETS_PER_ORDER)) return json({ ok: false, error: "qty" }, 400);

  const left = (await spotsLeft(env, [e.ticketVariationId]))[e.ticketVariationId] ?? 0;
  if (left <= 0) return json({ ok: false, error: "full", spotsLeft: 0 }, 409);
  if (qty > left) return json({ ok: false, error: "not_enough", spotsLeft: left }, 409);

  const customerId = await customerFor(env, name, email);
  if (await alreadyRegistered(env, customerId, e.ticketVariationId)) {
    return json({ ok: false, error: "already_registered" }, 409);
  }
  const lineItems = [{ catalog_object_id: e.ticketVariationId, quantity: String(qty) }];
  if (addOn) lineItems.push({ catalog_object_id: e.addOn.variationId, quantity: String(qty) });
  const total = e.priceCents * qty + (addOn ? e.addOn.priceCents * qty : 0);
  const order = {
    location_id: LOCATION_ID,
    customer_id: customerId,
    reference_id: slug.slice(0, 40),
    source: { name: "commonplacestationery.com" },
    line_items: lineItems,
  };

  if (total > 0) {
    // Paid: send them to Square's checkout. Stock drops when they pay.
    const link = await sq(env, "POST", "/online-checkout/payment-links", {
      idempotency_key: crypto.randomUUID(),
      description: `${e.name} (${e.when})`,
      order,
      checkout_options: {
        redirect_url: `${SITE}/${e.page}?registered=1`,
        ask_for_shipping_address: false,
        allow_tipping: false,
      },
      pre_populated_data: { buyer_email: email },
      payment_note: `${e.name}, ${e.when}: ${name}`.slice(0, 500),
    });
    return json({ ok: true, checkoutUrl: link.payment_link.url });
  }

  // Free: record a $0 order in Square (shows in Orders with their name) and lower the stock.
  const made = await sq(env, "POST", "/orders", { idempotency_key: crypto.randomUUID(), order });
  await sq(env, "POST", `/orders/${made.order.id}/pay`, { idempotency_key: crypto.randomUUID(), payment_ids: [] });
  return json({ ok: true, registered: true });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Is the Square connection set up? Reports only yes/no, never the token or shop data.
    if (url.pathname === "/api/square/status") {
      if (!env.SQUARE_ACCESS_TOKEN) return json({ connected: false, reason: "no_token" });
      try {
        const res = await square(env, "/locations");
        if (!res.ok) return json({ connected: false, reason: `square_${res.status}` });
        const data = await res.json();
        return json({ connected: true, locations: (data.locations || []).length });
      } catch (err) {
        return json({ connected: false, reason: "network" });
      }
    }

    if (url.pathname === "/api/events" && request.method === "GET") {
      if (!env.SQUARE_ACCESS_TOKEN) return json({ ok: false, error: "no_token" }, 503);
      try {
        return json({ ok: true, events: await eventsStatus(env) });
      } catch (err) {
        return json({ ok: false, error: String(err.message || err) }, 502);
      }
    }

    if (url.pathname === "/api/register" && request.method === "POST") {
      if (!env.SQUARE_ACCESS_TOKEN) return json({ ok: false, error: "no_token" }, 503);
      try {
        return await register(request, env);
      } catch (err) {
        return json({ ok: false, error: String(err.message || err) }, 502);
      }
    }

    if (url.pathname.startsWith("/api/")) return json({ error: "not_found" }, 404);

    // Everything else is a normal page or file.
    return env.ASSETS.fetch(request);
  },
};
