# Marketplace (eCommerce capstone)

A multi-vendor online marketplace: customers buy, sellers list products, admins and support staff run the platform.
Node.js microservices (user, product, order, payment, support and analytics) behind a gateway, a React web app, a React Native mobile app (Expo), MongoDB, Razorpay (test mode), WebSocket chat, and a Python report job.

## Quick start (no Docker: Windows, Mac or Linux)
```
npm run install:services
npm run install:web
npm test
npm run dev
```
`install:services` matters: each service has its own `package.json`, so a fresh clone has nothing to start without it. Then in a second window `npm run web` and open http://localhost:5173. The API is on http://localhost:8080/api; `GET /api/users/health` should say ok.
Demo logins (password `Demo@12345`): customer@demo.local, seller@demo.local, admin@demo.local, support@demo.local.

## Quick start (Docker)
```
cp .env.example .env        # Windows: copy .env.example .env ; then edit JWT_SECRET and INTERNAL_KEY
docker compose up --build
```
Open http://localhost:5173 for the app; the API is on http://localhost:8080. The web app is served by nginx, which forwards `/api` to the gateway. The demo accounts and catalogue are seeded on first start, so the logins above work here too.

Payments: with no Razorpay keys in `.env`, the payment service uses its own mock client and `ALLOW_MOCK_PAY=true` in the compose file lets a buyer finish the payment, so the whole flow works out of the box. Put real TEST keys (`rzp_test_...`) in `.env` and set `ALLOW_MOCK_PAY=false` to go through Razorpay instead.

This path is built and started on every push by the `docker` workflow (`.github/workflows/docker.yml`): every image builds, the stack comes up healthy, the API and the nginx-served web app answer, and a buyer pays for an order inside the containers. Green on main. `scripts/docker-config.test.js`, `scripts/docker-files.test.js` and `scripts/docker-smoke.js` cover it locally too.

## What is proven, and what is not
Proven, on a real machine, with the evidence in `docs/Audit_2026-12-23.md`:
- The five services, the gateway and the web app, run and clicked through in Chrome: customer, seller and admin journeys, returns and partial returns, live order updates, product image upload, the account page, admin charts and moderation.
- Every Docker image builds and the whole stack works when started by `docker-compose.yml` (the `docker` workflow, green on main).
- The production web build works behind a static server with an `/api` rewrite, which is the shape Vercel or Netlify needs.
- An installable Android APK builds and is published: https://github.com/nadeem9986/marketplace-capstone/releases/download/android-latest/marketplace.apk
- 223 Node tests, 56 web tests and 7 Python tests, all passing; CI runs them on every push.
- The API refuses the wrong person, checked rather than assumed: `scripts/audit/authz.js` runs 49 attempts to read or change another customer's, another seller's or another role's data, and every one is refused.
- Bad input does not crash it: `scripts/audit/input-fuzz.js` sends 98 malformed and hostile requests, and none of them answers 500.
- It holds up with a catalogue that is not a demo: `scripts/audit/perf-scale.js` adds 300 products, measures the API and the pages at that size, walks eight pages of results without a repeat, checks sorting and price windows are still correct, tries a 50-item wishlist, then removes what it added.
- The mobile app's own client works against the real gateway: `scripts/audit/mobile-api.js` drives `mobile/src/api.js` itself (not a fake) against a running stack: the address check, a live and a dead server, login, products, a product, reviews, cart add/change/remove, orders, tickets, a 401 without a token, and the readable message a wrong address gives.
- Saving a product is visible: `scripts/audit/wishlist-browser.js` saves from the product page in a real browser, checks the page then says so (and says so again after a reload), and checks the grid keeps the saved mark while price and rating filters, sorting and paging move the products under it.
- The wishlist and the filters do not fight: `scripts/audit/wishlist.js` saves three products, then moves the grid under them with price and rating filters, search, three sorts and two pages, and checks the wishlist never changes, that it belongs to one account, and that a saved product which is removed or sold out leaves the page working.
- It is usable with a keyboard and a screen reader's rules: `scripts/audit/a11y.js` runs axe-core's WCAG 2 A/AA rules over 18 pages and 4 more at phone width with nothing broken, and `scripts/audit/keyboard.js` checks tab order, focus rings, one `h1`, landmarks and the skip link.

Not proven, and not claimed:
- Nobody has opened the Android app on a phone. It installs and starts; it needs the API address compiled into it (`mobile/src/config.js` or `EXPO_PUBLIC_API_BASE`).
- Payments have only ever run against the mock client. Real Razorpay test keys have not been used.
- Nothing has been deployed to a hosting provider; the guide says which step needs an account.
- Windows and MongoDB Atlas have not been tried.
- No one has used it with a screen reader. axe and the keyboard script check what a machine can check; whether the pages make sense read aloud is still unproven.

## Read next
- docs/Requirements_Checklist.md : every requirement of the brief, its proof, and its honest status
- docs/Demo_Scenarios.md : click-by-click demo
- docs/Phase_10_Hardening.md : run with MongoDB
- docs/Phase_11_Mobile.md : run the mobile app
- docs/Deployment_Guide.md, docs/Schema.md
- docs/Phase_*.md : what each build phase added and how to run it
- docs/BRD.md, docs/HLD.md, docs/Phased_Implementation_Plan.md, docs/decisions/

Method: github.com/nadeem9986/fullstack-build-playbook (docs first, small phases, every phase runs).
Rules: free tiers only, Razorpay test mode only, no secrets in git.
