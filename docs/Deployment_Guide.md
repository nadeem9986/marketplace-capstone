# Deployment guide (free tiers)

Everything below is free.

What has actually been run: Option A, the Docker Compose path, is built and started on every push by the `docker` workflow (`.github/workflows/docker.yml`), which brings the stack up, checks the API and the web app, and has a buyer pay for an order inside the containers. That is green on main. The web app's build and its `/api` rewrite were also run behind a plain static server here, so the shape Vercel or Netlify needs is proven.

What has not been run: anything on a hosting provider. Render and Vercel both need an account signed in as you, and I cannot sign in as you, so that step is yours. The steps are below and nothing else about them is a guess.

## Option A: Docker Compose on one machine (this one is proven)
1. Install Docker Desktop.
2. `copy .env.example .env` and fill in `JWT_SECRET` and `INTERNAL_KEY` (long random text, at least 16 characters). Compose refuses to start without them, with a message that says exactly that.
3. `docker compose up --build`. The web app is at http://localhost:5173, the API at http://localhost:8080/api, and MongoDB keeps its data in a named volume.
4. The demo accounts and catalogue are seeded on first start because compose sets `SEED_DEMO=true`; with no Razorpay keys it also sets `ALLOW_MOCK_PAY=true` so a buyer can finish a payment. Both are demo settings: turn them off for anything real.

This is the path the `docker` workflow runs on every push, so it is the one to trust if you only try one.

## Option B: Free cloud
| Part | Where | Notes |
| --- | --- | --- |
| Database | MongoDB Atlas free (M0) | Copy the connection string. Allow your hosts' IPs (or 0.0.0.0/0 for a demo). |
| Each service and the gateway | Render free web services (or Railway free trial) | One service per folder. Start command `node src/server.js`. Set the same `JWT_SECRET` and `INTERNAL_KEY` on all, `MONGO_URL` on the five services, and the service URLs from `docker-compose.yml`. Free services sleep when idle: the first request is slow. |
| Web app | Vercel or Netlify free | Build `npm run build --prefix web`, publish folder `web/dist`, and add a rewrite from `/api/*` to the gateway URL (plus a fallback to `index.html` so deep links work). Both of those were run here against a static server: the built app loads, deep links work, and the API is reached through the rewrite. Signing up for the host is the step that needs you. |
| Payments | Razorpay **test mode** | Put `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` (test keys, start with `rzp_test_`) on the payment service only. Never commit them. |

## The Android app
The `android` workflow builds a release APK and publishes it, so there is always a current one at:
`https://github.com/nadeem9986/marketplace-capstone/releases/download/android-latest/marketplace.apk`

It is signed for sideloading, not with a Play Store key. It talks to the gateway address compiled into `mobile/src/config.js` (`http://192.168.1.20:8080` by default); set `EXPO_PUBLIC_API_BASE` before building to point it at a deployed API.

## Checklist before going live (demo)
- `NODE_ENV=production` on every service (the Dockerfiles do this).
- Real secrets, not the dev ones in `scripts/dev-config.js`.
- No `SEED_DEMO`, no `ALLOW_MOCK_PAY` in production.
- Razorpay webhook URL: `https://<payment-service>/payments/webhook`, with the webhook secret set.
