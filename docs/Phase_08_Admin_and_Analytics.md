# Phase 8: Admin screens, analytics and the Python report job

## What this phase adds (plain words)
- **Admin page** (log in as `admin@demo.local`, menu "Admin") with four tabs:
  - **Dashboard**: revenue, paid orders, average order, delivered rate, platform commission, bar charts (revenue by day, orders by status, best sellers, category sales), seller table, low-stock list, sign-ups, most active customers.
  - **Users and sellers**: see everyone, activate or deactivate, approve new sellers.
  - **Platform settings**: tax, shipping charge, free-shipping limit, commission, return window.
  - **Catalogue**: add or delete categories, remove bad product listings.
- **Seller dashboard** ("My sales"): a seller sees only their own revenue, units, delivered rate and best sellers.
- **Python report job**: writes CSV and JSON files you can open in Excel.
- Fixes: the demo seller now really owns the demo products (it did not before), and the dev login limit is raised so you can run several smoke scripts in a row.

## How the numbers are counted
Revenue counts only orders that are **paid and not fully refunded**. Cancelled items are left out. A seller's revenue is the value of their own items, not the whole order. Commission = revenue x commission %.

## Run it (Windows)
```
git pull
npm run install:web
npm test
npm run dev
```
Second window:
```
node scripts\smoke-analytics.js
npm run web
```
Open http://localhost:5173, log in as admin, open **Admin**. To see charts with data, first place and pay an order as the customer (Phase 6 steps).

### Python report
```
python scripts\reports\daily_report.py
```
If `python` is not found, try `py scripts\reports\daily_report.py`. Python is optional: only this job needs it. Output goes to `reports\<today's date>\` (summary.json, sales_by_day.csv, top_products.csv, seller_performance.csv). Tests for it run inside `npm test` when Python is installed, otherwise that step is skipped and says so.

## Tests
Support service: 25 (analytics maths, admin-only API, seller privacy). Order: internal order list. Web: 5 new. Python: 5 tests. `scripts/smoke-analytics.js`: 10 checks through the real services.

## Not yet tested
Charts in a real browser, large data volumes, MongoDB, running the Python job on your Windows machine.
