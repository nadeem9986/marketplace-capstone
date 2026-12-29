"""Batch report job (Python, standard library only: nothing to install).

What it does: logs in as the admin, downloads every order, works out the business
numbers, and writes files you can open in Excel:
  reports/<date>/summary.json
  reports/<date>/sales_by_day.csv
  reports/<date>/top_products.csv
  reports/<date>/seller_performance.csv

Run it (the system must be running: npm run dev):
  Windows:  python scripts\\reports\\daily_report.py
            (if "python" is not found, try:  py scripts\\reports\\daily_report.py)
Settings (optional, environment variables): BASE (default http://localhost:8080/api),
REPORT_EMAIL and REPORT_PASSWORD (default: the demo admin), REPORT_DIR (default: reports).
"""
import csv
import datetime
import json
import os
import sys
import urllib.error
import urllib.request

BASE = os.environ.get("BASE", "http://localhost:8080/api")


def counts_as_sale(order):
    """Paid and not fully refunded."""
    return order.get("paymentStatus") == "paid" and order.get("refundStatus") != "refunded"


def net(order):
    """Order total minus money already refunded (partial refunds for returns)."""
    return max(0, round(order["total"] - (order.get("refundedAmount") or 0), 2))


def kept(line):
    """How many copies of this line the customer kept: a partly returned line only sold the rest."""
    return max(0, int(line.get("qty") or 0) - int(line.get("returnedQty") or 0))


def live_lines(order):
    return [i for i in order.get("items", []) if i.get("status") not in ("cancelled", "returned")]


def compute(orders):
    """Turns a list of orders into the report tables. Pure function: easy to test."""
    sales = [o for o in orders if counts_as_sale(o)]
    by_day, products, sellers = {}, {}, {}
    for o in sales:
        day = o["createdAt"][:10]
        d = by_day.setdefault(day, {"date": day, "orders": 0, "revenue": 0.0})
        d["orders"] += 1
        d["revenue"] = round(d["revenue"] + net(o), 2)
        seen = set()
        lines = live_lines(o)
        # A partially refunded order still shows its lines as delivered, so counting
        # them at full price made the product and seller tables add up to more than the
        # revenue in the summary. Each line carries its share of what the order
        # actually earned: net(order) spread over the lines it still has.
        gross = sum(i["price"] * kept(i) for i in lines)
        share = (net(o) / gross) if gross else 0.0
        for i in lines:
            # Units are the copies that stayed, not what was ordered: a line that came back
            # in part read as two sold while its revenue said one, so the tables did not
            # agree with each other or with the summary.
            units = kept(i)
            if units < 1:
                continue
            amount = round(i["price"] * units * share, 2)
            p = products.setdefault(i["productId"], {"product": i["name"], "units": 0, "revenue": 0.0})
            p["units"] += units
            p["revenue"] = round(p["revenue"] + amount, 2)
            s = sellers.setdefault(i["sellerId"], {"seller": i["sellerId"], "orders": 0, "units": 0, "revenue": 0.0, "lines": 0, "delivered": 0})
            s["units"] += units
            s["revenue"] = round(s["revenue"] + amount, 2)
            s["lines"] += 1
            if i.get("status") == "delivered":
                s["delivered"] += 1
            if i["sellerId"] not in seen:
                s["orders"] += 1
                seen.add(i["sellerId"])
    seller_rows = []
    for s in sellers.values():
        rate = round(100.0 * s["delivered"] / s["lines"], 2) if s["lines"] else 0.0
        seller_rows.append({"seller": s["seller"], "orders": s["orders"], "units": s["units"], "revenue": s["revenue"], "delivered_percent": rate})
    revenue = round(sum(net(o) for o in sales), 2)
    summary = {
        "total_orders": len(orders),
        "paid_orders": len(sales),
        "revenue": revenue,
        "average_order_value": round(revenue / len(sales), 2) if sales else 0.0,
        "cancelled_orders": sum(1 for o in orders if o.get("status") == "cancelled"),
    }
    return {
        "summary": summary,
        "sales_by_day": sorted(by_day.values(), key=lambda r: r["date"]),
        "top_products": sorted(products.values(), key=lambda r: (-r["units"], -r["revenue"])),
        "seller_performance": sorted(seller_rows, key=lambda r: -r["revenue"]),
    }


def write_reports(result, folder):
    os.makedirs(folder, exist_ok=True)
    with open(os.path.join(folder, "summary.json"), "w", encoding="utf-8") as f:
        json.dump(result["summary"], f, indent=2)
    # The columns each file has, so a day with no sales still opens as a table with a header
    # instead of an empty file that looks like the job failed.
    columns = {
        "sales_by_day": ["date", "orders", "revenue"],
        "top_products": ["product", "units", "revenue"],
        "seller_performance": ["seller", "orders", "units", "revenue", "delivered_percent"],
    }
    for name in ("sales_by_day", "top_products", "seller_performance"):
        rows = result[name]
        path = os.path.join(folder, name + ".csv")
        with open(path, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=columns[name])
            w.writeheader()
            w.writerows(rows)
    return folder


def call(path, method="GET", body=None, token=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method)
    req.add_header("content-type", "application/json")
    if token:
        req.add_header("authorization", "Bearer " + token)
    with urllib.request.urlopen(req, timeout=15) as res:
        return json.loads(res.read().decode() or "null")


def main():
    email = os.environ.get("REPORT_EMAIL", "admin@demo.local")
    password = os.environ.get("REPORT_PASSWORD", "Demo@12345")
    try:
        token = call("/users/login", "POST", {"email": email, "password": password})["token"]
        orders = call("/orders/admin/all", token=token)["orders"]
    except (urllib.error.URLError, OSError) as e:
        print("Could not reach the system. Is `npm run dev` running?", e)
        return 1
    except urllib.error.HTTPError as e:
        print("The system said no:", e.code)
        return 1
    result = compute(orders)
    folder = os.path.join(os.environ.get("REPORT_DIR", "reports"), datetime.date.today().isoformat())
    write_reports(result, folder)
    s = result["summary"]
    print("Report written to", folder)
    print("Orders: %d (paid %d), revenue Rs %.2f, average order Rs %.2f" % (s["total_orders"], s["paid_orders"], s["revenue"], s["average_order_value"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
