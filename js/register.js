// Event registration form. Paid tickets go to Square's checkout; free
// registrations are saved in Square right away. See worker.js /api/register.
(function () {
  const form = document.getElementById("reg-form");
  if (!form) return;
  const slug = form.dataset.event;
  const price = Number(form.dataset.priceCents || 0);
  const addOnPrice = Number(form.dataset.addonCents || 0);
  const qtyEl = document.getElementById("reg-qty");
  const addOnEl = document.getElementById("reg-addon");
  const submit = document.getElementById("reg-submit");
  const totalEl = document.getElementById("reg-total");
  const errorEl = document.getElementById("reg-error");
  const done = document.getElementById("reg-done");
  const doneMsg = document.getElementById("reg-done-msg");
  let open = false;

  const money = (c) => "$" + (c / 100).toFixed(c % 100 ? 2 : 0);

  function update() {
    const qty = Number(qtyEl.value);
    const total = price * qty + (addOnEl && addOnEl.checked ? addOnPrice * qty : 0);
    totalEl.textContent = open ? (total ? `Total: ${money(total)}` : "Free") : "";
    if (open) submit.textContent = total ? "Continue to Payment" : "Reserve My Spot";
  }

  function limitQty(left) {
    const max = Math.max(1, Math.min(4, left));
    [...qtyEl.options].forEach((o) => { o.hidden = o.disabled = Number(o.value) > max; });
    if (Number(qtyEl.value) > max) qtyEl.value = String(max);
  }

  function showError(msg, field) {
    errorEl.textContent = msg;
    errorEl.hidden = false;
    if (field) field.focus();
  }

  // Coming back from Square's checkout after paying
  if (new URLSearchParams(location.search).get("registered")) {
    form.hidden = true;
    done.hidden = false;
    doneMsg.textContent = "Thank you! Your payment went through and your spot is saved. Square emailed you a receipt.";
  }

  window.CommonplaceEvents.load().then((events) => {
    const s = events && events[slug];
    if (!s || !s.open) return; // stays "Registration Opens Soon"
    if (s.spotsLeft <= 0) { submit.textContent = "Sold Out"; return; }
    open = true;
    submit.disabled = false;
    limitQty(s.spotsLeft);
    update();
  });

  qtyEl.addEventListener("change", update);
  if (addOnEl) addOnEl.addEventListener("change", update);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!open) return;
    errorEl.hidden = true;
    const name = form.elements.name.value.trim();
    const email = form.elements.email;
    if (!name) return showError("Add your name so we know who's coming.", form.elements.name);
    if (!email.value.trim() || !email.validity.valid) return showError("Add an email address like you@example.com.", email);

    submit.disabled = true;
    const label = submit.textContent;
    submit.textContent = "One moment…";
    try {
      const res = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event: slug, name, email: email.value.trim(), qty: qtyEl.value,
          addOn: Boolean(addOnEl && addOnEl.checked), website: form.elements.website.value,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.ok && data.checkoutUrl) { location.href = data.checkoutUrl; return; }
      if (data.ok) {
        form.hidden = true;
        done.hidden = false;
        doneMsg.textContent = `You're on the list for ${qtyEl.value === "1" ? "1 spot" : qtyEl.value + " spots"}. See you there!`;
        return;
      }
      if (data.error === "full") { submit.textContent = "Sold Out"; return showError("Sorry, this event just sold out."); }
      if (data.error === "not_enough") { limitQty(data.spotsLeft); update(); submit.disabled = false; return showError(`Only ${data.spotsLeft} ${data.spotsLeft === 1 ? "spot is" : "spots are"} left. Choose fewer.`, qtyEl); }
      submit.textContent = label; submit.disabled = false;
      showError("Something went wrong. Please try again, or email us at commonplace.stationery@gmail.com.");
    } catch {
      submit.textContent = label; submit.disabled = false;
      showError("We couldn't reach the shop. Check your connection and try again.");
    }
  });
})();
