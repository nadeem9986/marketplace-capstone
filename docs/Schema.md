# Data schema

Each service owns its own database. Services never read another service's database. They talk over HTTP.

```mermaid
erDiagram
  USER ||--o{ ADDRESS : has
  USER {
    string id
    string email UK
    string name
    string role "customer|seller|admin|support"
    string status "active|pending_approval|inactive"
    string passwordHash
  }
  CATEGORY ||--o{ PRODUCT : holds
  CATEGORY ||--o{ CATEGORY : parent
  PRODUCT ||--o{ REVIEW : gets
  PRODUCT {
    string id
    string sellerId
    string name
    number price
    number stock
    array variants
    number ratingAvg
    string status
  }
  REVIEW {
    string productId
    string userId
    number rating
    bool verifiedPurchase
  }
  WISHLIST {
    string userId
    string productId
  }
```

```mermaid
erDiagram
  ORDER ||--|{ ORDER_ITEM : contains
  ORDER ||--o{ RETURN_REQUEST : may_have
  ORDER {
    string id
    string number
    string customerId
    string status
    string paymentStatus
    string refundStatus "partial|refunded"
    number refundedAmount
    number total
  }
  ORDER_ITEM {
    string id
    string productId
    string sellerId
    number qty
    number price
    string status "pending|confirmed|shipped|delivered|cancelled|returned"
  }
  RETURN_REQUEST {
    string id
    string orderId
    array items
    number amount
    string status "requested|seller_approved|seller_rejected|approved|rejected|refunded"
  }
  CART {
    string userId
    array items
  }
  SETTINGS {
    number taxPercent
    number shippingFlat
    number freeShippingOver
    number commissionPercent
    number returnWindowDays
  }
```

```mermaid
erDiagram
  PAYMENT ||--o{ REFUND : has
  PAYMENT ||--o| INVOICE : makes
  PAYMENT {
    string orderId
    number amountPaise
    number refundedPaise
    string status "created|paid|failed|partially_refunded|refunded"
  }
  REFUND {
    string id
    string orderId
    string returnId
    number amount
  }
  TICKET ||--|{ MESSAGE : holds
  TICKET {
    string id
    string number
    string type "support|dispute"
    string status "open|in_progress|resolved"
    string resolution
  }
```

## Collections by service
| Service | Database | Collections |
| --- | --- | --- |
| User | user_db | users |
| Product | product_db | categories, products, reviews, wishlists |
| Order | order_db | carts, orders, returns, settings |
| Payment | payment_db | payments, invoices, refunds, seen_events |
| Support and analytics | support_db | tickets (analytics has no data of its own: it reads the other services) |

Order items, addresses and ticket messages are stored inside their parent document.
