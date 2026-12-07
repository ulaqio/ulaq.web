# Changelog

## 1.0.0

- Initial standalone release of `@ulaq.io/web` (ESM, CJS, TypeScript types, and minified CDN bundle `dist/ulaq.js`).
- WebCrypto HMAC-SHA256 signing for `/hi`, `/n/<nid>`, `/topic`, and `/notifications/inbox/<clientId>`.
- `identify()` / `logout()` multi-device `userId` binding, `isTestDevice` flag, 24-hour hello deduplication, and 48-hour offline retry queue with `online` event auto-flush.
