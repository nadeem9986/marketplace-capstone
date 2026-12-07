# Phase 3: Product service

## What this phase adds (plain words)
A new service that holds the shop catalogue: categories, products, search, reviews and wishlists.
It also controls stock, so two buyers can never buy the last item at once.

## What you can do now
- Admin makes categories (with sub-categories such as Fashion > Men).
- An approved seller adds products, with optional size/colour variants.
- Anyone can search by words, category, price, rating and "in stock only", sort and page through results.
- Customers can review (once per product) and keep a wishlist.
- The gateway now also passes query strings (`?q=shirt`) correctly. That was a bug found while building this.

## Run it (Windows cmd or PowerShell)
```
git pull
npm test
npm run dev
```
Wait for "Started", then open a **second** window in the same folder:
```
node scripts\smoke-product.js
```
If the gateway port 8080 is busy, run `set GATEWAY_PORT=9000` first (PowerShell: `$env:GATEWAY_PORT=9000`) and give the smoke test the same address: `set BASE=http://localhost:9000/api`.
You should see PASS on every line and "All product checks passed".

## Try it by hand
Log in as the demo seller (`seller@demo.local`, password `Demo@12345`) at `POST /api/users/login`, copy the token, then create a product at `POST /api/products` with header `Authorization: Bearer <token>`. See `services/product/docs/openapi.yaml`.

## Design choices
- Stock of a product with variants is the sum of its variants; you change variant stock, not the total.
- Removing a product hides it (soft delete) so old orders can still refer to it.
- `verifiedPurchase` on reviews is false until orders exist (Phase 5).
- The Order service will call `/internal/stock/reserve` and `/release` with a secret `x-internal-key`. These are not reachable without it.
- Dev uses a shared demo JWT secret so user and product services agree. Real secrets go in `.env` (never committed).

## Not done / honest limits
- Data is in memory only. The database store is planned for the hardening phase and has not been run against a real MongoDB.
- Docker files are written but not run (no Docker in this setup).
