// Events: live "spots left" from Square (through /api/events), shared by the
// Events page and each event's registration page (see register.js).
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
  load().then(showSpots);
  return { load, showSpots };
})();
