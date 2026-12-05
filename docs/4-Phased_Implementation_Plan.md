# Phased implementation plan: Marketplace (web first)

Principle: build the money path first (login, products, cart, order, pay), then the extras. Every phase ends with something you can run and see.

## Phase 0: Documents (now)
- Tasks: BRD, HLD, this plan, tech decision. Nadeem reviews and answers the open questions.
- Done when: Nadeem says the BRD matches the PDF and approves the plan.

## Phase 1: Foundation
- Tasks: repo layout, docker-compose (MongoDB, Nginx), a hello service with /health, JSON logs with request id, one test, one Dockerfile. All other services copy it.
- Done when: `docker compose up` starts everything and /health answers through Nginx.

## Phase 2: User service
- Tasks: register, login, JWT, roles, profile, addresses, seed users (one per role), openapi.yaml, tests.
- Done when: Postman collection logs in as each role and a protected route rejects the wrong role.

## Phase 3: Product service
- Tasks: categories, product CRUD (seller), variants, stock, search and filters, seller approval flow with User service.
- Done when: an approved seller adds a product and a customer finds it by search and price filter.

## Phase 4: Web app, browsing and auth
- Tasks: React app: sign up and login, role-aware menus, product list, search, filters, product page, seller product screens.
- Done when: in the browser a seller lists a product and a customer sees it. Loading, empty and error states exist.

## Phase 5: Order service and checkout
- Tasks: cart, order summary (tax, shipping), place order, stock check, status flow, order history, seller order screen.
- Done when: a customer places an order and the seller moves it to Shipped; stock goes down.

## Phase 6: Payment service
- Tasks: Razorpay test order, checkout in web app, webhook with signature check, payment status, invoice, test refund.
- Done when: a test payment succeeds, the webhook marks the order Confirmed, and an invoice downloads.

## Phase 7: Support chat
- Tasks: WebSocket chat, customer start from order page, agent dashboard, history, tickets.
- Done when: a message typed by a customer shows on the agent screen live and is saved.

## Phase 8: Admin and analytics
- Tasks: admin screens (users, sellers, moderation, categories, settings), reports and charts.
- Done when: dashboard totals equal the numbers from a database query.

## Phase 9: Returns, reviews, wishlist
- Tasks: return and refund flow, reviews, wishlist, related products.
- Done when: use case 5 (return and refund) runs end to end.

## Phase 10: Hardening and release
- Tasks: security pass, end-to-end tests of the 5 demo scenarios, API docs, DB diagrams, deployment guide, deploy on free tiers, runbook.
- Done when: all 5 demo scenarios run on the deployed site.

## After web: mobile
React Native app using the same APIs. Only after Phase 10.

## Per-phase habit
Write the spec first, build, test, update openapi.yaml, update the README, commit, tag.
