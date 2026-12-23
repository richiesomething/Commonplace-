// "Opening Saturday, January 9!" banner under the menu. It shows only before
// the date in data-until (the shop's opening day), then hides itself.
(function () {
  document.querySelectorAll(".opening-banner[data-until]").forEach((el) => {
    el.hidden = new Date() >= new Date(el.dataset.until + "T00:00:00");
  });
})();
