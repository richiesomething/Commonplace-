# Commonplace Stationery

The shop's website, rebuilt from scratch one piece at a time. Plain static HTML and CSS, no build step.

## Run it locally

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

## What's here

- `index.html`: the home page (storefront, wordmark, next workshop, store hours)
- `brands.html`: the brands the shop carries, grouped by category
- `events.html`: upcoming events
- `scrap-sundays.html`, `centered-rooted.html`: event pages with registration (`js/events.js` shows spots left, `js/register.js` runs the form)
- `guests.html` + `js/guests.js`: private guest list for event check-in (not in the menu; needs the `GUEST_LIST_PASSWORD` secret)
- `events-config.js`: which Square ticket item each event uses (read by `worker.js`; not served)
- `about.html`: About Us, with Hailey's story
- `js/hours.js`: store hours, opening date, and the Open now / Closed now badge on the home page
- `css/styles.css`: colors and fonts live as CSS variables at the top
- `assets/img/wordmark.webp`, `assets/img/storefront.webp`: brand artwork
- `brand/palette.png`: the proposed color palette

## Hosting

The site deploys to Cloudflare (Worker named `commonplace`) on every push to `master`.

- `wrangler.jsonc`: Worker settings. Pages and images are served as static assets.
- `worker.js`: handles `/api/*` only: `/api/events` (spots left from Square stock) and `/api/register` (Square checkout link for paid tickets, or a $0 Square order for free registrations), `/api/waitlist` (adds people to a Square customer group when an event is full) and `/api/guests` (guest list; needs the `X-Guest-Password` header).
- `.assetsignore`: repo files that are not served on the website.
- Secret `GUEST_LIST_PASSWORD` (Cloudflare, Production) unlocks the guest list page, and is also the test key: open any page with `?test=<password>` to try registration before `REGISTRATION_OPEN` is true (`?test=off` ends it).
- Secret `SQUARE_ACCESS_TOKEN` is set in Cloudflare (Workers & Pages > commonplace > Settings > Variables and Secrets), never in this repo. Check it with `/api/square/status`.

## Palette

| Name | Hex | Use |
| --- | --- | --- |
| French Blue | `#6E8DB5` | Hero color: shelves, logo mark, stamps |
| Warm Cream | `#F4EEE1` | Walls and backgrounds, not stark white |
| Natural Oak | `#C49A6C` | Counter, journaling table, crates |
| Ink Navy | `#23324A` | Text, logo type, price cards |
| Tomato Red | `#C8452F` | Small pops: "new in" tags, events |
| Ochre | `#D9A441` | Optional second pop, used sparingly |
| Blue Gingham | pattern | Table runner, tissue, Instagram borders |

Hex codes are close matches. Confirm the blue against the real shelves before ordering signage.
