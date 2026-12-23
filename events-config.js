// Commonplace Stationery: events that take registrations through Square.
// Used by worker.js. Not served on the website (see .assetsignore).
//
// Each event is a ticket item in Square with "Track stock" on; its stock is
// the number of spots. When someone registers, Square lowers the stock.
// Fill in the Square variation IDs once the ticket items exist in Square.
// An event with no ticketVariationId shows "Registration opens soon".

export const LOCATION_ID = "LDFWF23VZVBAD"; // Commonplace Stationery, 220 W 7th St
export const MAX_TICKETS_PER_ORDER = 1; // one ticket per person
export const SITE = "https://commonplacestationery.com";

export const EVENTS = {
  "scrap-sundays-2027-01-17": {
    name: "Scrap Sundays: Year of Analog",
    when: "Sunday, January 17, 5–7pm",
    page: "scrap-sundays.html",
    priceCents: 1200,
    ticketVariationId: "", // Square item variation ID of the $12 ticket
  },
  "centered-rooted-2027-01-28": {
    name: "Centered & Rooted Journal Club",
    when: "Thursday, January 28, 6–8pm",
    page: "centered-rooted.html",
    priceCents: 0,
    ticketVariationId: "", // Square item variation ID of the free RSVP
    addOn: {
      name: "Mini scrap pack",
      priceCents: 500,
      variationId: "", // Square item variation ID of the $5 mini scrap pack
    },
  },
};
