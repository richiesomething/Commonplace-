// Store hours: [open, close] in 24-hour time, indexed Sunday (0) to Saturday (6).
// Keep in sync with the table in index.html. Use null for a closed day.
const HOURS = [[11, 17], [10, 18], [10, 18], [10, 18], [10, 18], [10, 18], [10, 17]];

// The day the shop opens, as "YYYY-MM-DD". Until then the badge says
// "Opening January 9" instead of Open now / Closed now.
const OPENS_ON = "2027-01-09";

(function () {
  const now = new Date();
  const day = now.getDay();
  document.querySelectorAll(".hours-table tr[data-days]").forEach((tr) => {
    if (tr.dataset.days.split(" ").includes(String(day))) tr.classList.add("today");
  });

  const status = document.getElementById("open-status");
  status.hidden = false;
  if (!OPENS_ON || now < new Date(OPENS_ON + "T00:00:00")) {
    status.textContent = "Opening January 9";
    const title = document.getElementById("hours-title");
    if (title) title.textContent = "Store Hours (starting January 9)";
    status.classList.add("is-soon");
    return;
  }

  const h = HOURS[day];
  const t = now.getHours() + now.getMinutes() / 60;
  const open = h && t >= h[0] && t < h[1];
  status.textContent = open ? "Open now" : "Closed now";
  status.classList.toggle("is-open", Boolean(open));
})();
