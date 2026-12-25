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
node scripts/audit/flow.js all          # all three
node scripts/audit/partial-return.js    # two units ordered, one sent back, the other still returnable
node scripts/audit/live-updates.js      # an open order page follows a seller's status change, no reload
node scripts/audit/demo-walkthrough.js  # the demo's seller numbers, invoice and dispute path, in one pass
```

`flow.js live` is the combined variant of the live check: it needs `AUDIT_ORDER_URL` (a paid order page of the demo customer) and it opens three Chrome pages at once, which has crashed headless Chrome on a small machine. `live-updates.js` does the same job on its own and is the one to use.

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
