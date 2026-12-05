# 0001: Tech stack

Decision: React (Vite) web, Node.js + Express services, FastAPI (Python) for Analytics and Support, MongoDB, Nginx, Docker Compose, Razorpay test mode.

Why:
- The PDF asks for React, MongoDB, "MERN + Python", Docker and Razorpay. Following it removes grading risk.
- Nadeem already works in Node.js and Python (SmiRox, MCP server), so fewer new things.
- Express and FastAPI both generate API docs easily (OpenAPI).

Cost: all free. MongoDB Atlas M0, Render free, Cloudflare Pages or Vercel free, Razorpay test mode.

Consequence: free hosting sleeps. Accept for demo.
