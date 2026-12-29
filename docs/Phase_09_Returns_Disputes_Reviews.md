# Phase 9: Returns, refunds, disputes and verified reviews

## What this phase adds (plain words)
- **Returns (Use Case 5).** A customer opens a delivered order and uses **Return items**: picks the items, gives a reason, and can add up to 3 photo links. Rules: only delivered items, only inside the return window (set by the admin in Platform settings, default 7 days), one request per item.
- **Three steps.** 1) The seller of those items says yes or no (menu **Returns**). 2) The admin makes the final decision (**Admin > Returns > Approve and refund**). 3) The refund is paid back through the payment service, only for the value of the returned items. If the refund fails, the admin presses **Retry refund**.
- **After the refund.** The items become **Returned**, stock goes back on the shelf, the order shows the refunded amount, and when every item is returned the whole order shows **Returned**.
- **Partial refunds.** The payment service now tracks how much of a payment was refunded (`paid`, `partially_refunded`, `refunded`). The refund amount always comes from the approved return, never from what the browser sends.
- **Reports.** Revenue now subtracts partial refunds and ignores returned items (web dashboard, seller dashboard and the Python report).
- **Verified reviews.** Only customers who bought and kept the product can review it. Reviews show a **Verified purchase** badge. Others get "Only customers who bought this product can review it".
- **Disputes.** On the Support page a customer can tick **This is a formal complaint**. A seller has a **Disputes** page to open a dispute. Disputes show a badge, and support or admin must write a resolution note to close them. The note shows on the ticket.

## Run it (Windows)
```
git pull
npm run install:web
npm test
npm run dev
```
Second window:
```
node scripts\smoke-returns.js
npm run web
```
If port 8080 is busy: `set GATEWAY_PORT=9000` and `set BASE=http://localhost:9000/api` (PowerShell: `$env:GATEWAY_PORT=9000`).

## Try it by hand in the browser
1. Log in as `customer@demo.local` (password `Demo@12345`), buy something, pay (practice mode).
2. Log in as `seller@demo.local`, **Incoming orders**, mark it shipped then delivered.
3. Back as the customer: open the order, **Return items**, send the request.
4. As the seller: **Returns**, approve.
5. As `admin@demo.local`: **Admin > Returns > Approve and refund**.
6. As the customer: the order shows Returned and the refund amount. Now the product page lets this customer write a **verified** review.

## Tests
Order service: 8 return tests. Payment: 9 in the refund and webhook file. Product: 5 in the reviews and wishlist file. Support: 11 analytics tests plus 3 dispute tests. Python: 10 in the report file. Web: 9 on the returns pages. `scripts/smoke-returns.js`: 17 checks through the real services.

## Not tested yet
- A real browser click-through (web tests use a fake server).
- Real Razorpay refunds (only practice mode refunds were run).
- Shipping is not refunded on a return; the tax on the returned lines is, because the customer paid it on goods they no longer have.
