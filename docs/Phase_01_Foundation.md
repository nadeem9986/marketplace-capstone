# Phase 1: Foundation

Built: a hello service template, a gateway, a docker-compose file, tests, JSON logs with request id.

## Easiest way on Windows: no Docker needed (Node 20+)
Open Command Prompt (cmd) or PowerShell in the project folder.

1. Run all tests: `npm test`
2. Start everything: `npm run dev`
3. Open in a browser: http://localhost:8080/health and http://localhost:8080/api/users/health (also /api/products/health, /api/orders/health, /api/payments/health, /api/support/health)
4. Stop with Ctrl+C.

These two commands are the same on Windows, Mac and Linux.

## Start one service by hand (only if you want to learn how it works)
Setting a variable is different in each shell.

Command Prompt (cmd):
```
cd services\template
set SERVICE_NAME=user-service&& set PORT=3001&& npm start
```
(no space before `&&`, or the space becomes part of the value)

PowerShell:
```
cd services\template
$env:SERVICE_NAME="user-service"; $env:PORT="3001"; npm start
```

Mac / Linux / Git Bash:
```
cd services/template
SERVICE_NAME=user-service PORT=3001 npm start
```
Then in a second terminal start the gateway: `cd gateway` then `npm start` (it listens on 8080 and expects services on ports 3001 to 3005).

## With Docker (optional, needs Docker Desktop running)
1. `git clone https://github.com/nadeem9986/marketplace-capstone.git` then `cd marketplace-capstone`
2. `docker compose up --build`
3. Open http://localhost:8080/api/users/health
4. Stop: Ctrl+C, then `docker compose down`

## What each part does
- services/template: answers GET /health, logs one JSON line per request with a request id, unknown routes give a standard error.
- gateway: the front door on port 8080. Sends /api/users/* to the user service and so on, adds a request id, returns 502 when a service is down.
- scripts/dev-all.js and scripts/test-all.js: start everything and run every test, on any operating system.
- docker-compose.yml: starts MongoDB (not used yet), 5 services and the gateway.

## Done when
- [x] Tests pass for the template and the gateway (also confirmed on Nadeem's Windows PC).
- [x] Every service answers /health through the gateway (checked by hand on one machine).
- [ ] `docker compose up` verified on a machine with Docker (not yet run).
