# Demo scenarios

Start: `npm run dev` and `npm run web`, open http://localhost:5173. Password for all demo users: `Demo@12345`.
Users: customer@demo.local, seller@demo.local, admin@demo.local, support@demo.local.

## 1. Buy something (customer)
1. Log in as the customer. Search "bottle", open it, add it to the cart.
2. Cart: fill the address, **Place order**. On the order page press **Pay** (practice mode pays at once).
3. Show the invoice link and the status steps.

## 2. Seller ships it
1. Log in as the seller. **Incoming orders**: mark Shipped, then Delivered.
2. **My sales** shows revenue and units for this seller only.

## 3. Return and refund (Use Case 5)
1. Customer: open the delivered order, **Return items**, tick the line, set **How many** if the line has more than one unit, write a reason, send. The refund line under the item shows what that quantity is worth.
2. Seller: **Returns**, Approve.
3. Admin: **Admin > Returns > Approve and refund**.
4. Customer: the order shows Partially refunded with the refunded amount, and the line says Returned once every unit is back. The product page now accepts a **Verified purchase** review.

## 4. Live support chat
1. Customer: **Help**, start a chat. Support (second browser window): **Support dashboard**, take the chat and answer. Messages appear live.
2. Tick **formal complaint** to make it a dispute. Support closes it with a resolution note.

## 5. Admin view
Log in as admin: Dashboard charts, approve a new seller (register a seller first), change tax or return window, remove a product.

## 6. A seller adds a picture from their own computer
1. Log in as the seller, **My products**, **Add product**.
2. Next to the image links, **Picture from your computer**: pick a PNG or JPEG. The link the service returns appears in the image links box.
3. **Add product**, then open it in the shop: the picture is on the product page for anyone, signed in or not.

## 7. Your account
Any signed-in user: **Account** in the header. Change the name, the phone or the two preferences and save; reload and they are still there. Add an address and remove it again.

## 8. Python report
```
python scripts\reports\daily_report.py
```
Open the CSV files in the `reports` folder.
