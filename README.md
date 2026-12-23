# Marketplace (eCommerce capstone)

A multi-vendor online marketplace: customers buy, sellers list products, admins and support staff run the platform.
Node.js microservices (user, product, order, payment, support and analytics) behind a gateway, a React web app, a React Native mobile app (Expo), MongoDB, Razorpay (test mode), WebSocket chat, and a Python report job.

## Quick start (Windows, no Docker)
```
npm run install:web
npm test
npm run dev
```
Second window: `npm run web`, then open http://localhost:5173.
Demo logins (password `Demo@12345`): customer@demo.local, seller@demo.local, admin@demo.local, support@demo.local.

## Quick start (Docker)
```
copy .env.example .env      # then edit JWT_SECRET and INTERNAL_KEY
docker compose up --build
```
Open http://localhost:5173 for the app; the API is on http://localhost:8080. The web app is served by nginx, which forwards `/api` to the gateway. The demo accounts and catalogue are seeded on first start, so the logins above work here too.

Payments: with no Razorpay keys in `.env`, the payment service uses its own mock client and `ALLOW_MOCK_PAY=true` in the compose file lets a buyer finish the payment, so the whole flow works out of the box. Put real TEST keys (`rzp_test_...`) in `.env` and set `ALLOW_MOCK_PAY=false` to go through Razorpay instead.

No Docker image has been built in the environment this project was developed in, so treat this path as written-and-checked rather than proven. `scripts/docker-config.test.js` and `scripts/docker-files.test.js` check the files against the code without a daemon.

## Read next
- docs/Requirements_Checklist.md : every requirement of the brief, its proof, and its honest status
- docs/Demo_Scenarios.md : click-by-click demo
- docs/Phase_10_Hardening.md : run with MongoDB
- docs/Phase_11_Mobile.md : run the mobile app
- docs/Deployment_Guide.md, docs/Schema.md
- docs/Phase_*.md : what each build phase added and how to run it
- docs/BRD.md, docs/HLD.md, docs/Phased_Implementation_Plan.md, docs/decisions/

Method: github.com/nadeem9986/fullstack-build-playbook (docs first, small phases, every phase runs).
Rules: free tiers only, Razorpay test mode only, no secrets in git.
