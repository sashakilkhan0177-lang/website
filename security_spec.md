# Brelvano Firestore Security Specification (`security_spec.md`)

## 1. Data Invariants (All 12 Collections + Subcollections)
1. **Default Deny**: All unspecified Firestore paths reject read and write access (`allow read, write: if false;`).
2. **PII Isolation (`users`, `carts`, `wishlists`, `orders`, `notifications`)**:
   - `/users/{userId}` contains private customer PII (`email`, `displayName`, `phone`, `addresses`) and is accessible strictly by the verified owner (`request.auth.uid == userId && email_verified == true`) or a verified admin.
   - `/carts/{userId}` and `/wishlists/{userId}` are strictly accessible by the verified owner or verified admin.
   - `/orders/{orderId}` and `/users/{userId}/orders/{orderId}` contain customer shipping/contact PII and are accessible strictly by `ownerUid == request.auth.uid` (verified) or a verified admin.
   - `/notifications/{notificationId}` are strictly readable by the target `userId == request.auth.uid` or verified admin, and writable only by verified admins (or owner marking `read = true`).
3. **Public Storefront Catalog Isolation (`products`, `categories`, `banners`, `reviews`, `settings`)**:
   - Public storefront documents contain ZERO customer PII.
   - `/products/{productId}`: public read only when `status == 'Active'`; admin full read/write.
   - `/categories/{categoryId}`: public read only when `status == 'Active'`; admin full read/write.
   - `/banners/{bannerId}`: public read only when `active == true`; admin full read/write.
   - `/reviews/{reviewId}`: public read only when `status == 'Approved'`; verified owner can create a review with `status == 'Pending'` (or update own pending review); admin moderates.
   - `/settings/{settingId}`: `storefront` doc is public read-only (no secrets); all other settings & all writes are strictly admin-only.
   - `/coupons/{couponId}`: strictly admin read/write (coupons are validated server-side / via Cloud Functions so internal codes cannot be scraped).
4. **Master Gate (Relational Sync)**: `/users/{userId}/orders/{orderId}` requires the parent `/users/{userId}` document to exist with `uid == userId` on get/create/update.
5. **Strict Timestamps & Immutability**: `createdAt` must equal `request.time` on create and remain immutable on update; `updatedAt` must equal `request.time` on create and update. `uid`, `ownerUid`, `orderNumber`, `productId`, and `userId` are immutable.
6. **Terminal State Locking**: Once an order reaches a terminal status (`Delivered`, `Cancelled`, `Returned`, `Refunded`), customers cannot mutate its status; only a verified admin can override.
7. **Bounded Payloads & Path Hardening**: All document IDs match `^[a-zA-Z0-9_\-]+$` (<= 128 chars), all strings enforce explicit `.size()` caps, and lists (`wishlistProductIds`, `subcategories`, `images`, `items`, `addresses`) have explicit upper bounds.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with `PERMISSION_DENIED`)
1. **Unauthenticated Profile Read**: `GET /users/uid-1` with `auth = null`.
2. **Cross-User PII / Cart / Wishlist / Order Read**: `GET /users/uid-victim`, `GET /carts/uid-victim`, `GET /orders/ord-victim` signed in as `uid-attacker`.
3. **Self-Assigned Admin Escalation**: `CREATE /admins/uid-attacker` with `{ uid: "uid-attacker", email: "attacker@evil.com", role: "Super Admin" }`.
4. **Shadow Ghost Field Injection**: `CREATE /users/uid-1` adding `{ isAdmin: true, role: "Super Admin" }`.
5. **Identity Spoofing on Create**: `CREATE /users/uid-1` as `uid-1` with `{ uid: "uid-other" }`.
6. **Unverified Email Spoofing**: Request claiming admin email with `request.auth.token.email_verified == false`.
7. **ID Poisoning Attack**: `CREATE /users/<200-char-invalid-chars>` with junk characters.
8. **Oversized Array Exhaustion**: `UPDATE /users/uid-1` with `wishlistProductIds` > 50 items or `/carts/uid-1` with > 50 items.
9. **Client-Forged Timestamp**: `CREATE /users/uid-1` or `/orders/ord-1` with `createdAt` set to a past timestamp instead of `request.time`.
10. **Immutable Field Tampering**: `UPDATE /users/uid-1` changing `createdAt` or `uid`, or `UPDATE /orders/ord-1` altering `totalAmount`.
11. **Terminal Order State Bypass**: Customer `UPDATE /users/uid-1/orders/BRV-1` changing `status` from `Delivered` back to `New`.
12. **Non-Admin Catalog / Coupon Tampering**: Customer `CREATE /products/prod-fake` with price `0`, `UPDATE /categories/cat-womens`, or `LIST /coupons`.
