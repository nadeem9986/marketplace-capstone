# Deployment guide (free tiers)

Everything below is free. Nothing here has been run on those hosts yet, so treat it as a checked plan, and tell me what breaks.

## Option A: Docker Compose on one machine
1. Install Docker Desktop.
2. `copy .env.example .env` and fill in `JWT_SECRET` and `INTERNAL_KEY` (long random text, at least 16 characters).
3. `docker compose up --build`. The site API is at http://localhost:8080/api.
4. Build the web app once: `npm run build --prefix web`, and serve `web/dist` (any static host).

## Option B: Free cloud
| Part | Where | Notes |
| --- | --- | --- |
| Database | MongoDB Atlas free (M0) | Copy the connection string. Allow your hosts' IPs (or 0.0.0.0/0 for a demo). |
| Each service and the gateway | Render free web services (or Railway free trial) | One service per folder. Start command `node src/server.js`. Set the same `JWT_SECRET` and `INTERNAL_KEY` on all, `MONGO_URL` on the five services, and the service URLs from `docker-compose.yml`. Free services sleep when idle: the first request is slow. |
| Web app | Vercel or Netlify free | Build `npm run build`, folder `web/dist`. The app calls `/api`, so add a rewrite from `/api/*` to the gateway URL. |
| Payments | Razorpay **test mode** | Put `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` (test keys, start with `rzp_test_`) on the payment service only. Never commit them. |

## Checklist before going live (demo)
- `NODE_ENV=production` on every service (the Dockerfiles do this).
- Real secrets, not the dev ones in `scripts/dev-config.js`.
- No `SEED_DEMO`, no `ALLOW_MOCK_PAY` in production.
- Razorpay webhook URL: `https://<payment-service>/payments/webhook`, with the webhook secret set.
