# Security Specification — Absensi Wajah SMK NU 1 SUKODADI

## 1. Data Invariants
1. **Verified Identity**: Every read/write requires an authenticated user with `request.auth != null && request.auth.token.email_verified == true`.
2. **Ownership & Bootstrap Admin**: All school operational records (`schoolSettings`, `schoolSecrets`, `homerooms`, `students`, `teachers`, `attendance`, `waLogs`) must include `ownerUid == request.auth.uid` on write, and read/list access is restricted strictly to `isBootstrapAdmin()` (`kangzen17@gmail.com`) or `resource.data.ownerUid == request.auth.uid`.
3. **PII & Secret Isolation**: Parent phone numbers (`students`, `waLogs`) and gateway/API secrets (`schoolSecrets`) cannot be read or listed by unverified users or non-owners.
4. **Immutable Creation Fields**: `ownerUid` and `createdAt` cannot be modified after document creation; `createdAt` must equal `request.time` on create and `updatedAt` must equal `request.time` on create/update.
5. **Bounded Payloads & Valid IDs**: Every document ID must match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and all strings/arrays have explicit `.size()` upper bounds.
6. **Privilege Escalation Prevention**: Users creating `/users/{userId}` cannot self-assign `role == 'admin'` unless they are `isBootstrapAdmin()`.

## 2. Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Write**: Creating `/students/s1` without `request.auth`.
2. **Unverified Email Spoof**: Writing `/students/s1` with `email: 'kangzen17@gmail.com'` and `email_verified: false`.
3. **Cross-Owner Spoofing**: User A writing `/students/s2` with `ownerUid: 'user_B'`.
4. **Cross-Owner PII Read**: User A calling `get` or `list` on `/waLogs` belonging to `user_B`.
5. **Self-Assigned Admin Role**: Non-bootstrap user creating `/users/userA` with `role: 'admin'`.
6. **Shadow Field Injection**: Creating `/students/s1` with an extra field `isBypassed: true`.
7. **Timestamp Forgery**: Creating `/attendance/a1` with client-provided `createdAt` instead of server `request.time`.
8. **Immutable Field Mutation**: Updating `/students/s1` to change `ownerUid` or `createdAt`.
9. **ID Poisoning**: Creating `/students/` with a 500-char or `..` invalid ID.
10. **Array Exhaustion**: Creating `/students/s1` with `faceSamples` array containing > 5 items.
11. **Value Type Poisoning**: Updating `/schoolSettings/main` with `faceMatchThreshold: "invalid"`.
12. **Secret Exfiltration**: User A reading `/schoolSecrets/userB_main` owned by User B.
