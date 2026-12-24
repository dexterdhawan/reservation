# TableTime Security Specification (Payload-First TDD)

## 1. Data Invariants
- A user profile (`/users/{userId}`) can only be created with `role == 'customer'` unless the caller is already a verified admin, and only the owner or an admin may read it (PII isolation).
- A reservation (`/reservations/{reservationId}`) must belong to `request.auth.uid`, enforce `advanceAmount == 200`, validate exact key allowlists, use server timestamps (`request.time`), and keep `userId`, `tokenNo`, `paidAt`, and `createdAt` immutable.
- A public token lookup (`/tokenLookups/{tokenNo}`) contains **zero PII** (no phone, email, or payment reference), requires an exact document ID match (`get` only, no `list` scraping), and can only be created atomically alongside a valid reservation (`existsAfter`).
- A bulk booking (`/bulkBookings/{bookingId}`) must belong to `request.auth.uid`, start with `status == 'pending'`, enforce strict field bounds, and restrict reads/lists to the owner or an admin.
- Once a reservation or bulk booking reaches terminal state `'cancelled'`, non-admin updates are denied.
- `/admins/{userId}` is read-only from client SDKs; only the verified bootstrapped admin email (`vivekdhawan063@gmail.com` with `email_verified == true`) or existing `/admins/{uid}` documents grant admin privileges.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-assigned admin role on signup**: `POST /users/{uid}` with `{ role: "admin" }` → `PERMISSION_DENIED`.
2. **Email spoofing without verification**: Request with `email: "vivekdhawan063@gmail.com"` and `email_verified: false` → `PERMISSION_DENIED`.
3. **Shadow/ghost field on reservation create**: `POST /reservations/{id}` containing extra field `isVerified: true` → `PERMISSION_DENIED`.
4. **Tampered advance amount**: `POST /reservations/{id}` with `advanceAmount: 1` → `PERMISSION_DENIED`.
5. **Identity spoofing**: `POST /reservations/{id}` with `userId: "someone-else"` → `PERMISSION_DENIED`.
6. **Client-forged timestamp**: `POST /reservations/{id}` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` → `PERMISSION_DENIED`.
7. **ID poisoning**: `POST /reservations/<150-char string>` or invalid characters → `PERMISSION_DENIED`.
8. **Cross-user PII read**: User B calling `get /reservations/{userA_id}` → `PERMISSION_DENIED`.
9. **Unscoped collection scrape**: User calling `list /reservations` without `where('userId', '==', uid)` or `list /tokenLookups` → `PERMISSION_DENIED`.
10. **Customer self-confirming/modifying bulk status or reservation table**: User calling `update /reservations/{id}` changing `advanceAmount` or `status` → `PERMISSION_DENIED`.
11. **Terminal state resurrection**: Non-admin updating a `'cancelled'` reservation → `PERMISSION_DENIED`.
12. **Orphaned token lookup write**: User creating `/tokenLookups/CS-1224-999` without atomically creating its matching `/reservations/{reservationId}` → `PERMISSION_DENIED`.
