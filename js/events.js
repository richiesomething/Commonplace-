// Events: live "spots left" from Square (through /api/events), shared by the
// Events page and each event's registration page (see register.js).
// Anything with data-ends="<date>" hides once that time has passed;
// anything with data-starts="<date>" shows only after it.
(function () {
  const now = Date.now();
  document.querySelectorAll("[data-ends]").forEach((el) => { if (now > Date.parse(el.dataset.ends)) el.hidden = true; });
  document.querySelectorAll("[data-starts]").forEach((el) => { el.hidden = now <= Date.parse(el.dataset.starts); });
  const list = document.querySelector(".event-list");
  const none = document.getElementById("no-events");
  if (list && none) none.hidden = [...list.children].some((li) => !li.hidden);
})();

window.CommonplaceEvents = (function () {
  let cached = null;
  function load() {
    if (!cached) {
      cached = fetch("/api/events", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => (d && d.ok ? d.events : null))
        .catch(() => null);
    }
    return cached;
  }
  function spotsText(s) {
    if (!s || !s.open) return "";
    if (s.spotsLeft <= 0) return "Sold out";
    if (s.spotsLeft <= 5) return `Only ${s.spotsLeft} ${s.spotsLeft === 1 ? "spot" : "spots"} left!`;
    return "Limited spots available!";
  }
  function showSpots(events) {
    document.querySelectorAll("[data-spots-for]").forEach((el) => {
      const text = spotsText(events && events[el.dataset.spotsFor]);
      el.textContent = text;
      el.hidden = !text;
      el.classList.toggle("is-full", text === "Sold out");
    });
  }
  // Event-card buttons stay greyed out ("Registration Opens Soon") until sign-ups open.
  function showButtons(events) {
    document.querySelectorAll("[data-reg-for]").forEach((a) => {
      const s = events && events[a.dataset.regFor];
      if (s && s.open) {
        a.href = a.dataset.href;
        a.textContent = s.spotsLeft > 0 ? "Reserve Your Spot" : "Join the Waitlist";
        a.classList.remove("is-disabled");
        a.removeAttribute("aria-disabled");
      }
    });
  }
  load().then((events) => { showSpots(events); showButtons(events); });
  return { load, showSpots };
})();
