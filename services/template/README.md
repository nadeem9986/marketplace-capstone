# Service template (hello service)

Tiny service with `GET /health`, JSON logs with a request id, one test file and a Dockerfile.
Every real service starts as a copy of this folder (see `scripts/new-service.md`).

Run: `npm start` (port 3000, set `SERVICE_NAME` and `PORT` if you like)
Test: `npm test`
