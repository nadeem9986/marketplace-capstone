# Phase 4: Web app, browse and sign in

## What this phase adds (plain words)
The first screens a person can click: shop page, product page, sign up, log in, wishlist.
The dev system now starts with a demo catalogue (8 products, sub-categories, variants, one out of stock) so the shop is not empty.

## Run it (Windows)
```
git pull
npm run install:web
npm test
```
Then two windows in the project folder: `npm run dev` in the first, `npm run web` in the second. Open http://localhost:5173 .

## Things to try
1. Search "shirt". Use the category list, price boxes, rating and "In stock only". The address bar keeps your filters.
2. Open a product. Pick a size or colour. See reviews and "You may also like".
3. Sign up as a customer, log in (or use `customer@demo.local` / `Demo@12345`). Add to wishlist, open Wishlist, remove it. Write a review.
4. Sign up as a seller. The page tells you an admin must approve first.

## Honest limits
- Cart, checkout and orders arrive in Phase 5. Seller and admin screens come in Phases 5 and 8.
- The tests use a fake backend (they check the screens and the API helper). The real browser flow has not been clicked through by a person yet; the dev proxy to the gateway was checked with curl.
