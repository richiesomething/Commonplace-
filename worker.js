// Commonplace Stationery: Cloudflare Worker.
// Pages, styles and images are static assets served by Cloudflare directly.
// This script only handles /api/* requests:
//   GET  /api/square/status  is the Square connection working? (yes/no only)
//   GET  /api/events         spots left for each event in events-config.js
//   POST /api/register       register for an event: a Square checkout link for
//                            paid tickets, or a $0 Square order for free ones
//   POST /api/waitlist       join a sold-out event's waitlist (a Square customer group)
//   GET  /api/guests         who registered / is waitlisted for each event; needs the
//                            X-Guest-Password header to match the GUEST_LIST_PASSWORD secret
//
// Secret (set in Cloudflare: Workers & Pages > commonplace > Settings >
// Variables and Secrets): SQUARE_ACCESS_TOKEN, the shop's Square production
// access token. It is never sent to the browser.

import { EVENTS, LOCATION_ID, MAX_TICKETS_PER_ORDER, REGISTRATION_OPEN, SITE } from "./events-config.js";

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

// Test mode: the owner can try the whole sign-up flow before registration opens.
// Pages send the key as X-Test-Key; it must match the GUEST_LIST_PASSWORD secret.
function isTester(request, env) {
  const key = request.headers.get("X-Test-Key") || "";
  return Boolean(env.GUEST_LIST_PASSWORD && key && sameSecret(key, env.GUEST_LIST_PASSWORD));
}
const registrationOpen = (request, env) => REGISTRATION_OPEN || isTester(request, env);

async function eventsStatus(env, open) {
  const ids = Object.values(EVENTS).map((e) => e.ticketVariationId).filter(Boolean);
  const left = await spotsLeft(env, ids);
  const out = {};
  for (const [slug, e] of Object.entries(EVENTS)) {
    const over = e.ends && Date.now() > Date.parse(e.ends);
    out[slug] = over ? { open: false, over: true }
      : !open ? { open: false, soon: true }
      : e.ticketVariationId ? { open: true, spotsLeft: left[e.ticketVariationId] ?? 0 } : { open: false };
  }
  return out;
}

// Find the customer by email, or add them, so the order shows who registered.
// US phone numbers as +1XXXXXXXXXX; anything else is left off (it's optional).
function cleanPhone(raw) {
  const d = String(raw || "").replace(/\D/g, "");
  if (d.length === 10) return "+1" + d;
  if (d.length === 11 && d[0] === "1") return "+" + d;
  return "";
}

async function customerFor(env, name, email, phone) {
  const found = await sq(env, "POST", "/customers/search", {
    limit: 1,
    query: { filter: { email_address: { exact: email } } },
  });
  const existing = found.customers && found.customers[0];
  if (existing) {
    if (phone && !existing.phone_number) {
      // Add the phone number they gave; a refusal from Square is not worth failing the sign-up.
      await sq(env, "PUT", `/customers/${existing.id}`, { phone_number: phone, version: existing.version }).catch(() => {});
    }
    return { id: existing.id, phone };
  }
  const [given, ...rest] = name.split(/\s+/);
  const base = {
    given_name: given,
    family_name: rest.join(" ") || undefined,
    email_address: email,
    note: "Added by the website when registering for an event.",
  };
  try {
    const made = await sq(env, "POST", "/customers", { idempotency_key: crypto.randomUUID(), ...base, ...(phone ? { phone_number: phone } : {}) });
    return { id: made.customer.id, phone };
  } catch (err) {
    if (!phone) throw err;
    const made = await sq(env, "POST", "/customers", { idempotency_key: crypto.randomUUID(), ...base }); // try again without the phone
    return { id: made.customer.id, phone: "" }; // Square didn't accept the number, so don't use it elsewhere
  }
}

// One ticket per person: has this customer already completed an order with this ticket?
// A sign-up counts once it's paid: orders paid through Square's online checkout
// stay OPEN (paid, not yet picked up); $0 orders are COMPLETED. Refunds are
// handled in paidSignups (Square records them as separate return orders).
const SIGNUP_STATES = ["OPEN", "COMPLETED"];
function isPaidSignup(o) {
  const total = (o.total_money && o.total_money.amount) || 0;
  const refunded = (o.refunded_money && o.refunded_money.amount) || 0;
  const paid = total === 0 || (o.tenders || []).length > 0;
  return paid && !(total > 0 && refunded >= total);
}

// Every paid event sign-up since ticket sales began, with refunded tickets taken
// out. Square records a refund as a separate return order that points back at
// the original (returns[].source_order_id), so returns are subtracted here.
async function paidSignups(env) {
  const ticketIds = new Set(Object.values(EVENTS).map((e) => e.ticketVariationId).filter(Boolean));
  const orders = [];
  const returned = {}; // "orderId|variationId" -> quantity returned
  let cursor;
  do {
    const page = await sq(env, "POST", "/orders/search", {
      location_ids: [LOCATION_ID],
      limit: 500,
      ...(cursor ? { cursor } : {}),
      query: {
        filter: {
          state_filter: { states: SIGNUP_STATES },
          date_time_filter: { created_at: { start_at: "2026-12-20T00:00:00Z" } },
        },
        sort: { sort_field: "CREATED_AT", sort_order: "ASC" },
      },
    });
    for (const o of page.orders || []) {
      for (const r of o.returns || []) {
        for (const li of r.return_line_items || []) {
          const k = `${r.source_order_id}|${li.catalog_object_id}`;
          returned[k] = (returned[k] || 0) + Number(li.quantity || 0);
        }
      }
      if (isPaidSignup(o) && !TEST_ORDER_IDS.has(o.id)) orders.push(o);
    }
    cursor = page.cursor;
  } while (cursor);
  const out = [];
  for (const o of orders) {
    for (const li of o.line_items || []) {
      if (!ticketIds.has(li.catalog_object_id)) continue;
      const left = Number(li.quantity || 0) - (returned[`${o.id}|${li.catalog_object_id}`] || 0);
      if (left > 0) out.push({ order: o, variationId: li.catalog_object_id });
    }
  }
  return out;
}

async function alreadyRegistered(env, customerId, variationId) {
  return (await paidSignups(env)).some((s) => s.order.customer_id === customerId && s.variationId === variationId);
}

async function register(request, env) {
  if (!registrationOpen(request, env)) return json({ ok: false, error: "not_open" }, 400);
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
  if (e.ends && Date.now() > Date.parse(e.ends)) return json({ ok: false, error: "event_over" }, 400);

  const name = String(body.name || "").trim().slice(0, 100);
  const email = String(body.email || "").trim().toLowerCase().slice(0, 200);
  const phone = cleanPhone(body.phone);
  const qty = parseInt(body.qty, 10);
  const addOn = Boolean(body.addOn && e.addOn && e.addOn.variationId);
  if (!name) return json({ ok: false, error: "name" }, 400);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ ok: false, error: "email" }, 400);
  if (!(qty >= 1 && qty <= MAX_TICKETS_PER_ORDER)) return json({ ok: false, error: "qty" }, 400);

  const left = (await spotsLeft(env, [e.ticketVariationId]))[e.ticketVariationId] ?? 0;
  if (left <= 0) return json({ ok: false, error: "full", spotsLeft: 0 }, 409);
  if (qty > left) return json({ ok: false, error: "not_enough", spotsLeft: left }, 409);

  const who = await customerFor(env, name, email, phone);
  const customerId = who.id;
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
      pre_populated_data: { buyer_email: email, ...(who.phone ? { buyer_phone_number: who.phone } : {}) },
      payment_note: `${e.name}, ${e.when}: ${name}`.slice(0, 500),
    });
    return json({ ok: true, checkoutUrl: link.payment_link.url });
  }

  // Free: record a $0 order in Square (shows in Orders with their name) and lower the stock.
  const made = await sq(env, "POST", "/orders", { idempotency_key: crypto.randomUUID(), order });
  await sq(env, "POST", `/orders/${made.order.id}/pay`, { idempotency_key: crypto.randomUUID(), payment_ids: [] });
  return json({ ok: true, registered: true });
}

// ---------- Waitlist and guest list ----------

// The customer used to test registration before launch; left out of guest lists.
const TEST_EMAIL = "website-test@commonplacestationery.com";
// The free test registration from Dec 2026 (its customer was later deleted).
const TEST_ORDER_IDS = new Set(["3unLEyMvqCvIEmqNXM4DxjNLJrYZY"]);

const waitlistName = (e) => `Waitlist: ${e.name} (${e.when})`.slice(0, 100);

// The Square customer group that holds an event's waitlist (made the first time it's needed).
async function waitlistGroup(env, e, create) {
  const name = waitlistName(e);
  let cursor;
  do {
    const page = await sq(env, "GET", `/customers/groups${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
    const found = (page.groups || []).find((g) => g.name === name);
    if (found) return found.id;
    cursor = page.cursor;
  } while (cursor);
  if (!create) return null;
  const made = await sq(env, "POST", "/customers/groups", { idempotency_key: crypto.randomUUID(), group: { name } });
  return made.group.id;
}

async function joinWaitlist(request, env) {
  if (!registrationOpen(request, env)) return json({ ok: false, error: "not_open" }, 400);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: "bad_request" }, 400);
  }
  if (body.website) return json({ ok: true }); // spam trap
  const slug = String(body.event || "");
  const e = EVENTS[slug];
  if (!e || !e.ticketVariationId) return json({ ok: false, error: "not_open" }, 400);
  if (e.ends && Date.now() > Date.parse(e.ends)) return json({ ok: false, error: "event_over" }, 400);
  const name = String(body.name || "").trim().slice(0, 100);
  const email = String(body.email || "").trim().toLowerCase().slice(0, 200);
  if (!name) return json({ ok: false, error: "name" }, 400);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ ok: false, error: "email" }, 400);
  const left = (await spotsLeft(env, [e.ticketVariationId]))[e.ticketVariationId] ?? 0;
  if (left > 0) return json({ ok: false, error: "has_spots", spotsLeft: left }, 409);
  const customerId = (await customerFor(env, name, email, cleanPhone(body.phone))).id;
  const groupId = await waitlistGroup(env, e, true);
  await sq(env, "PUT", `/customers/${customerId}/groups/${groupId}`);
  return json({ ok: true });
}

function sameSecret(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function guestList(request, env) {
  if (!env.GUEST_LIST_PASSWORD) return json({ ok: false, error: "not_set_up" }, 503);
  if (!sameSecret(request.headers.get("X-Guest-Password") || "", env.GUEST_LIST_PASSWORD)) {
    return json({ ok: false, error: "wrong_password" }, 401);
  }
  const events = Object.entries(EVENTS).filter(([, e]) => e.ticketVariationId);
  const byVariation = Object.fromEntries(events.map(([slug, e]) => [e.ticketVariationId, slug]));
  const guests = Object.fromEntries(events.map(([slug]) => [slug, []]));

  for (const { order: o, variationId } of await paidSignups(env)) {
    const slug = byVariation[variationId];
    if (!slug) continue;
    const e = EVENTS[slug];
    guests[slug].push({
      orderId: o.id,
      customerId: o.customer_id || "",
      registeredAt: o.created_at,
      addOn: Boolean(e.addOn && (o.line_items || []).some((x) => x.catalog_object_id === e.addOn.variationId)),
      paid: (o.total_money && o.total_money.amount) || 0,
    });
  }

  // Names and emails from Square Customers.
  const ids = [...new Set(Object.values(guests).flat().map((g) => g.customerId).filter(Boolean))];
  const people = {};
  for (let i = 0; i < ids.length; i += 100) {
    const data = await sq(env, "POST", "/customers/bulk-retrieve", { customer_ids: ids.slice(i, i + 100) });
    for (const [id, r] of Object.entries(data.responses || {})) if (r.customer) people[id] = r.customer;
  }
  const person = (c) => ({
    name: [c.given_name, c.family_name].filter(Boolean).join(" ") || "(no name)",
    email: c.email_address || "",
    phone: c.phone_number || "",
  });

  const left = await spotsLeft(env, events.map(([, e]) => e.ticketVariationId));
  const out = [];
  for (const [slug, e] of events) {
    const list = guests[slug]
      .map((g) => ({ ...g, ...(people[g.customerId] ? person(people[g.customerId]) : { name: "(walk-in or unknown)", email: "" }) }))
      .filter((g) => g.email !== TEST_EMAIL); // the checkout test from Dec 2026
    let waitlist = [];
    const groupId = await waitlistGroup(env, e, false);
    if (groupId) {
      let c2;
      do {
        const page = await sq(env, "POST", "/customers/search", {
          limit: 100,
          ...(c2 ? { cursor: c2 } : {}),
          query: { filter: { group_ids: { all: [groupId] } }, sort: { field: "CREATED_AT", order: "ASC" } },
        });
        waitlist.push(...(page.customers || []).map(person));
        c2 = page.cursor;
      } while (c2);
    }
    out.push({ slug, name: e.name, when: e.when, spotsLeft: left[e.ticketVariationId] ?? 0, guests: list, waitlist });
  }
  return json({ ok: true, events: out });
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
        const test = request.headers.has("X-Test-Key") ? { test: isTester(request, env) } : {};
        return json({ ok: true, ...test, events: await eventsStatus(env, registrationOpen(request, env)) });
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

    if (url.pathname === "/api/waitlist" && request.method === "POST") {
      if (!env.SQUARE_ACCESS_TOKEN) return json({ ok: false, error: "no_token" }, 503);
      try {
        return await joinWaitlist(request, env);
      } catch (err) {
        return json({ ok: false, error: String(err.message || err) }, 502);
      }
    }

    if (url.pathname === "/api/guests" && request.method === "GET") {
      if (!env.SQUARE_ACCESS_TOKEN) return json({ ok: false, error: "no_token" }, 503);
      try {
        return await guestList(request, env);
      } catch (err) {
        return json({ ok: false, error: String(err.message || err) }, 502);
      }
    }

    if (url.pathname.startsWith("/api/")) return json({ error: "not_found" }, 404);

    // Everything else is a normal page or file.
    return env.ASSETS.fetch(request);
  },
};
