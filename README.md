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
