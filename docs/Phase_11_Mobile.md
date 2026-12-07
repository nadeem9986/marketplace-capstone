# Phase 11: React Native mobile app (Expo)

## What it is
A customer app in the `mobile` folder. It talks to the same gateway (`/api`) as the web app, so everything you built works from the phone.

Screens: log in and sign up, shop with search, product page (options, reviews, verified badge), cart with quantity and remove, checkout with address, orders list, order page (pay in practice mode, cancel, return items), and live support chat (WebSocket, same as the web app, with a normal request as backup for sending).

Sellers, admins and support staff use the web app. If they log in on the phone they are told so.

## Run it (Windows, with Expo Go on your phone)
1. Install **Expo Go** from the Play Store or App Store. Phone and PC must be on the same Wi-Fi.
2. Find your PC's address: open cmd and run `ipconfig`. Copy the **IPv4 Address**, for example `192.168.1.20`.
3. Open `mobile\src\config.js` and put it in: `http://192.168.1.20:8080`.
4. In the project folder, first window: `npm run dev` (starts the backend).
5. Second window:
```
cd mobile
npm install
npx expo start
```
6. Scan the QR code with Expo Go (Android) or the Camera app (iPhone).
7. If Windows Firewall asks, allow Node on private networks. If the phone says "Cannot reach the server", the address in step 3 is wrong or the firewall is blocking port 8080.
8. If Expo says some package versions do not match: `npx expo install --fix`.

Log in with `customer@demo.local` / `Demo@12345`.

## Test (no phone needed)
```
cd mobile
npm test
```
Or `npm test` in the project root, which now includes the mobile tests. They cover the API client (token, errors, routes, bodies) and the pure logic (money, cart, return rules, validation, chat address).

## Limits (be aware)
- **The screens have NOT been run on a phone or emulator.** The files compile (syntax-checked) and the logic has tests, but nobody has tapped through the app yet. Expect small layout or version problems on the first run.
- **Payment is practice mode only** on mobile. Real Razorpay checkout needs a native SDK that Expo Go does not include. Use the web app for the Razorpay test checkout.
- Photos for returns are not added from the phone (the web form takes links). Reasons and items work.
- No push notifications.
