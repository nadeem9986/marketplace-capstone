# Phase 10: Hardening (MongoDB, schema, deployment, demo)

## What this phase adds (plain words)
- **MongoDB for every service.** Set one setting and all services save their data in MongoDB, so a restart keeps everything. Without it they still run in memory (good for quick tests).
  - User and Product services use real database stores (one collection per kind of data).
  - Order, Payment and Support services keep working data in memory and save changes to MongoDB every half second and when they stop ("write-behind"). After a restart everything is loaded back. A crash can lose up to about half a second of changes. This is a stated trade-off for a capstone.
  - Stock changes in the Product service now run one at a time, so two buyers cannot both take the last item.
  - The demo catalogue is seeded only once, not on every restart.
- **Schema diagrams**: `docs/Schema.md`.
- **Deployment guide**: `docs/Deployment_Guide.md` (free tiers).
- **Demo scenarios**: `docs/Demo_Scenarios.md`, click-by-click scripts for the main use cases.

## Run with MongoDB on Windows (no Docker)
1. Install MongoDB Community Server (free): https://www.mongodb.com/try/download/community. Choose "Complete" and tick "Install MongoDB as a Service". It then runs on `mongodb://127.0.0.1:27017`.
   (Or use a free MongoDB Atlas cluster and use its connection string instead.)
2. In the project folder:
```
npm run install:services
set DEV_MONGO_URL=mongodb://127.0.0.1:27017
npm run dev
```
PowerShell: `$env:DEV_MONGO_URL="mongodb://127.0.0.1:27017"`.
3. In the logs each service says `"store":"mongodb"`. Stop with Ctrl+C, start again, log in: your orders and products are still there.
4. Look at the data: install MongoDB Compass (free) and open the same address. Databases: `user_db`, `product_db`, `order_db`, `payment_db`, `support_db`.

`DEV_MONGO_URL` is only for local `npm run dev`. With Docker Compose the address is already set in `docker-compose.yml`.

## What was tested
- All unit tests still pass without MongoDB (memory mode).
- On Linux, with a real MongoDB 7 server: every smoke test passed (user, product, order, payment, support, analytics, returns). Then all services were stopped and started again: returns, products, tickets and payments were all still there, and the demo catalogue was not seeded twice.

## Not tested yet
- Docker Compose (no Docker here). The Dockerfiles and compose file are checked by reading only.
- MongoDB on Windows and Atlas.
- Many users at once (write-behind scans all items every half second, fine for thousands of records, not millions).
