# Browser audits

These scripts drive a real Chrome through the app and print PASS or FAIL for each step. They are how the claims in `docs/Audit_2026-12-23.md` were made, and they are here so anyone can repeat them.

They are not part of `npm test`: `npm test` never needs a browser, and these do. `puppeteer-core` is therefore not a dependency of this project. Install it as a dev tool when you want to run them:

```
npm install --no-save puppeteer-core
```

Chrome is taken from `CHROME_PATH`, or `/usr/bin/google-chrome`. If either is missing the script says so and exits with code 2.

## Start the stack first

```
npm run dev          # gateway and every service
npm run web          # in a second window
```

The demo data is seeded on start, so the demo logins (`Demo@12345`) exist: `customer@demo.local`, `seller@demo.local`, `admin@demo.local`, `support@demo.local`.

## What to run

```
node scripts/audit/flow.js customer     # sign up, browse, search, product, cart, order, pay, invoice, review
node scripts/audit/flow.js seller       # the seller's own orders and their status buttons
node scripts/audit/flow.js admin        # admin users, approvals and settings
node scripts/audit/flow.js all          # the three journeys (customer, seller, admin)
node scripts/audit/partial-return.js    # two units ordered, one sent back, the other still returnable
node scripts/audit/live-updates.js      # an open order page follows a seller's status change, no reload
node scripts/audit/demo-walkthrough.js  # the demo's seller numbers, invoice and dispute path, in one pass
```

`flow.js live` is the combined variant of the live check: it needs `AUDIT_ORDER_URL` (a paid order page of the demo customer) and it opens three Chrome pages at once, which has crashed headless Chrome on a small machine. `live-updates.js` does the same job on its own and is the one to use. `all` therefore means the three journeys only; live is always a separate run, so a Chrome crash there cannot take the rest of the sweep with it.

`flow.js` writes screenshots to `scripts/audit/shots/` (`AUDIT_OUT` changes that). Every script exits non-zero if a step fails, so it is safe in a shell `&&` chain.

## Environment

| Variable | Default | What it does |
| --- | --- | --- |
| `AUDIT_BASE` | `http://127.0.0.1:5173` | Where the web app is. The API is reached through it, at `/api`. |
| `AUDIT_OUT` | `scripts/audit/shots` | Where screenshots go. |
| `CHROME_PATH` | `/usr/bin/google-chrome` | The browser to drive. |
| `AUDIT_ORDER_URL` | empty | Only for `flow.js live`: an order page to watch for live updates. |

## What they do not prove

A browser run proves the app works in Chrome on this machine against this stack. It says nothing about Safari or Firefox, a phone, or a real Razorpay account.

## authz.js: the checks that need no browser

`scripts/audit/authz.js` is the odd one out here: it never opens Chrome. It talks to the API over HTTP, the way any client can, and asks whether one person can touch another person's things. It needs the stack running (`npm run dev`) and nothing else.

```
node scripts/audit/authz.js      # or: npm run audit:authz
AUTHZ_API=http://127.0.0.1:8090/api node scripts/audit/authz.js   # a stack on another port
```

It signs up two customers and a second seller, approves the seller as the admin, and has the first customer buy something, pay for it, ship it, take delivery, open a support ticket and ask for a return. Then it tries, as the wrong person, to read and change each of those things; then with no token, a tampered token, an `alg: none` token and a token whose payload claims to be an admin; then from outside at the internal service routes; then a signup that asks for the admin role and an account that tries to promote itself with `PUT /users/me`. Each attempt must be refused. It finishes with the right people doing the same things, which must work, so a lock-out that refuses everyone cannot pass.

It exits non-zero if any attempt is answered with something other than a refusal, and prints the exact status it got against the status it wanted. It leaves its test accounts behind (`*@authz.local`); the in-memory store drops them when the stack stops.

## input-fuzz.js: bad input, looking for a 500

`scripts/audit/input-fuzz.js` (`npm run audit:fuzz`) also needs no browser. It sends 98 malformed or hostile requests: bodies that are not JSON, JSON that is not an object, wrong types in every field, negative and enormous numbers, unicode, 5,000- and 300,000-character strings, path-traversal ids, SQL- and Mongo-shaped filters, unknown routes, wrong methods, an upload whose bytes are HTML, and an upload whose `base64` is not base64.

A 500 is a defect: a client's mistake must come back as a 400 with a code. It prints `CRASH` for any answer of 500 or a dropped connection, lists them at the end, and exits non-zero. Anything else is `ok`, whatever status it is, because the point of the script is crashes, not opinions about which 4xx is right.

## a11y.js: axe over every page, at desk and phone width

`scripts/audit/a11y.js` (`npm run audit:a11y`) loads 18 pages in real Chrome (visitor pages plus the customer, seller, admin and support views, logging in as the demo users) and 4 of them again at 390x844, then runs axe-core's WCAG 2 A/AA rules on each. It needs the stack running and `axe-core` installed next to puppeteer:

```
cd /workspace/tools && npm install --no-save axe-core    # or wherever puppeteer-core lives
npm run audit:a11y
```

It prints the rules each page breaks, groups them at the end with the pages they hit, and writes the detail to `/tmp/a11y-report.json`. A route that renders "Page not found" is reported as MISSING rather than counted clean, and at phone width it also counts elements wider than the screen. Set `A11Y_STRICT=1` to exit non-zero when any rule is broken.

The first run found two real problems, both now fixed: the quiet grey (`#7b8794`) was 3.66:1 on white and 3.17:1 on the thumbnail grey, under the 4.5:1 AA needs, and links inside sentences were told apart by colour alone. `web/test/contrast.test.js` now holds the colours to AA so a later tidy-up cannot quietly undo it.

## keyboard.js: tab order, focus, headings and landmarks

`scripts/audit/keyboard.js` (`npm run audit:keyboard`) is the part axe cannot check. On six pages (home, a product, the cart, the account page, an order and the admin dashboard) it presses Tab fifteen times and records where focus lands and whether the focused element is visibly outlined, then reads the heading outline (one `h1`, no skipped levels) and the landmarks (`header`, `nav`, `main`), and whether there is a skip link.

It prints the tab stops, the heading levels and the skip link per page, then a list of problems, and exits non-zero with `KB_STRICT=1`. It needs the stack running, like the other audit scripts.

The first run found the home page had no `h1` at all and no page had a skip link, so a keyboard user tabbed through eight nav links on every page before reaching the content. Both are fixed: `<h1>` on the shop page, and a `Skip to content` link that is off screen until it has focus and moves focus to `<main id="main">`. Focus was already visible on every stop, which the script now proves rather than assumes.

## perf.js: what each page costs

`scripts/audit/perf.js` (`npm run audit:perf`) loads home, a search, a product, the cart, an order and the admin dashboard in Chrome and records first contentful paint, DOM content loaded, the number of `/api` calls the page makes, the bytes those calls return, the JS heap, and any endpoint the page asks for more than once.

Measure the production build, not the dev server: `npm run build`, then `npx vite preview --port 4173` (the config forwards `/api` for preview too), then `PERF_BASE=http://127.0.0.1:4173 npm run audit:perf`. In development React's StrictMode runs every effect twice on purpose, so every page fetches everything twice and the numbers are about Vite, not the app.

## demo-script.js: follow the demo document, step by step

`scripts/audit/demo-script.js` (`npm run audit:demo`) walks `docs/Demo_Scenarios.md` in Chrome the way a reviewer will: buy, ship, return, refund, chat, dispute, upload a picture, edit the account. It prints PASS or FAIL for each numbered step with what it actually saw on screen, and exits non-zero if a step does not work as the document describes.

It is the check that keeps the demo document honest. On its first run three steps no longer matched the buttons on screen: the seller's buttons are **Mark shipped** / **Mark delivered**, the return form's action is **Request return**, and a dispute is closed with **Mark resolved**, which asks for the note. The document was corrected to match the app rather than the other way round.

Each user gets its own browser context: with one shared profile, logging in as the seller silently logs the customer out, which cost an hour of confusing failures.

## settings-e2e.js: do the admin's settings actually change anything?

`scripts/audit/settings-e2e.js` (`npm run audit:settings`) needs no browser. It changes the platform settings as the admin, then checks the money and the rules moved with them: raise the tax and an open cart's tax follows, put the free-shipping threshold out of reach and the flat charge comes back, place the order and its total matches what the cart promised, shut the return window to zero days and a delivered order's return is refused with `WINDOW_CLOSED`. It puts every setting back where it found it, asserts they are back, and checks a customer cannot change them.

Settings that do not reach the thing they govern are worse than missing settings, because the admin screen makes them look live.

## analytics-e2e.js: the money numbers against awkward orders

`scripts/audit/analytics-e2e.js` (`npm run audit:analytics`, no browser) builds a set of orders that a clean demo never has — one kept, one partly refunded, one returned in full, one cancelled, one never paid — then checks the analytics report against a recomputation from every order the server holds, using the rule the code documents: paid, not fully refunded, minus what was refunded. It also checks the daily rows add up to the total, that average order value follows from the other two, and it prints exactly what a customer gets back when every unit is returned, because that number is a decision and not a detail.
