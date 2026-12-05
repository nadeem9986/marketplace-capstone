# Phase 1: Foundation

Built: a hello service template, a gateway, a docker-compose file, tests, JSON logs with request id.

## Run on Windows (Docker Desktop installed and running)
1. Install Git and Docker Desktop. Start Docker Desktop.
2. `git clone https://github.com/nadeem9986/marketplace-capstone.git` then `cd marketplace-capstone`
3. `docker compose up --build`
4. Open in a browser: http://localhost:8080/health and http://localhost:8080/api/users/health (also /api/products, /api/orders, /api/payments, /api/support)
5. Stop: Ctrl+C, then `docker compose down`

## Run without Docker (needs Node 20+)
- Tests: `cd services/template && npm test` and `cd gateway && npm test`
- Services by hand: one terminal each, `SERVICE_NAME=user-service PORT=3001 npm start` in services/template, then the gateway: `npm start` in gateway (defaults point at ports 3001-3005).

## What each part does
- services/template: answers GET /health, logs one JSON line per request with a request id, unknown routes give a standard error.
- gateway: the front door on port 8080. Sends /api/users/* to the user service and so on, adds a request id, returns 502 when a service is down.
- docker-compose.yml: starts MongoDB (not used yet), 5 services and the gateway.

## Done when
- [x] Tests pass for the template and the gateway.
- [x] Every service answers /health through the gateway on one machine (checked by hand, see below).
- [ ] `docker compose up` verified on a machine with Docker (not yet run: the build environment had no Docker). Nadeem please run steps above and report.
