# Requirement checklist

Every line of the capstone brief, the phase that delivers it, the test that proves it, and today's status.
Status words: **done** (built and tests run and pass), **todo** (not built yet), **untested** (built, but could not be run here).
Updated at the end of every phase.

| # | Requirement (from the brief) | Phase | Proof | status |
| --- | --- | --- | --- | --- |
| 1.1 | Roles: customer, seller, admin (plus support staff) | 2 | services/user tests, smoke-user | done |
| 1.2 | Register and login with JWT | 2 | services/user tests, smoke-user | done |
| 1.3 | Profile, addresses, preferences | 2, 4 | user service tests, plus `/account` in the web app: name, phone and two preferences save and come back after a reload, and an address can be added and removed. Clicked through in Chrome on 2026-12-24 (`web/test/account-page.test.jsx`, audit/account-browser.js) | done |
| 1.4 | Role-based access control | 2, 3 | 401/403 tests in user and product | done |
| 1.5 | Passwords stored hashed | 2 | user tests | done |
| 2.1 | Seller add/edit/remove products | 3 | Product service tests and smoke-product, plus a seller screen (`/seller/products`) with add, edit and remove, covered by `web/test/seller-products.test.jsx` and clicked through in Chrome on 2026-12-23: add a product, find it in the shop as a customer, change its price, remove it | done |
| 2.2 | Product fields: name, description, images, price, category, stock, variants | 3 | Product tests, plus the seller screen: name, description, price, category, stock, image links (up to 8) and one size/colour option with its own stock. A picture can now also come from the seller's own computer: `POST /api/products/images` takes base64 (PNG, JPEG or WebP, 1.5 MB cap), keeps the bytes and returns a URL, and `GET /api/products/images/:id` serves them with no token and a year's cache. `services/product/test/images.test.js` covers the limits and that the bytes come back identical; `web/test/seller-products.test.jsx` covers the file input. In Chrome on 2026-12-24 a 96x96 PNG uploaded from disk appeared on the product page | done |
| 2.3 | Categories and subcategories | 3 | categories tests | done |
| 2.4 | Search and filter: name, category, price, rating | 3, 4 | search tests, web search test | done |
| 2.5 | Reviews and ratings (purchased products) | 3, 5 | reviews tests incl. verified purchase, smoke-returns | done |
| 3.1 | Shopping cart | 5 | Order cart tests, smoke-order, web cart tests, and a Chrome run on 2026-12-23: the plus button stops at the stock on hand, a line another buyer took shows a warning and blocks checkout, and an empty cart is handled | done |
| 3.2 | Wishlist | 3, 4 | wishlist tests, web page tests | done |
| 3.3 | Related and trending products | 3, 4 | search tests, web shop test | done |
| 3.4 | Inventory tracking / stock updates | 3, 5 | Stock tests, order tests, smoke-order (stock drops on order, returns on cancel); checked in Chrome: a product sold to zero leaves an "in stock only" search and its own page says out of stock | done |
| 3.5 | Order summary with tax and shipping | 5, 8 | cart and settings tests | done (admin screen in Phase 8) |
| 4.1 | Place order with many items | 5 | order tests, smoke-order | done |
| 4.2 | Status: Pending, Confirmed, Shipped, Delivered, Cancelled | 5 | Lifecycle tests, plus a Chrome run: the seller's buttons move the order to Shipped then Delivered and an open customer page follows each change with no reload | done (live push updates: Phase 7) |
| 4.3 | Order history | 5 | order tests, web orders page | done |
| 4.4 | Seller order dashboard | 5 | lifecycle tests, web seller test | done |
| 4.5 | Cancellation and returns in a time window | 5, 9 | Cancel tests, order returns tests (window), smoke-returns, and a Chrome run through request → seller approve → admin approve → refund → customer sees Refunded. A return can be for part of a line: the buyer chooses a quantity per line and the refund is that many × price, without the tax share. A line stays returnable until every unit is back | done |
| 5.1 | Razorpay (test mode) | 6 | Payment unit tests, smoke-payment (practice mode); real Razorpay test keys not yet run | built, real keys untested |
| 5.2 | Cards, UPI, net banking, wallets | 6 | Razorpay checkout offers them (needs test keys to see) | untested (needs keys) |
| 5.3 | Payment status success/pending/failed | 6 | Payment tests | done |
| 5.4 | Invoice on success | 6 | Payment tests, web test (invoice page, print/save as PDF) | done |
| 5.5 | Refunds | 6, 9 | Payment tests, smoke-payment, smoke-returns | done |
| 5.6 | Webhooks | 6 | Payment tests (signature check, repeat-safe) | done |
| 6.1 | Live chat over WebSocket | 7 | Support chat tests, gateway test, smoke-support | done (own small WebSocket server, through the gateway) |
| 6.2 | Customer starts chat | 7 | Support tests, web test | done (also from an order page) |
| 6.3 | Support agent dashboard, many chats | 7 | Web test, smoke-support, live check | done (live alert for new chats). Chrome run: a reply sent from the dashboard appears on the customer's open chat page without a reload |
| 6.4 | Chat history | 7, 10 | Ticket tests; saved in MongoDB when MONGO_URL is set (run on Linux) | done |
| 6.5 | Tickets | 7 | Ticket tests | done (open, in progress, resolved, reopen) |
| 7.1 | Sales and revenue reports | 8 | analytics tests, smoke-analytics, Python report tests | done (revenue by day, average order, commission) |
| 7.2 | Seller performance | 8 | analytics API tests, web test | done (admin table and seller own dashboard) |
| 7.3 | Customer analytics | 8 | analytics tests | done (sign-ups per day, most active customers) |
| 7.4 | Product analytics, low-stock alerts | 8 | analytics tests, web test | done (best sellers, low-stock list, category performance) |
| 7.5 | Order analytics | 8 | analytics tests | done (status counts, average order value, delivered rate) |
| 7.6 | Revenue dashboard with charts | 8 | web test, and Chrome on 2026-12-24: the admin dashboard drew five bar charts from plain page elements (revenue for 14 days, orders by status, best sellers, category performance, sign-ups), each bar labelled with its value; a quiet day draws a 0% bar, which is the honest answer. Screenshot `audit-shots/admin-dashboard-*.png` | done |
| 8.1 | Admin: view, activate, deactivate users | 2, 8 | user tests, web test | done (Admin, Users tab) |
| 8.2 | Seller approval | 2, 8 | user tests, web test, smoke | done (Admin, approve button) |
| 8.3 | Product moderation | 3, 8 | product tests, and Chrome on 2026-12-24: Remove on a listing in the admin Catalogue tab (after its confirm) took the product out of the list, its own page then 404s and it is gone from search | done |
| 8.4 | Category management | 3, 8 | categories tests, and Chrome on 2026-12-24: a category typed into the admin form appeared in the list, and Delete removed it | done |
| 8.5 | Platform settings: tax, shipping, commission | 8 | order tests, web test, smoke-analytics | done (Admin, Platform settings) |
| 8.6 | Dispute resolution | 8, 9 | support disputes tests, smoke-returns, web tests | done |
| T.1 | Five microservices | 2 to 8 | user, product, order, payment, support-and-analytics, each in its own folder with its own tests, behind a gateway | done |
| T.2 | MongoDB with indexes | 10 | Run against a real MongoDB 7 (Linux): all smokes pass, data survives restart. Indexes on users, products, reviews, wishlists. Order, payment, support use write-behind snapshots (no extra indexes) | done on Linux; Windows/Atlas untested |
| T.3 | Event-driven order status updates | 5, 7 | The order service announces every recorded status change; `GET /orders/<id>/events` streams them as server-sent events behind the normal Authorization header, and the order page reloads when one arrives. Tests: `services/order/test/events.test.js`, `web/test/order-events.test.jsx`. A page that is closed still reads status on demand, and the stream does not replay missed events. Chat and ticket updates are live over WebSocket. Proved live on 2026-12-23: an open order page went from Confirmed to Shipped with no reload when the seller changed the status, and a new ticket appeared on an open support dashboard (docs/Audit_2026-12-23.md) | done (server and web, checked live) |
| T.4 | Docker per service, Docker Compose | 1 to 10 | A Dockerfile for each service, the gateway and the web app; docker-compose.yml starts all of them plus MongoDB and publishes the web app on 5173. The `docker` workflow builds every image, starts the stack, waits for health, checks the gateway and the nginx-served web app, and then has a buyer order and pay through the containers: green on main (run 7). That run found two real defects: compose never set ALLOW_MOCK_PAY, so no payment could complete without Razorpay keys, and the services only seeded demo data when NODE_ENV was not production, so the compose demo started with no demo accounts at all. Both fixed. `scripts/docker-config.test.js`, `scripts/docker-files.test.js` and `scripts/docker-smoke.js` keep it honest | proven in CI (images build and the stack pays) |
| T.5 | Env-based config, no secrets in git | all | .env.example, .gitignore | done |
| T.6 | API docs for each service | all | openapi.yaml for user, product, order, payment and support-and-analytics. `scripts/spec-coverage.test.js` reads each service's route table and its spec and fails when one has a route the other does not, in both directions, so this cannot drift again | done |
| T.7 | Database schema diagrams | 10 | docs/Schema.md (Mermaid diagrams, show on GitHub) | done |
| T.8 | Deployment guide | 10 | docs/Deployment_Guide.md (a plan; not run on those hosts) | written, untested |
| T.9 | Responsive React web app | 4 to 9 | 50 web tests, plus a real-browser audit in headless Chrome: customer 14 of 14 steps (sign up, search, product, cart with tax and shipping, order, payment, invoice, review, support chat), seller 3 of 3, admin 8 of 8, and a phone-width pass with no horizontal overflow. The browser flows are in `scripts/audit/`, so they can be re-run. Evidence in docs/Audit_2026-12-23.md | done in Chrome; Safari and Firefox not tested |
| T.10 | React Native mobile app | 11 | mobile logic and API tests (11) plus `mobile/test/compiles.test.js` (7); a real Android APK is now built by the `android` workflow (expo prebuild, Gradle, published to the `android-latest` release) and downloads from https://github.com/nadeem9986/marketplace-capstone/releases/download/android-latest/marketplace.apk - 57.8 MB, contains AndroidManifest.xml, classes.dex and the JS bundle with this app's screens in it. It is signed for sideloading, not with a Play key, and it points at the API address compiled into `mobile/src/config.js` (192.168.1.20:8080 by default, or `EXPO_PUBLIC_API_BASE` at build time). It has not been opened on a phone here, so the last mile is his | built and downloadable; opened on a device by him |
| T.11 | Python in the backend ("MERN + Python") | 8 | scripts/reports/daily_report.py with 7 tests. Run against a live stack on 2026-12-25: it wrote reports/<date>/ with summary.json and three CSVs, and a day with no sales now writes the header row instead of an empty file, so the output always opens as a table | done (Windows run untested) |
| D.1 | Demo scenarios and testing evidence | 10 | docs/Demo_Scenarios.md, and the smoke scripts | done |
