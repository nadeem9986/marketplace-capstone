# Product service

Categories, products (with size/colour variants), search, reviews, wishlist and stock control.
Data is kept in memory for now (lost when you stop it). A database store comes in the hardening phase.

## Run and test (Windows cmd or PowerShell)

```
cd services\product
npm test
```

Run it alone: `set PORT=3002` then `node src\server.js` (PowerShell: `$env:PORT=3002; node src/server.js`).
Normally you run everything from the project root with `npm run dev`.

## Settings

| Name | Meaning |
| --- | --- |
| PORT | Port to listen on (default 3000) |
| JWT_SECRET | Must be the same as the user service so login tokens are accepted. Required in production. |
| INTERNAL_KEY | Password for the `/internal/...` stock endpoints that only the Order service may call. Required in production. |

## Who can do what

| Action | Who |
| --- | --- |
| Browse, search, read reviews | everyone |
| Create / rename / delete categories | admin |
| Create product | approved seller |
| Edit / remove a product | the seller who owns it, or an admin |
| Review a product (once, 1 to 5 stars) | customer |
| Wishlist | customer |
| Reserve / release stock | Order service (internal key) |

Full list of endpoints: `docs/openapi.yaml`. Errors always look like `{ "error": { "code", "message" } }`.
