# BRD: Marketplace

## 1. Purpose
An online marketplace like a small Flipkart. Sellers list products. Customers search, add to cart, pay and track orders. Admins approve sellers and watch the numbers. Support staff chat live with customers. This is a training capstone, so payments are Razorpay test mode only (no real money).

## 2. Users and roles
| Role | Who they are | What they need |
|---|---|---|
| Customer | Buys products | Find products, cart, pay, track order, return, chat with support |
| Seller | Sells products | List products, manage stock, see and update orders, see sales |
| Admin | Runs the platform | Approve sellers, remove bad listings, manage categories, settings, reports |
| Support agent | Answers customers | See open chats, reply live, close tickets |

## 3. Problems today
- Sellers have no single place to reach buyers.
- Buyers cannot compare, review or track in one flow.
- Owners cannot see sales, stock or support load.

## 4. Goals and how we measure them
- Goal: a customer can buy end to end. Measure: browse, cart, pay (test), see order status, in one demo run.
- Goal: sellers run their shop. Measure: add product, receive order, mark shipped.
- Goal: support works live. Measure: customer message reaches agent in under 2 seconds.
- Goal: owners see business numbers. Measure: dashboard totals match the orders in the database.

## 5. Features
| ID | Feature | Priority | Role |
|---|---|---|---|
| F1 | Register, login (JWT), roles, profile and addresses | Must | All |
| F2 | Seller product CRUD with images, variants (size, color), stock | Must | Seller |
| F3 | Categories and subcategories, search, filter by price and rating | Must | Customer |
| F4 | Cart, order summary with tax and shipping | Must | Customer |
| F5 | Place order, status: Pending, Confirmed, Shipped, Delivered, Cancelled | Must | Customer, Seller |
| F6 | Razorpay test payment, status tracking, webhook | Must | Customer |
| F7 | Seller approval by admin | Must | Admin, Seller |
| F8 | Admin: users, categories, product moderation, tax, shipping, commission | Must | Admin |
| F9 | Reviews and ratings on purchased products | Should | Customer |
| F10 | Wishlist, related products | Should | Customer |
| F11 | Invoice (PDF) after payment | Should | Customer |
| F12 | Cancel, return, refund (Razorpay test refund) | Should | Customer, Seller, Admin |
| F13 | Live support chat (WebSocket), agent dashboard, history, tickets | Should | Customer, Support |
| F14 | Analytics dashboards: sales, sellers, customers, products, orders | Should | Admin, Seller |
| F15 | Email notifications, coupons | Could | All |
| F16 | Mobile app (React Native) | Later, after web | Customer |

## 6. Out of scope (for now)
- React Native mobile app (same APIs, built after web works).
- Real payments, real shipping partners, SMS.
- Multi-language, seller subscription plans.

## 7. Rules and limits
- Cost: zero. Free tiers only.
- Razorpay: test keys only. Keys live in environment files that are not in git.
- Passwords stored hashed. Roles checked on the server, not only in the UI.
- Do not store card details. Razorpay handles them.

## 8. Risks and open questions
- Free hosting sleeps when idle (slow first request). Fine for a demo.
- Five services is a lot of work for 2 weeks. Plan builds the money path first.
- Open: must the web app run as 5 separate services, or is one backend allowed? The PDF says 5 services, so we plan 5.
- Open: which one does Ramkumar grade first: demo flows or documents?

## 9. Done means
- All four roles can do their jobs in the web app.
- A test Razorpay payment completes and the order updates by webhook.
- Chat works between a customer and an agent.
- Dashboards match database numbers.
- `docker compose up` starts everything. Each service has tests and a README.
