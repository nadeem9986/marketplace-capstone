# Phase 6: Payments (Razorpay test mode), invoices, refunds, webhooks

## What this phase adds (plain words)
- **Payment service** (port 3004, `/api/payments/...`): starts a payment for an order, checks the payment is real, makes an invoice, handles refunds, and listens for Razorpay's webhooks.
- **Two modes**
  - **Practice mode** (default, needs nothing): a pretend Razorpay. Clicking "Pay" instantly succeeds. Use this to try everything.
  - **Razorpay test mode**: real Razorpay checkout window with test cards. Needs your Razorpay TEST keys (they start with `rzp_test_`). Live keys are refused by the code.
- **Web app**: "Pay" button on the order page, and an invoice page you can print or save as PDF.
- **Order service**: new internal call so the Payment service can mark an order refunded.

## How a payment works
1. Customer clicks **Pay**. The payment service asks the order service for the order and reads the **total from there** (the browser can never choose the price).
2. It opens a Razorpay order for that exact amount (in paise).
3. Razorpay's window collects the payment and gives the browser an id and a **signature**.
4. The browser sends them to `/api/payments/verify`. The service recomputes the signature with the secret key. Only a match marks the order **paid** (and confirms its items) and creates the invoice.
5. Razorpay also calls `/api/payments/webhook` by itself. Its signature is checked too. Doing both steps is safe: the order is paid only once.

## Run it (Windows)
```
git pull
npm run install:web
npm test
npm run dev
```
In a second window:
```
node scripts\smoke-payment.js
npm run web
```
Open http://localhost:5173, log in as `customer@demo.local` / `Demo@12345`, add a product, check out, open the order, click **Pay**, then **View invoice**.

Refund: log in as admin and call `POST /api/payments/refund` with `{ "orderId": "..." }` (an admin screen comes in Phase 8).

## Using real Razorpay test keys (later)
Put your test keys in a `.env` file (never commit it): `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`. Restart `npm run dev` with them set. The health page `/api/payments/health` then shows `razorpay-test`. For webhooks on your own computer you need a tunnel; this is optional.

## Safety rules built in
- Amount always comes from the order, never from the browser.
- Wrong or reused signature: rejected, nothing marked paid.
- Customers can only pay their own orders. Only admins refund. A refund happens once.
- Practice-mode "pay" route does not exist when real keys are set.

## Tests
`services/payment`: 17 tests (amounts, ownership, signatures, webhooks, repeats, refunds). Order service: refund endpoint test. Web: payment flow test. `scripts/smoke-payment.js`: 10 checks through the real services.

## Not yet tested
Real Razorpay test keys, real checkout window, real webhook delivery from Razorpay, MongoDB storage (payments are kept in memory for now and are lost on restart).
