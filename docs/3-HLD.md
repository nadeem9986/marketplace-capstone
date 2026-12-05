# HLD: Marketplace

## 1. Overview
A React web app talks to one front door (API gateway, Nginx). The gateway sends each request to one of five small back-end services. Each service owns its own data in MongoDB. Services trust each other through a signed login token (JWT).

## 2. Diagram
```mermaid
flowchart LR
  Browser[React web app] --> GW[Nginx gateway]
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
  Browser -. WebSocket .-> AS
```

## 3. Services
| Service | Job | Owns data | Called by |
|---|---|---|---|
| User | Register, login, JWT, roles, profile, addresses, seller approval, admin user control | users, addresses | Gateway, all services (token check) |
| Product | Catalog, categories, variants, stock, search, reviews, wishlist | products, categories, reviews | Gateway, Order |
| Order | Cart, orders, status, cancel, returns, seller order view | carts, orders, returns | Gateway, Payment |
| Payment | Razorpay orders, webhook, invoices, refunds | payments, invoices | Order, Gateway |
| Analytics and Support | Reports and dashboards, live chat, tickets | chats, tickets, report snapshots | Gateway, browser (WebSocket) |

Platform settings (tax, shipping, commission) live in the User service under an admin-only settings collection. Other services read them by API.

## 4. How services talk
- Plain HTTP calls with the user's JWT passed along. Simple and easy to debug.
- Order status changes are pushed to the browser over the same WebSocket as chat (Phase 7), to keep one real-time path.
- Why not a message queue: more tools to learn and run. Add it only if needed.

## 5. Security
- Login gives a short-lived access token (JWT) with user id and role.
- Each service checks the token with a shared secret (from environment).
- Role middleware: customer, seller, admin, support.
- Razorpay webhook: verify the signature before trusting it.
- Rate limit on login. Input checks on every endpoint.

## 6. Data
One MongoDB database per service (separate databases on one free Atlas cluster). Services never read each other's database, only call each other's API. Indexes: products by text, category, price; orders by user and seller; chats by conversation.

## 7. Tech stack
Decided in docs/decisions/0001. Short version: React + Vite web, Node.js + Express services, Python (FastAPI) for analytics, MongoDB Atlas free, Nginx, Docker Compose.

## 8. Observability
JSON logs with a request id passed between services. A /health endpoint on every service. Docker image tagged with the git commit.

## 9. Deployment
Local: Docker Compose. Online (free): web on Cloudflare Pages or Vercel, services on Render free (sleeps when idle), MongoDB Atlas M0. Config from environment variables only.

## 10. Risks
- Free tiers have limits and cold starts.
- Image storage: use Cloudinary free tier, or store small images in the database for the demo.
- Many services slow local laptops. Run only what you need while developing.
