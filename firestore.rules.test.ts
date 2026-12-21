/**
 * Static security rule test specification verifying the Dirty Dozen attacks.
 * Run against the Firebase Local Emulator Suite when testing rules locally:
 *   firebase emulators:exec --only firestore "npx tsx firestore.rules.test.ts"
 */
export const DIRTY_DOZEN_CASES = [
  { id: 1, name: 'Unauthenticated read', path: '/users/alice/sets/s1', expect: 'PERMISSION_DENIED' },
  { id: 2, name: 'Cross-user read (Bob -> Alice)', path: '/users/alice/sets/s1', expect: 'PERMISSION_DENIED' },
  { id: 3, name: 'Cross-user write (Bob -> Alice)', path: '/users/alice/sets/s1', expect: 'PERMISSION_DENIED' },
  { id: 4, name: 'Identity spoofing (ownerId mismatch)', path: '/users/alice/sets/s1', expect: 'PERMISSION_DENIED' },
  { id: 5, name: 'Unverified email write', path: '/users/alice/sets/s1', expect: 'PERMISSION_DENIED' },
  { id: 6, name: 'Shadow field on user profile create (isAdmin)', path: '/users/alice', expect: 'PERMISSION_DENIED' },
  { id: 7, name: 'Shadow field on set update (role)', path: '/users/alice/sets/s1', expect: 'PERMISSION_DENIED' },
  { id: 8, name: 'Value poisoning (5000-char title)', path: '/users/alice/sets/s1', expect: 'PERMISSION_DENIED' },
  { id: 9, name: 'ID poisoning (invalid chars/length)', path: '/users/alice/sets/bad id!!', expect: 'PERMISSION_DENIED' },
  { id: 10, name: 'Timestamp forgery (client string instead of request.time)', path: '/users/alice/sets/s1', expect: 'PERMISSION_DENIED' },
  { id: 11, name: 'Unbounded array abuse (50 acceptedTerms)', path: '/users/alice/sets/s1/cards/c1', expect: 'PERMISSION_DENIED' },
  { id: 12, name: 'Immutable field mutation (ownerId/createdAt)', path: '/users/alice/sets/s1/cards/c1', expect: 'PERMISSION_DENIED' },
] as const;
