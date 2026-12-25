# Deployment guide (free tiers)

**Read this first: nothing in Option B has been run.** Option A is proven on every push. Option B needs a Render, Vercel and MongoDB Atlas account signed in as you, and I cannot sign in as you, so those clicks are yours. Every environment variable and command below was checked against this repository's code, and the one part of Option B that can be proven without an account (the built web app behind a static host with an `/api` rewrite) has been, and is marked as such.

| What | Status |
| --- | --- |
| Option A, `docker compose up` | **Run on every push** by the `docker` workflow: images build, the stack starts, health passes, and a buyer orders and pays inside the containers |
| The production web build | **Run here**: `npm run build --prefix web` produces `web/dist` (one 323 KB JS file, 98.8 KB gzipped) |
| The built app behind a static host with an `/api` rewrite and a deep-link fallback | **Run here** on 2026-12-25: a plain Node static server served `web/dist`, forwarded `/api/*` to the gateway, and fell back to `index.html`; the whole customer journey passed 14/14 through it |
| Chat staying live behind such a host | **Run here**: the socket cannot connect through a static host, so the page polls every five seconds; a reply appeared without a reload. See the note under Option B |
| Anything created on Render, Vercel or Atlas | **Not run** |

## Option A: Docker Compose on one machine (proven)

1. Install Docker Desktop (or Docker Engine + Compose).
2. `cp .env.example .env`, then edit two lines: `JWT_SECRET` and `INTERNAL_KEY`. Any long random text, at least 16 characters (`openssl rand -hex 32` twice is fine). Compose refuses to start without them and says exactly that.
3. `docker compose up --build`. Web app on http://localhost:5173, API on http://localhost:8080/api, MongoDB in a named volume.
4. Demo data: compose sets `SEED_DEMO=true`, so the demo accounts and catalogue appear on first start, and `ALLOW_MOCK_PAY=true`, so a buyer can finish a payment with no Razorpay keys. Both are demo settings; see the checklist at the end.

This is the path the `docker` workflow runs on every push, so it is the one to trust if you only try one.

## Option B: Render + MongoDB Atlas + Vercel (not run)

### What you need
- The repository on GitHub (it is).
- A MongoDB Atlas account (free M0 cluster).
- A Render account (free web services).
- A Vercel account (free), or any static host that can rewrite `/api/*`.

### Step 1: the database (Atlas)
1. Create an M0 free cluster.
2. Database Access → add a user with a password. Write the password down; it goes in the URL.
3. Network Access → allow `0.0.0.0/0` for a demo (Render's free services do not have fixed outbound IPs).
4. Connect → Drivers → copy the connection string. It looks like `mongodb+srv://<user>:<password>@<cluster>.mongodb.net/?retryWrites=true&w=majority`. Put the database name in it: `.../<cluster>.mongodb.net/marketplace?retryWrites=true&w=majority`. That whole string is `MONGO_URL` below.

### Step 2: two secrets
```
openssl rand -hex 32   # JWT_SECRET
openssl rand -hex 32   # INTERNAL_KEY
```
`JWT_SECRET` must be the **same on all six services**: the gateway passes tokens through and every service verifies them with it. `INTERNAL_KEY` must be the same on the five services: it is how they talk to each other.

### Step 3: the five services on Render
Create each one as a **Web Service** from this repository, and use these values. Render sets `PORT` itself and every service reads it, so do not set `PORT` by hand.

| Service | Root directory | Build command | Start command |
| --- | --- | --- | --- |
| user | `services/user` | `npm ci` | `npm start` (`node src/server.js`) |
| product | `services/product` | `npm ci` | `npm start` |
| order | `services/order` | `npm ci` | `npm start` |
| payment | `services/payment` | `npm ci` | `npm start` |
| support | `services/support` | `npm ci` | `npm start` |
| gateway | `gateway` | `npm ci` | `npm start` |

`npm start` is `node src/server.js` in every one of them, which is what their Dockerfiles run too. Each service answers `GET /health`; the gateway answers on `/health` and forwards `/api/<service>/…` to the matching service.

Environment variables, exactly as the code reads them:

| Variable | user | product | order | payment | support | gateway |
| --- | --- | --- | --- | --- | --- | --- |
| `MONGO_URL` | yes | yes | yes | yes | yes | – |
| `MONGO_DB` | optional (`marketplace`) | optional | optional | optional | optional | – |
| `JWT_SECRET` | yes | yes | yes | yes | yes | – |
| `INTERNAL_KEY` | – | yes | yes | yes | yes | – |
| `NODE_ENV` | `production` | `production` | `production` | `production` | `production` | `production` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | yes, for the first admin | – | – | – | – | – |
| `PRODUCT_SERVICE_URL` | – | – | yes | – | yes | yes |
| `ORDER_SERVICE_URL` | – | yes | – | yes | yes | yes |
| `USER_SERVICE_URL` | – | – | – | – | yes | yes |
| `PAYMENT_SERVICE_URL` | – | – | – | – | – | yes |
| `SUPPORT_SERVICE_URL` | – | – | – | – | – | yes |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | – | – | – | optional, test keys only | – | – |
| `ALLOW_MOCK_PAY` | – | – | – | `true` only for a demo with no keys | – | – |

The `*_SERVICE_URL` values are the public URLs Render gives each service, e.g. `https://marketplace-order.onrender.com`. Create the five services first, then fill the gateway's five URLs with theirs.

### Step 4: the web app on Vercel
1. Import the repository, set **Root Directory** to `web`.
2. Build command `npm run build`, output directory `dist`.
3. Add two rewrites (`vercel.json` at the repository root, or in `web/` if you set the root there):
```json
{
  "rewrites": [
    { "source": "/api/:path*", "destination": "https://<your-gateway>.onrender.com/api/:path*" },
    { "source": "/:path*", "destination": "/index.html" }
  ]
}
```
The second rule is what makes a deep link like `/orders/<id>` work on a refresh. Both rules are exactly what the static server proved here.

### Step 5: check it
1. `https://<user-service>/health` returns `{"status":"ok",...}`, and the same for the other four.
2. `https://<gateway>/api/products?limit=1` returns a product. If it returns 502, the gateway cannot reach that service: check the URL and that the service is awake (free services sleep when idle, so the first request takes ~30 s).
3. Open the web app, sign up, buy something, pay with the practice button (with `ALLOW_MOCK_PAY=true` and no Razorpay keys).
4. Sign in as the admin address you set in `ADMIN_EMAIL` and open `/admin`.

### Live chat on a static host (measured, not guessed)
The support chat prefers a WebSocket at `/api/support/ws`, and a static host like Vercel or Netlify does not carry a WebSocket upgrade through a rewrite. That was tested here on 2026-12-25 and the chat froze: a support reply did not appear until the page was reloaded.

The app now handles that itself. If the socket does not open within a moment, or it drops, the ticket page asks for the conversation every five seconds while it is open, and stops as soon as the socket is back. Measured the same day, through a plain static server that refuses the upgrade: a support reply appeared without a reload, within about five seconds. On a host that does proxy the upgrade (the dev server, Docker Compose, Render) it is instant as before.

So on Vercel the chat works, just a few seconds behind. Orders are not affected at all: they use server-sent events from the order service, which passed through the same static host.

## The Android app
The `android` workflow builds a release APK and publishes it, so there is always a current one at:
`https://github.com/nadeem9986/marketplace-capstone/releases/download/android-latest/marketplace.apk`

It is signed for sideloading, not with a Play Store key. It talks to the gateway address compiled into `mobile/src/config.js` (`http://192.168.1.20:8080` by default); set `EXPO_PUBLIC_API_BASE` before building to point it at a deployed API.

## Checklist before showing it to anyone
- `NODE_ENV=production` on every service.
- Real secrets, not the dev ones in `scripts/dev-config.js`.
- `SEED_DEMO` off (no demo accounts in a real deployment).
- `ALLOW_MOCK_PAY` off once Razorpay test keys are set, so nobody can mark an order paid without paying.
- Razorpay webhook URL: `https://<payment-service>/payments/webhook`, with `RAZORPAY_WEBHOOK_SECRET` set to the same value in Razorpay.
- Atlas network access narrowed from `0.0.0.0/0` to your hosts once they have fixed addresses.
