// Private guest list: who registered for each event, from Square (/api/guests).
// The password is kept only for this browser tab. Check-ins are saved on this device.
(function () {
  const login = document.getElementById("guests-login");
  const box = document.getElementById("guests");
  const list = document.getElementById("guests-events");
  const errorEl = document.getElementById("guests-error");
  const updated = document.getElementById("guests-updated");
  const KEY = "commonplace-guests-password";

  const store = {
    get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch {} },
    del(k) { try { sessionStorage.removeItem(k); } catch {} },
  };
  const checks = {
    get(id) { try { return localStorage.getItem("checkin:" + id) === "1"; } catch { return false; } },
    set(id, on) { try { on ? localStorage.setItem("checkin:" + id, "1") : localStorage.removeItem("checkin:" + id); } catch {} },
  };

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  const date = (iso) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

  function render(events) {
    list.replaceChildren(...events.map((ev) => {
      const sec = el("section", "guests-event");
      const head = el("div", "guests-head");
      head.append(el("h2", null, ev.name), el("p", "guests-when", ev.when));
      const count = el("p", "guests-count");
      const tally = () => {
        const inCount = ev.guests.filter((g) => checks.get(g.orderId)).length;
        count.textContent = `${ev.guests.length} registered · ${ev.spotsLeft} ${ev.spotsLeft === 1 ? "spot" : "spots"} left · ${inCount} checked in`;
      };
      tally();
      head.append(count);
      sec.append(head);

      if (!ev.guests.length) sec.append(el("p", "guests-empty", "No one has registered yet."));
      const ul = el("ul", "guests-list");
      ev.guests.forEach((g) => {
        const li = el("li", "guest");
        const id = "g-" + g.orderId;
        const cb = el("input");
        cb.type = "checkbox"; cb.id = id; cb.checked = checks.get(g.orderId);
        cb.addEventListener("change", () => { checks.set(g.orderId, cb.checked); li.classList.toggle("is-in", cb.checked); tally(); });
        li.classList.toggle("is-in", cb.checked);
        const label = el("label");
        label.htmlFor = id;
        label.append(el("span", "guest-name", g.name));
        const meta = [g.email, g.phone, "registered " + date(g.registeredAt)];
        if (g.addOn) meta.push("+ mini scrap pack");
        label.append(el("span", "guest-meta", meta.filter(Boolean).join(" · ")));
        li.append(cb, label);
        ul.append(li);
      });
      sec.append(ul);

      if (ev.waitlist.length) {
        sec.append(el("h3", "guests-wait-title", `Waitlist (${ev.waitlist.length})`));
        const ol = el("ol", "guests-wait");
        ev.waitlist.forEach((p) => ol.append(el("li", null, [p.name, p.email, p.phone].filter(Boolean).join(" · "))));
        sec.append(ol);
      }
      return sec;
    }));
    updated.textContent = "Updated " + new Date().toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }

  async function load(password) {
    errorEl.hidden = true;
    try {
      const res = await fetch("/api/guests", { headers: { "X-Guest-Password": password }, cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (data.ok) {
        store.set(KEY, password);
        login.hidden = true;
        box.hidden = false;
        render(data.events);
        return;
      }
      store.del(KEY);
      login.hidden = false;
      box.hidden = true;
      errorEl.textContent = data.error === "wrong_password" ? "That password isn't right."
        : data.error === "not_set_up" ? "The guest list password hasn't been set up in Cloudflare yet."
        : "Couldn't load the guest list. Try again in a moment.";
      errorEl.hidden = false;
    } catch {
      errorEl.textContent = "Couldn't reach the shop. Check your connection.";
      errorEl.hidden = false;
    }
  }

  login.addEventListener("submit", (e) => {
    e.preventDefault();
    const pw = login.elements.password.value;
    if (pw) load(pw);
  });
  document.getElementById("guests-refresh").addEventListener("click", () => load(store.get(KEY) || ""));
  document.getElementById("guests-signout").addEventListener("click", () => {
    store.del(KEY);
    box.hidden = true;
    login.hidden = false;
    login.reset();
  });

  const saved = store.get(KEY);
  if (saved) load(saved);
})();
