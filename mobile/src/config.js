// The address of the gateway. Phones cannot use "localhost" (that means the phone itself).
// Put your PC's address here, for example http://192.168.1.20:8080 (find it with: ipconfig, "IPv4 Address").
// The phone and the PC must be on the same Wi-Fi.
//
// A build can set EXPO_PUBLIC_API_BASE instead, which Expo inlines at bundle time, so the same
// source can produce an app pointed at a different server without editing this file:
//   EXPO_PUBLIC_API_BASE=https://api.example.com npm run build --prefix mobile
const fromBuild = typeof process !== 'undefined' && process.env && process.env.EXPO_PUBLIC_API_BASE;
// The address the app starts with. The Server screen can change it at runtime; this stays the fallback,
// so a build with EXPO_PUBLIC_API_BASE set still works with nothing typed in.
const DEFAULT_API_BASE = fromBuild || 'http://192.168.1.20:8080';
module.exports = { API_BASE: DEFAULT_API_BASE, DEFAULT_API_BASE };
