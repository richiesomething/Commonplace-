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
  let waitlist = false;
  const title = document.getElementById("reg-title");
  const fine = form.querySelector(".reg-fine");
  const addOnRow = addOnEl ? addOnEl.closest("label") : null;

  // Sold out: the same form adds people to the waitlist instead.
  function waitlistMode() {
    waitlist = true;
    open = true;
    title.textContent = "Join the Waitlist";
    submit.textContent = "Join the Waitlist";
    submit.disabled = false;
    totalEl.textContent = "";
    if (addOnRow) addOnRow.hidden = true;
    fine.textContent = "This event is full. Leave your name and email, and we'll reach out if a spot opens up.";
  }

  const money = (c) => "$" + (c / 100).toFixed(c % 100 ? 2 : 0);

  function update() {
    if (waitlist) return;
    const qty = Number(qtyEl.value);
    const total = price * qty + (addOnEl && addOnEl.checked ? addOnPrice * qty : 0);
    totalEl.textContent = open ? (total ? `Total: ${money(total)}` : "Free") : "";
    if (open) submit.textContent = "Reserve Your Spot";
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
    if (s.spotsLeft <= 0) { waitlistMode(); return; }
    open = true;
    submit.disabled = false;
    update();
  });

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
      if (waitlist) {
        const res = await fetch("/api/waitlist", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...window.CommonplaceTest.headers() },
          body: JSON.stringify({ event: slug, name, email: email.value.trim(), phone: form.elements.phone.value.trim(), website: form.elements.website.value }),
        });
        const data = await res.json().catch(() => ({}));
        if (data.ok) {
          form.hidden = true;
          done.hidden = false;
          done.querySelector("h3").textContent = "You're on the waitlist";
          doneMsg.textContent = "We'll reach out by email if a spot opens up.";
          return;
        }
        if (data.error === "has_spots") { location.reload(); return; }
        submit.textContent = label; submit.disabled = false;
        return showError("Something went wrong. Please try again, or email us at commonplace.stationery@gmail.com.");
      }
      const res = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...window.CommonplaceTest.headers() },
        body: JSON.stringify({
          event: slug, name, email: email.value.trim(), phone: form.elements.phone.value.trim(), qty: qtyEl.value,
          addOn: Boolean(addOnEl && addOnEl.checked), website: form.elements.website.value,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.ok && data.checkoutUrl) { location.href = data.checkoutUrl; return; }
      if (data.ok) {
        form.hidden = true;
        done.hidden = false;
        doneMsg.textContent = "You're on the list. See you there!";
        return;
      }
      if (data.error === "full") { waitlistMode(); return showError("Sorry, this event just sold out. You can join the waitlist below."); }
      if (data.error === "event_over") { submit.textContent = "Registration Closed"; return showError("Registration for this event has closed."); }
      if (data.error === "already_registered") { submit.textContent = label; submit.disabled = false; return showError("You're already registered for this event with that email. It's 1 ticket per person."); }
      submit.textContent = label; submit.disabled = false;
      showError("Something went wrong. Please try again, or email us at commonplace.stationery@gmail.com.");
    } catch {
      submit.textContent = label; submit.disabled = false;
      showError("We couldn't reach the shop. Check your connection and try again.");
    }
  });
})();
