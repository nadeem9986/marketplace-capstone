# Phase 7: Support tickets and live chat

## What this phase adds (plain words)
- **Support service** (port 3005, `/api/support/...`): tickets and live chat.
- **Customers**: "Help" in the menu, or "Chat with support about this order" on an order page. Start a chat, then talk in real time.
- **Support staff** (`support@demo.local` or `admin@demo.local`): "Support dashboard" shows every chat. A new chat pops up a live alert. Pick a chat, reply, **Take this chat**, **Mark resolved**.
- **Chat history** is saved on the ticket. A resolved ticket reopens if the customer writes again.

## How the live part works
A WebSocket is a connection that stays open, so the server can push messages the moment they arrive (normal web requests only answer when asked).
- The browser connects to `/api/support/ws?token=<login token>`. A wrong token is refused.
- The gateway passes the connection through to the support service.
- Staff hear about every ticket; a customer only hears about their own. Nobody else's messages ever reach them.
- If the connection drops, the page reconnects after 2 seconds. Sending also works over plain HTTP as a fallback.
- The WebSocket server is about 90 lines in `services/support/src/ws.js` (no extra packages).

## Run it (Windows)
Needs Node 22 or newer for the smoke script (`node -v`).
```
git pull
npm run install:web
npm test
npm run dev
```
Second window: `node scripts\smoke-support.js` and `npm run web`.
Try it by hand: open http://localhost:5173 in a normal window as `customer@demo.local` and in a private window as `support@demo.local` (password `Demo@12345`). Customer: Help, start a chat. Staff: Support dashboard. Chat both ways.

## Tests
- `services/support`: 13 tests (tickets, who sees what, resolve and reopen, real WebSocket connections, privacy between customers).
- Gateway: 1 test that WebSocket passes through. Web: 4 tests. `scripts/smoke-support.js`: 8 checks through the real services.

## Not yet tested
A real browser WebSocket session (tests use Node's WebSocket and a fake one in the web tests), many users at once, MongoDB storage (tickets are lost on restart), mobile.
