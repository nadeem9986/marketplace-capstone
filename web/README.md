# Web app (React + Vite)

The shop front end. It talks only to the gateway (`/api/...`), the same API the mobile app will use.

## Run (Windows cmd or PowerShell)

From the project root, once:
```
npm run install:web
```
Then use two windows:
```
npm run dev
```
```
npm run web
```
Open http://localhost:5173 . If the gateway is not on port 8080, set `GATEWAY_URL` first
(cmd: `set GATEWAY_URL=http://localhost:9000`, PowerShell: `$env:GATEWAY_URL="http://localhost:9000"`).

Demo logins (local only, password `Demo@12345`): `customer@demo.local`, `seller@demo.local`, `admin@demo.local`, `support@demo.local`.

## Test and build
```
cd web
npm test
npm run build
```

## What is in it
- `src/api.js`: one fetch helper (token, errors, query strings)
- `src/auth.jsx`: login state shared by all pages
- `src/pages/`: Home (search, filters, trending), ProductPage (variants, reviews, related), Login, Register, Wishlist
