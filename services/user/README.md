# User service

Registration, login (JWT), roles (customer, seller, admin, support), profile, addresses, seller approval, admin user control.
API: docs/openapi.yaml

Layers: `src/app.js` (HTTP and role checks) -> `src/userService.js` (business rules) -> `src/store/` (memory or MongoDB).

## Run (Windows, from the project root, no Docker, no install needed)
```
npm run dev
```
This starts the user service with the in-memory store (data is lost on restart) and demo users. Demo password for all: `Demo@12345` (local only):
admin@demo.local, support@demo.local, seller@demo.local, customer@demo.local

## Test
```
npm test
```
Or only this service: `cd services\user` then `npm test`.

## Settings (environment variables)
| Name | Meaning |
|---|---|
| JWT_SECRET | Secret that signs tokens. At least 16 characters. Required when NODE_ENV=production. |
| MONGO_URL | If set, use MongoDB (needs `npm install` in this folder). If not set, memory store. |
| ADMIN_EMAIL, ADMIN_PASSWORD | Creates the first admin on start. |
| SEED_DEMO | `true` creates the demo users (never in production). |
| PORT | Default 3000. |
