# Phase 5: Cart, checkout and orders

## What this phase adds (plain words)
- **Order service**: cart, placing an order, order history, cancellation, a seller view, and tax/shipping settings.
- **Web app**: Cart page (change quantity, totals, shipping address form), Orders list, Order page with a progress bar and cancel button, and "Incoming orders" for sellers.
- **Gateway** now hides every `/internal/...` path from the outside. Only services talk on those.

## How it works
1. Customer adds products to the cart. Prices and stock are read fresh from the Product service each time.
2. "Place order" copies the prices into the order and reserves the stock for all items at once. If any item is short, nothing is reserved.
3. The order starts as **Pending** (unpaid). In Phase 6 the Payment service will mark it paid, which makes it **Confirmed**.
4. The seller marks their items **Shipped**, then **Delivered**.
5. The customer can cancel until something ships. Stock goes back. If it was paid, a refund is requested (Phase 6 pays it out).

## Run it (Windows)
```
git pull
npm run install:web
npm test
npm run dev
```
In a second window:
```
node scripts\smoke-order.js
node scripts\smoke-live-order.js
```
It places an order, checks the stock dropped, confirms payment through the local dev key, tries a forbidden step, cancels, and checks the stock came back. All lines should say PASS.
To click through it: `npm run web` in a third window, log in as `customer@demo.local` (password `Demo@12345`), add things to the cart and order.

## Honest limits
- Until Phase 6, nothing marks an order paid in the web app. The smoke test does it with the dev key. So the seller screen stays empty from the browser for now.
- Status changes are pushed: the order service streams them and the order page reloads when one arrives. `smoke-live-order.js` opens that stream through the gateway, ships the order as the seller and waits for the event. A page that is closed still reads the status when it opens, and events that happened while it was closed are not replayed.
- Returns (after delivery) come in Phase 9.
- Data is in memory. The Mongo store is part of hardening.
