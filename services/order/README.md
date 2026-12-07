# Order service

Shopping cart, orders, order status, cancellation and platform settings (tax, shipping).
Data is kept in memory for now. It asks the Product service for current prices and to reserve or give back stock.

## Run and test (Windows cmd or PowerShell)
```
cd services\order
npm test
```
Normally you start everything from the project root with `npm run dev`.

## Settings
| Name | Meaning |
| --- | --- |
| PORT | Port to listen on (default 3000) |
| JWT_SECRET | Same as the user service. Required in production. |
| INTERNAL_KEY | Shared password for service-to-service calls. Required in production. |
| PRODUCT_SERVICE_URL | Where the Product service is (default http://localhost:3002) |

## Rules
- Prices in an order are copied when you order, so later price changes do not change old orders.
- Stock is reserved for the whole order or not at all. Cancelling before shipping gives the stock back.
- Status: pending (waiting for payment), confirmed (paid), shipped, delivered, cancelled. With several sellers in one order, each seller moves their own items and the order shows the slowest one.
- Only the Payment service (with the internal key) can mark an order paid. The gateway blocks every `/internal/...` path from outside.
- Tax 18 percent, shipping 50 under 999 (free above). Admin can change these (`PUT /settings`).

Endpoints: see `docs/openapi.yaml`.
