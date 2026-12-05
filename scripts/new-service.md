# How to start a real service

1. Copy `services/template` to `services/<name>` (for example `services/user`).
2. Change `name` in package.json.
3. Add your routes in `src/app.js`, tests in `test/`.
4. In docker-compose.yml, point that service's `build:` at `./services/<name>`.
5. Run `npm test` in the folder, then `docker compose up --build`.
