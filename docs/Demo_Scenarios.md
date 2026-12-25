# Demo scenarios

Start: `npm run dev` and `npm run web`, open http://localhost:5173. Password for all demo users: `Demo@12345`.
Users: customer@demo.local, seller@demo.local, admin@demo.local, support@demo.local.

## 1. Buy something (customer)
1. Log in as the customer. Search "bottle", open it, add it to the cart.
2. Cart: fill the address, **Place order**. On the order page press **Pay** (practice mode pays at once).
3. Show the invoice link and the status steps.

## 2. Seller ships it
1. Log in as the seller. **Incoming orders**: press **Mark shipped**, then **Mark delivered** on the same order.
2. **My sales** shows revenue and units for this seller only.

## 3. Return and refund (Use Case 5)
1. Customer: open the delivered order. Under the order is the **Return items** section: tick the line, set **How many** if the line has more than one unit (the refund for that quantity is shown as you change it, and it includes the tax charged on those units), write a reason, then **Request return**.
2. Seller: **Returns**, Approve.
3. Admin: **Admin > Returns > Approve and refund**.
4. Customer: the order shows the refunded amount, and says **Refunded** once every unit is back (Partially refunded while some units are still with the customer). The product page now accepts a **Verified purchase** review. Policy worth saying out loud in a demo: the tax on returned units comes back with them, the shipping charge does not.

## 4. Live support chat
1. Customer: **Help**, fill in the subject and **What is the problem?**, then **Start chat**. Support (second browser window): **Support dashboard**, open the chat, take it if it is unclaimed, and answer in the message box. Messages appear live.
2. Start a second chat with **This is a formal complaint** ticked: it arrives as a **Dispute**. Support opens it and presses **Mark resolved**, which asks for the resolution note; the note is kept on the ticket.

## 5. Admin view
Log in as admin: Dashboard charts, approve a new seller (register a seller first), change tax or return window, remove a product.

## 6. A seller adds a picture from their own computer
1. Log in as the seller, **My products**, **Add product**.
2. Next to the image links, **Picture from your computer**: pick a PNG or JPEG. The link the service returns appears in the image links box.
3. **Add product**, then open it in the shop: the picture is on the product page for anyone, signed in or not.

## 7. Your account
Any signed-in user: **Account** in the header. Change the name, the phone or the two preferences and press **Save changes**; reload and they are still there. Add an address with **Add address** and remove it again.

## 8. Python report
```
python scripts/reports/daily_report.py
```
Open the CSV files in the `reports` folder.
