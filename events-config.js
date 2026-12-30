// Commonplace Stationery: events that take registrations through Square.
// Used by worker.js. Not served on the website (see .assetsignore).
//
// Each event is a ticket item in Square with "Track stock" on; its stock is
// the number of spots. When someone registers, Square lowers the stock.
// Fill in the Square variation IDs once the ticket items exist in Square.
// An event with no ticketVariationId shows "Registration opens soon".

// Master switch for sign-ups. false = event pages show "Registration Opens
// Soon" and the Worker refuses registrations. Set to true to open sign-ups.
export const REGISTRATION_OPEN = false;

export const LOCATION_ID = "LDFWF23VZVBAD"; // Commonplace Stationery, 220 W 7th St
export const MAX_TICKETS_PER_ORDER = 1; // one ticket per person
export const SITE = "https://commonplacestationery.com";

export const EVENTS = {
  "scrap-sundays-2027-01-17": {
    name: "Scrap Sundays: Year of Analog",
    when: "Sunday, January 17, 5–7pm",
    page: "scrap-sundays.html",
    ends: "2027-01-17T19:00:00-08:00", // registration closes when the event ends
    priceCents: 1500,
    ticketVariationId: "UPI7A6G4PP7BS5I2F6XA5O7Z", // Square: "Scrap Sundays: Year of Analog – Jan 17 Ticket"
  },
  "centered-rooted-2027-01-28": {
    name: "Centered & Rooted Journal Club",
    when: "Thursday, January 28, 6–8pm",
    page: "centered-rooted.html",
    ends: "2027-01-28T20:00:00-08:00",
    priceCents: 1000, // includes snacks and a mini scrap pack
    ticketVariationId: "3MGDIPAVTIUFF3KHZGEZJYKH", // Square: the Centered & Rooted Jan 28 item (its price must match, $10)
  },
};
