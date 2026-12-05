# 0002: Gateway is a small Node program, not Nginx (for now)

The HLD names Nginx as the front door. In Phase 1 the gateway is a ~60-line Node program (gateway/) instead.

Why:
- It has automated tests, so we can prove routing, request ids and 502 errors without Docker.
- Same job as Nginx here: send /api/<service>/... to that service.
- Zero new tools to learn while the foundation is built.

Later: swap to Nginx when we need rate limiting or static hosting. The URLs the web app uses do not change.
