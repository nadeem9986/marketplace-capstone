import csv
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import daily_report as r  # noqa: E402


def line(**o):
    return {"productId": "p1", "name": "Pan", "price": 300, "qty": 1, "sellerId": "s1", "status": "delivered", **o}


def order(**o):
    return {"id": "o", "status": "delivered", "paymentStatus": "paid", "createdAt": "2026-12-06T08:00:00Z", "total": 300, "items": [line()], **o}


ORDERS = [
    order(id="1", total=600, items=[line(qty=2)]),
    order(id="2", createdAt="2026-12-07T01:00:00Z", total=800, status="confirmed",
          items=[line(productId="p2", name="Shirt", price=500, sellerId="s2", status="confirmed"), line(status="confirmed")]),
    order(id="3", paymentStatus="unpaid", status="pending", total=999),
    order(id="4", status="cancelled", refundStatus="refunded", total=300, items=[line(status="cancelled")]),
]


class ReportTests(unittest.TestCase):
    def test_summary_counts_paid_and_not_refunded_only(self):
        s = r.compute(ORDERS)["summary"]
        self.assertEqual(s["revenue"], 1400)
        self.assertEqual(s["paid_orders"], 2)
        self.assertEqual(s["average_order_value"], 700)
        self.assertEqual(s["cancelled_orders"], 1)

    def test_days_are_sorted(self):
        days = r.compute(ORDERS)["sales_by_day"]
        self.assertEqual([d["date"] for d in days], ["2026-12-06", "2026-12-07"])
        self.assertEqual(days[1]["revenue"], 800)

    def test_top_products_and_sellers(self):
        res = r.compute(ORDERS)
        self.assertEqual(res["top_products"][0]["product"], "Pan")
        self.assertEqual(res["top_products"][0]["units"], 3)
        self.assertEqual([(s["seller"], s["revenue"]) for s in res["seller_performance"]], [("s1", 900), ("s2", 500)])
        self.assertEqual(res["seller_performance"][0]["delivered_percent"], 50.0)

    def test_empty_orders(self):
        res = r.compute([])
        self.assertEqual(res["summary"]["average_order_value"], 0.0)
        self.assertEqual(res["sales_by_day"], [])

    def test_files_are_written(self):
        with tempfile.TemporaryDirectory() as d:
            r.write_reports(r.compute(ORDERS), d)
            self.assertTrue(os.path.exists(os.path.join(d, "summary.json")))
            with open(os.path.join(d, "seller_performance.csv"), newline="") as f:
                self.assertEqual(len(list(csv.DictReader(f))), 2)

    def test_empty_day_still_writes_a_header(self):
        # A quiet day should open as a table with column names, not as an empty file that looks
        # like the job failed.
        with tempfile.TemporaryDirectory() as d:
            r.write_reports(r.compute([]), d)
            for name, columns in (("sales_by_day", "date,orders,revenue"),
                                  ("top_products", "product,units,revenue"),
                                  ("seller_performance", "seller,orders,units,revenue,delivered_percent")):
                with open(os.path.join(d, name + ".csv"), newline="") as f:
                    self.assertEqual(f.read().strip(), columns)

    def test_returns_reduce_revenue(self):
        o = order(id="r", total=900, refundedAmount=300, refundStatus="partial",
                  items=[line(status="returned"), line(productId="p2", price=600, sellerId="s2")])
        self.assertEqual(r.compute([o])["summary"]["revenue"], 600)


    def test_tables_agree_with_a_partial_refund(self):
        # A refunded order keeps its lines as delivered, so the product and seller
        # tables used to count the full price while the summary counted the net.
        o = order(id="pr", total=900, refundedAmount=300, refundStatus="partial",
                  items=[line(price=900, qty=1)])
        res = r.compute([o])
        self.assertEqual(res["summary"]["revenue"], 600)
        self.assertEqual(res["top_products"][0]["revenue"], 600)
        self.assertEqual(res["seller_performance"][0]["revenue"], 600)


    def test_a_partly_returned_line_sold_only_what_stayed(self):
        # One of two pans came back: the revenue said 300 while the unit counts still
        # said two, so the tables disagreed with each other.
        o = order(id="kr", total=600, refundedAmount=300, refundStatus="partial",
                  items=[line(qty=2, returnedQty=1)])
        res = r.compute([o])
        self.assertEqual(res["summary"]["revenue"], 300)
        self.assertEqual(res["top_products"][0]["units"], 1)
        self.assertEqual(res["top_products"][0]["revenue"], 300)
        self.assertEqual(res["seller_performance"][0]["units"], 1)
        self.assertEqual(res["seller_performance"][0]["revenue"], 300)

    def test_a_line_that_came_back_in_full_is_not_counted(self):
        o = order(id="all", total=300, refundedAmount=300, refundStatus="partial",
                  items=[line(qty=1, returnedQty=1)])
        res = r.compute([o])
        self.assertEqual(res["top_products"], [])
        self.assertEqual(res["seller_performance"], [])


if __name__ == "__main__":
    unittest.main()
