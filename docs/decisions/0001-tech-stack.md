# 0001: Tech stack

Decision: React (Vite) web, Node.js + Express services, FastAPI (Python) for Analytics and Support, MongoDB, Nginx, Docker Compose, Razorpay test mode.

Why:
- The PDF asks for React, MongoDB, "MERN + Python", Docker and Razorpay. Following it removes grading risk.
- Nadeem already works in Node.js and Python (SmiRox, MCP server), so fewer new things.
- Express and FastAPI both generate API docs easily (OpenAPI).

Cost: all free. MongoDB Atlas M0, Render free, Cloudflare Pages or Vercel free, Razorpay test mode.

Consequence: free hosting sleeps. Accept for demo.

## What was actually built
This record is left as it was written, but the build differs from it in three places, so nobody is surprised:

- **The services are plain `node:http` with a hand-written router, not Express.** The brief's "Node.js" is met; Express was dropped because the routing needed here is small and this keeps the dependency list at one package per service (the MongoDB driver).
- **There is no FastAPI service.** Analytics and support are endpoints in the support service, in Node, and Python is one job: `scripts/reports/daily_report.py`, with its own tests. The brief's "MERN + Python" is met by that script, not by a Python service.
- **Nginx serves the built web app and proxies `/api` to a Node gateway**, rather than being the gateway itself.

The rest holds: React with Vite, React Native with Expo, MongoDB, Docker Compose, Razorpay test mode.
