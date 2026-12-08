# Security Specification & Hardening Verification

## 1. Data Invariants
1. **Identity Integrity**: Every document in `/employees/{employeeId}` and `/assessments/{assessmentId}` MUST carry `ownerUid == request.auth.uid` on creation, and `ownerUid` is strictly immutable on updates.
2. **Email Verification Mandate**: All standard read and write operations require `request.auth != null && request.auth.token.email_verified == true`.
3. **Admin Escalation Prevention**: Clients cannot self-write to `/admins/{userId}`. Admin status is verified solely via `request.auth.token.email_verified == true && request.auth.token.email == 'ptsmtaufiq@gmail.com'` or server-provisioned `/admins/{uid}` documents.
4. **Strict Payload Schema & Sizing**: All string fields have enforced `.size()` bounds, enums are allowlisted, arrays (`infractionHistory`) are capped at `<= 50` items, and shadow/unknown keys are rejected via `keys().hasOnly(...)` and `affectedKeys().hasOnly(...)`.
5. **Server Timestamp Integrity**: `createdAt` and `updatedAt` must strictly equal `request.time`, and `createdAt` is immutable on update.
6. **Secure List Queries**: `allow list` explicitly checks `resource.data.ownerUid == request.auth.uid || isAdmin()`, preventing unscoped cross-tenant scraping.

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated create on `/employees/emp_1` -> **PERMISSION_DENIED**
2. Unverified email user create on `/employees/emp_2` (`email_verified: false`) -> **PERMISSION_DENIED**
3. Spoofed `ownerUid` (`ownerUid: "victim_uid"`) on `/employees/emp_3` -> **PERMISSION_DENIED**
4. Shadow field injection (`isVerified: true` or `extraAdmin: true`) on `/employees/emp_4` -> **PERMISSION_DENIED**
5. Oversized `notes` (> 1000 chars) or invalid ID (`../evil`) on `/employees/{id}` -> **PERMISSION_DENIED**
6. Client-forged `createdAt` timestamp (`new Date('2020-01-01')`) instead of `serverTimestamp()` -> **PERMISSION_DENIED**
7. Invalid `rankId` (`"supreme_ruler"`) outside 15 official ranks -> **PERMISSION_DENIED**
8. Modifying immutable `ownerUid` or `createdAt` during `update` -> **PERMISSION_DENIED**
9. Cross-user `get` or unscoped `list` without `ownerUid == auth.uid` filter -> **PERMISSION_DENIED**
10. Self-escalation write to `/admins/{uid}` -> **PERMISSION_DENIED**
11. Unbounded `infractionHistory` array (> 50 entries) -> **PERMISSION_DENIED**
12. Modifying `/assessments/{assessmentId}` after creation (immutable audit log) -> **PERMISSION_DENIED**
