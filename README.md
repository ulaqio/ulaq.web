# Ulaq Web SDK (`@ulaq.io/web`)

[![CI](https://github.com/ulaqio/ulaq.web/actions/workflows/ci.yml/badge.svg)](https://github.com/ulaqio/ulaq.web/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/%40ulaq.io%2Fweb)](https://www.npmjs.com/package/@ulaq.io/web)
[![Bundle Size](https://img.shields.io/badge/gzip-~3.2%20KB-22c55e)](dist/ulaq.js)
[![TypeScript](https://img.shields.io/badge/TypeScript-included-0ea5e9)](src/ulaq.d.ts)
[![License: MIT](https://img.shields.io/badge/license-MIT-zinc)](LICENSE)

Official zero-dependency Web SDK for **[Ulaq](https://ulaq.io)** — a self-managed Firebase Cloud Messaging (FCM) push control plane with zero vendor lock-in.

[Website](https://ulaq.io) · [Documentation](https://docs.ulaq.io) · [Live API Playground](https://playground.ulaq.io) · [Android SDK](https://github.com/ulaqio/ulaq.android) · [iOS SDK](https://github.com/ulaqio/ulaq.ios) · [Flutter SDK](https://github.com/ulaqio/ulaq.flutter)

---

## Features

- **Zero Runtime Dependencies:** Uses native WebCrypto (`SubtleCrypto` HMAC-SHA256) and `fetch` — only ~8.7 KB minified (~3.2 KB gzipped).
- **FCM FID + Legacy Token Support:** Works with both **Firebase Installation IDs (FIDs)** (`Ulaq.syncFid()`, `{ fid }`) and legacy FCM registration tokens (`{ token }`) throughout Google's migration window.
- **Server-Verified Web Topic Subscription:** Because the Firebase Web SDK cannot subscribe to FCM topics directly from browsers, `Ulaq.subscribe()` and `Ulaq.unsubscribe()` perform HMAC-signed, Firebase-validated topic operations via `stats.ulaq.io` (routing FIDs via FCM v1 `topicSubscriptions` and legacy tokens via IID).
- **Multi-Device `userId` Fan-out:** Bind logged-in users via `Ulaq.identify()` and unlink cleanly via `Ulaq.logout()`.
- **ESM, CommonJS, TypeScript & CDN:** Works in Vite, Next.js, React, Vue, Svelte, Service Workers, or via a single `<script>` tag.
- **24h Deduplication & Offline Queue:** Deduplicates unchanged `/hi` calls for 24 hours, persists failed receipts up to 48 hours, and flushes automatically when the browser fires `online`.

---

## Installation

### npm (Vite, Next.js, React, Vue, Svelte)

```bash
npm install @ulaq.io/web
```

```ts
import Ulaq from '@ulaq.io/web';
```

### CDN Script Tag (Vanilla HTML / Service Worker)

```html
<script src="https://cdn.ulaq.io/js/ulaq.js"></script>
```

---

## Quickstart

### 1. Initialize with Firebase Web SDK (TypeScript / ESM)

Find your **Project ID (PID)** under *Settings* and your **Stats Key** under *Keys → Stats Keys* in [ulaq.io](https://ulaq.io).

```ts
import { initializeApp } from 'firebase/app';
import { getMessaging, getToken, onMessage } from 'firebase/messaging';
import Ulaq from '@ulaq.io/web';

const app = initializeApp({
  apiKey: 'YOUR_FIREBASE_API_KEY',
  projectId: 'YOUR_FIREBASE_PROJECT_ID',
  messagingSenderId: 'YOUR_SENDER_ID',
  appId: 'YOUR_APP_ID',
});

// 1. Initialize Ulaq SDK (returns persistent clientId stored in localStorage)
const clientId = Ulaq.init({
  projectId: 'YOUR_PROJECT_ID',
  statsKey: 'YOUR_STATS_KEY',
  isTestDevice: import.meta.env.DEV,
});

// 2. Request browser push permission and register FCM token
async function enablePush() {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return;

  const messaging = getMessaging(app);
  const fcmToken = await getToken(messaging, {
    vapidKey: 'YOUR_FIREBASE_VAPID_KEY',
  });

  await Ulaq.hello({ token: fcmToken });
  await Ulaq.subscribe({ token: fcmToken, topic: 'news' });

  // 3. Report foreground delivered receipts
  onMessage(messaging, (payload) => {
    const nid = payload.data?.nid;
    if (nid) {
      Ulaq.receipt({ nid, status: 1 });
    }
  });
}
```

### 2. Multi-Device User Targeting (`userId`) & Inbox

```ts
// Call after user sign-in
await Ulaq.identify('user_42');

// Fetch last 7 days of notifications delivered to this browser
const items = await Ulaq.inbox();

// Call on user sign-out
await Ulaq.logout();
```

### 3. Background Delivery & Click Receipts in `firebase-messaging-sw.js`

```js
importScripts('https://www.gstatic.com/firebasejs/10.14.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.0/firebase-messaging-compat.js');
importScripts('https://cdn.ulaq.io/js/ulaq.js');

Ulaq.init({
  projectId: 'YOUR_PROJECT_ID',
  statsKey: 'YOUR_STATS_KEY',
});

firebase.initializeApp({
  apiKey: 'YOUR_FIREBASE_API_KEY',
  projectId: 'YOUR_FIREBASE_PROJECT_ID',
  messagingSenderId: 'YOUR_SENDER_ID',
  appId: 'YOUR_APP_ID',
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const nid = payload.data && payload.data.nid;
  if (nid) {
    Ulaq.receipt({ nid, status: 1 }); // 1 = delivered
  }
});

self.addEventListener('notificationclick', (event) => {
  const nid = event.notification && event.notification.data && event.notification.data.nid;
  if (nid) {
    event.waitUntil(Ulaq.receipt({ nid, status: 2 })); // 2 = opened
  }
});
```

See ready-to-use files in [`examples/`](examples/).

---

## API Reference

| Method | Description |
|---|---|
| `Ulaq.init({ projectId, statsKey, ... })` | Initializes SDK, attaches `online` flush hook, returns persistent `clientId`. |
| `Ulaq.hello({ fid?, token? })` | Registers install and syncs FID or legacy FCM token (24h fingerprint deduped). |
| `Ulaq.syncFid(fid)` / `Ulaq.syncRegistration(...)` | Syncs a Firebase Installation ID (FID) or auto-routes FID / legacy token via `/hi`. |
| `Ulaq.isFid(value)` | Returns `true` when `value` matches the 22-character Firebase Installation ID format. |
| `Ulaq.subscribe({ fid?, token?, topic })` | Subscribes a web FID or legacy FCM token to an existing project topic via `stats.ulaq.io`. |
| `Ulaq.unsubscribe({ fid?, token?, topic })` | Unsubscribes a web FID or legacy FCM token from a project topic. |
| `Ulaq.identify(userId)` | Binds browser install to `userId` (1..128 chars) and syncs `/hi`. |
| `Ulaq.logout()` | Unlinks `userId` and syncs `/hi` with `"userId": ""`. |
| `Ulaq.receipt({ nid, status })` | Reports `1` (delivered) or `2` (opened) receipt with `keepalive: true`. |
| `Ulaq.inbox()` | Returns `Promise<UlaqInboxItem[]>` for the last 7 days. |
| `Ulaq.setTestDevice(enabled)` | Toggles QA test-device grouping in Ulaq Console. |
| `Ulaq.clientId()` / `Ulaq.userId()` | Returns persistent `clientId` / currently bound `userId`. |

---

## Related Links

- **Documentation:** [https://docs.ulaq.io](https://docs.ulaq.io)
- **Live API Playground:** [https://playground.ulaq.io](https://playground.ulaq.io)
- **Console:** [https://ulaq.io](https://ulaq.io)
- **Other Official SDKs:** [Android](https://github.com/ulaqio/ulaq.android) · [iOS](https://github.com/ulaqio/ulaq.ios) · [Flutter](https://github.com/ulaqio/ulaq.flutter)

## License

MIT © [Ulaq](https://ulaq.io)
