# HLD: Marketplace

## 1. Overview
A React web app talks to one front door: a small Node gateway that forwards each request to one of five back-end services. In the Docker image, nginx serves the built web app and forwards `/api` to that gateway, so the browser only ever sees one address. Each service owns its own data in MongoDB. Services trust each other through a signed login token (JWT).

The services are plain `node:http` servers with a hand-written router, not Express, and the analytics live in the support service as ordinary endpoints; the only Python is the daily report job in `scripts/reports/`.

## 2. Diagram
```mermaid
flowchart LR
  Browser[React web app] --> WEB[nginx: built web app + /api proxy]
  WEB --> GW[Node gateway]
  GW --> US[User service]
  GW --> PS[Product service]
  GW --> OS[Order service]
  GW --> PAY[Payment service]
  GW --> AS[Analytics and Support service]
  US --> DBU[(users DB)]
  PS --> DBP[(products DB)]
  OS --> DBO[(orders DB)]
  PAY --> DBPAY[(payments DB)]
  AS --> DBA[(chats and reports DB)]
  OS -->|check stock| PS
  OS -->|create payment| PAY
  PAY -->|webhook updates status| OS
  PAY --> RZP[Razorpay test]
  Browser -. WebSocket (chat, tickets) .-> AS
  Browser -. server-sent events (order status) .-> OS
```

## 3. Services
| Service | Job | Owns data | Called by |
|---|---|---|---|
| User | Register, login, JWT, roles, profile, addresses, seller approval, admin user control | users, addresses | Gateway, all services (token check) |
| Product | Catalog, categories, variants, stock, search, reviews, wishlist, uploaded product pictures | products, categories, reviews, wishlists, images | Gateway, Order |
| Order | Cart, orders, status, cancel, returns (whole or part of a line), seller order view, order event stream | carts, orders, returns | Gateway, Payment |
| Payment | Razorpay orders, webhook, invoices, refunds | payments, invoices | Order, Gateway |
| Analytics and Support | Reports and dashboards, live chat, tickets, disputes | chats, tickets, report snapshots | Gateway, browser (WebSocket) |

Platform settings (tax, shipping, commission) live in the User service under an admin-only settings collection. Other services read them by API.

## 4. How services talk
- Plain HTTP calls with the user's JWT passed along. Simple and easy to debug.
- Order status changes are pushed with server-sent events: `GET /api/orders/:id/events`, read with `fetch()` so the token stays in the `Authorization` header. Chat and tickets use a WebSocket, because they need both directions. Two paths on purpose: an order page only ever reads.
- Why not a message queue: more tools to learn and run. Add it only if needed.

## 5. Security
- Login gives a short-lived access token (JWT) with user id and role.
- Each service checks the token with a shared secret (from environment).
- Role middleware: customer, seller, admin, support.
- Razorpay webhook: verify the signature before trusting it.
- Rate limit on login. Input checks on every endpoint.

## 6. Data
One MongoDB database per service (separate databases on one free Atlas cluster). Services never read each other's database, only call each other's API.

Indexes, as they actually exist in the stores: a unique `id` on users, products, categories, orders, returns, payments, invoices, tickets and uploaded images; a unique `(productId, userId)` on reviews, so one review per buyer per product; a unique `(userId, productId)` on wishlists. Search, filtering and sorting run in the service over the documents it holds, not as MongoDB text or price indexes.

Uploaded product pictures are bytes in a product-service `images` collection, served from `GET /api/products/images/:id` with a long cache header and no token.

## 7. Tech stack
Decided in docs/decisions/0001. Short version: React + Vite web, Node.js services on `node:http` with a shared gateway, React Native (Expo) mobile app, MongoDB (Atlas free tier or local), Razorpay test mode, nginx for the built web app, Docker Compose for the whole stack, and one Python script for the daily report.

## 8. Observability
JSON logs with a request id passed between services. A /health endpoint on every service. Docker image tagged with the git commit.

## 9. Deployment
Local: Docker Compose, which the `docker` workflow builds and starts on every push. Online (free): web on Vercel or Netlify with an `/api` rewrite, services on Render free (sleeps when idle), MongoDB Atlas M0. Config from environment variables only. The Android app builds in CI and is published as a release asset.

## 10. Risks
- Free tiers have limits and cold starts.
- Image storage: use Cloudinary free tier, or store small images in the database for the demo.
- Many services slow local laptops. Run only what you need while developing.
