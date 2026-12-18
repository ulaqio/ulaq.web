# Changelog

## 1.3.0

- **Breaking (TypeScript):** Renamed exported inbox interfaces to `UlaqInboxItem` and `UlaqInboxNotification` to prevent symbol collisions in host codebases.
- Added `Ulaq.isRecallPayload(payload)` helper for silent notification recall payloads (`ulaq_action=cancel`).
- Aligned `nid` validation (`^[A-Za-z0-9._:-]{1,128}$`, rejecting `.` and `..`), URL-encoded `projectId` in requests while keeping canonical `nid` path signing, and switched in-memory dedup maps to null-prototype objects.

## 1.2.0

- Added 48-hour persistent client-side receipt deduplication (`ulaq.sent_receipts` with in-memory fallback for Service Workers) and in-flight pending-queue guarding so duplicate `delivered`/`opened` calls are suppressed cleanly.

## 1.1.1

- Accepted 11-character legacy Firebase Instance IDs alongside 22-character FIDs in `Ulaq.isFid()`.

## 1.1.0

- Added full **Firebase Installation ID (FID)** support alongside legacy FCM registration tokens during Google's migration window.
- Added `Ulaq.isFid()`, `Ulaq.syncFid()`, `Ulaq.syncRegistration()`, and `fid` option on `hello()`, `subscribe()`, and `unsubscribe()`.
- Persisted the latest synced FID/token in `localStorage` so follow-up `identify()`, `logout()`, and `setTestDevice()` calls retain registration state.
- `/hi` and `/topic` payloads automatically emit `"fid"` for 22-character FIDs and `"token"` for legacy FCM tokens.

## 1.0.0

- Initial standalone release of `@ulaq.io/web` (ESM, CJS, TypeScript types, and minified CDN bundle `dist/ulaq.js`).
- WebCrypto HMAC-SHA256 signing for `/hi`, `/n/<nid>`, `/topic`, and `/notifications/inbox/<clientId>`.
- `identify()` / `logout()` multi-device `userId` binding, `isTestDevice` flag, 24-hour hello deduplication, and 48-hour offline retry queue with `online` event auto-flush.
