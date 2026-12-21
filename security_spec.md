# Security Specification — Study

## 1. Data Invariants
1. Every document lives strictly under `/users/{userId}/...` where `userId == request.auth.uid` and `request.auth.token.email_verified == true`.
2. Zero cross-user reads or writes exist anywhere in the schema. A signed-in user can only read, list, create, update, and delete their own records.
3. User profile PII (`email`, `displayName`, `photoURL`) lives exclusively inside `/users/{userId}`, readable and writable only by the owner.
4. `ownerId`, `id`, `setId`, `cardId`, and `createdAt` are immutable after creation.
5. Every string has an explicit `.size()` bound matching `firebase-blueprint.json`; every array is bounded (`acceptedTerms <= 10`, `acceptedDefinitions <= 10`, `correctSessions <= 10`).
6. Every document ID path variable is validated with `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars) on single-document operations (`get`, `create`, `update`, `delete`).
7. Creating a card or progress record requires the parent set document to exist and belong to `request.auth.uid`.
8. Timestamps (`createdAt`, `updatedAt`, `completedAt`) must equal `request.time`.
9. Unknown shadow fields are rejected via `keys().hasOnly(...)` on create and `affectedKeys().hasOnly(...)` on update.
10. Session logs are append-only (or owner-deletable on account reset) and cannot be mutated after completion.

## 2. The "Dirty Dozen" Payloads (All Must Fail with `PERMISSION_DENIED`)
1. Unauthenticated read of `/users/alice/sets/s1`
2. Cross-user read: Bob reading `/users/alice/sets/s1`
3. Cross-user write: Bob creating `/users/alice/sets/s1`
4. Identity spoofing: Alice creating `/users/alice/sets/s1` with `ownerId: "bob"`
5. Unverified email write: User with `email_verified: false` creating a set
6. Shadow field injection on create: Adding `isAdmin: true` to `/users/alice`
7. Shadow field injection on update: Adding `role: "superadmin"` to `/users/alice/sets/s1`
8. Value poisoning: Setting `title` to a 5,000-character string or a boolean on a set
9. ID poisoning: Creating a set with ID containing spaces or 200+ chars
10. Timestamp forgery: Creating a set with `createdAt` set to a client date string instead of `request.time`
11. Unbounded array abuse: Writing `acceptedTerms` with 50 items or non-string first element
12. Immutable field mutation: Updating `ownerId` or `createdAt` on an existing card
