# Phase 2: User service (register, login, JWT, roles)

## Try it on Windows (Command Prompt or PowerShell, in the project folder)
1. `git pull` (get the new files)
2. `npm test` : runs all tests. You should see pass counts and no failures.
3. `npm run dev` : starts everything. Leave this window open.
4. Open a second window in the same folder and run: `node scripts\smoke-user.js`
   It registers a customer, logs in, calls a protected route, registers a seller, has the admin approve the seller, and prints PASS or FAIL for 13 checks.
5. Stop the first window with Ctrl+C.

Demo accounts (local only, password `Demo@12345`): admin@demo.local, support@demo.local, seller@demo.local, customer@demo.local

## What was built, in plain words
- **Register**: a person sends name, email, password. We check them, store a scrambled version of the password (a "hash": a one-way scramble, you cannot turn it back into the password), and never send it back.
- **Login**: email and password in, a **JWT** out. A JWT is a signed pass. It says who you are and your role. Other services will check the signature, so they do not need to ask the user service every time. It expires after 1 hour.
- **Roles**: customer, seller, admin, support. Only customer and seller can self-register. Admin comes from settings. Each route checks the role from the token on the server, so editing the token in the browser does not work (the signature breaks).
- **Seller approval**: a new seller can register but cannot log in until an admin approves.
- **Profile and addresses**: change name, phone, preferences; add and remove addresses. Role, status and email cannot be changed here.
- **Admin tools**: list users (filter by role or status), activate or deactivate accounts, approve sellers.
- **Safety**: same error for wrong email and wrong password, login limited to 10 tries a minute, password at least 8 characters.

## How the code is split (4 layers idea from the playbook)
- `src/app.js` : HTTP, reads requests, checks the token and role
- `src/userService.js` : the rules (who can register, when a seller can log in)
- `src/store/` : saving data. `memory.js` (lost on restart, used for tests and `npm run dev`) and `mongo.js` (real database)
- `src/password.js`, `src/jwt.js` : the hash and the token, written with Node's built-in tools, no extra packages

Docs: `services/user/docs/openapi.yaml` lists every endpoint.

## Tests (21 in this service)
Passwords and tokens (right, wrong, tampered, expired), registration rules, duplicate emails, login limit, protected routes, role checks, seller approval flow, deactivate and reactivate, profile and address changes.

## Done when
- [x] `npm test` passes, and `node scripts/smoke-user.js` passes against `npm run dev` (checked on Linux).
- [x] Wrong role gets 403, no token gets 401, forged token gets 401.
- [ ] MongoDB store: written, NOT yet run against a real MongoDB (none available when this was built).
- [ ] `docker compose up` with the new user service: not yet run. Needs a `.env` file (copy `.env.example`).

## Known limits (on purpose, for later)
- No email verification or password reset yet.
- Tokens cannot be cancelled before they expire (1 hour). Deactivating an account blocks new logins but an old token still works until it expires.

## Troubleshooting
- **"EADDRINUSE" or "address already in use"**: something is already using that port. Close other terminals running `npm start` or `npm run dev` (Ctrl+C), then try again. `npm run dev` now sets every port itself, so leftover `set PORT=...` or `set SERVICE_NAME=...` values in your window no longer matter. To clear them anyway: in cmd run `set PORT=` and `set SERVICE_NAME=`; in PowerShell run `Remove-Item Env:PORT, Env:SERVICE_NAME`.
- To run the gateway on another port: cmd `set GATEWAY_PORT=9000&& npm run dev`, PowerShell `$env:GATEWAY_PORT="9000"; npm run dev`.
