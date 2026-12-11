# ElieChat Firestore Security & Privacy Specification (Zero-Trust Eight Pillars)

## 1. Data Invariants
1. **Strict PII Split (`/users/{userId}` vs `/users/{userId}/private/{docId}`):**
   - Public `/users/{userId}` holds ONLY non-PII discovery/presence fields (`id`, `name`, `username`, `avatar`, `status`, `customStatus`, `peerId`, `lastActive`, `lastSeen`, `createdAt`).
   - Sensitive PII and account controls (`email`, `location`, `contacts`, `blockedUserIds`, `privacySettings`, `readReceiptsEnabled`) live exclusively in `/users/{userId}/private/info` readable/writable ONLY by `isOwner(userId)` (`request.auth.uid == userId`).
   - Usernames (`/usernames/{username}`) are single-doc reserved (`allow list: if false`) and never store PII or credentials.
   - Credential hashes (`_authHash`, `_authSalt`) and RBAC privilege flags (`role`, `isAdmin`) are strictly forbidden on client-writable documents.
2. **Participant & Room ABAC (`/messages/{messageId}`, `/rooms/{roomId}`):**
   - Private 1-on-1 DMs carry a bounded 2-ID `participantIds` array `[senderId, targetId]`; only participants can `get`, `list`, `create`, or `update` (delivery/read/reactions).
   - Private group rooms (`isPrivate == true`) restrict `get` and `list` to creator, `memberIds`, and `adminIds`. Messages inside private groups carry `isPrivateRoom == true` and `participantIds` validated against `getRoom(targetId)` on creation.
3. **Terminal State Locking:**
   - `/group_invitations/{invitationId}` (`accepted`, `declined`, `revoked`), `/join_requests/{requestId}` (`approved`, `rejected`), `/contact_requests/{requestId}` (`accepted`, `rejected`), and `/calls/{callId}` (`rejected`, `ended`) cannot transition once terminal.
4. **Master Gate on Subcollections:**
   - `/calls/{callId}/callerCandidates/{candId}` and `/receiverCandidates/{candId}` verify via `get(/databases/$(database)/documents/calls/$(callId)).data` that `request.auth.uid` is either `callerId` or `receiverId`.
5. **Quota Optimization & Scoped Queries:**
   - No unscoped `collection(db, ...)` `list` rules anywhere. Client listeners query with explicit owner/participant `where(...)` filters and `limit(...)`, eliminating wasted read/list quota and unauthenticated queries.

---

## 2. The "Dirty Dozen" Attack Payloads (Expected: `PERMISSION_DENIED`)
1. **Unauthenticated Public Write:** Anonymous client attempts `create` on `/messages/m1` without `request.auth`.
2. **PII Blanket Read:** Authenticated user `userB` attempts `get` on `/users/userA/private/info` (email + GPS coordinates).
3. **Public User Directory Scraping (`list`):** Authenticated user `userB` attempts `list` on `/users`.
4. **Shadow Ghost Field Injection:** Authenticated user `userA` updates `/users/userA` injecting `isAdmin: true` or `_authHash: "abc"`.
5. **PII Leak into Public Profile:** Authenticated user `userA` creates `/users/userA` including `email: "a@b.com"` or `location: {...}`.
6. **Sender Spoofing:** Authenticated user `userA` attempts `create` on `/messages/m2` with `senderId: "userB"`.
7. **Unscoped Message Scraping:** Authenticated user `userC` attempts `list` on `/messages` without `participantIds` or public room filter.
8. **Resource Exhaustion / ID Poisoning:** Authenticated user attempts `create` on `/messages/<150-char-invalid-id>` or injects `text` > 5,000 chars or `participantIds.size() > 100`.
9. **Non-Admin Join Request Approval:** Regular member `userB` attempts `update` on `/join_requests/req1` setting `status: "approved"`.
10. **Terminal State Bypass:** Authenticated user attempts `update` on an already `accepted` `/contact_requests/cr1` flipping `status` back to `"pending"`.
11. **Private Room Intrusion:** Non-member `userC` attempts `get` on private room `/rooms/priv1` or `create` on `/messages/m3` targeting `priv1`.
12. **Call Signaling Eavesdropping:** Non-participant `userC` attempts `list` or `create` on `/calls/call1/callerCandidates`.
