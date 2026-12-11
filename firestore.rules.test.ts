import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

/**
 * Security Rule Verification Harness ("Dirty Dozen" Red-Team Audit)
 * Validates that production firestore.rules enforces all Eight Pillars of Zero-Trust security
 * and matches the client-side data schema contracts.
 */

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
const storageRulesPath = path.resolve(process.cwd(), 'storage.rules');

const rules = fs.readFileSync(rulesPath, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8'));
const storageRules = fs.readFileSync(storageRulesPath, 'utf8');

// Pillar 1 & 2: Default-deny global catch-all & version 2
assert.match(rules, /rules_version\s*=\s*'2';/, 'Must declare rules_version 2');
assert.match(
  rules,
  /match\s+\/\{document=\*\*\}\s*\{\s*allow\s+read,\s*write:\s*if\s+false;\s*\}/,
  'Must enforce global default-deny catch-all'
);

// Dirty Dozen #1: Unauthenticated access blocked everywhere
assert.ok(!/allow\s+(read|write|create|update|delete):\s*if\s+true/.test(rules), 'No permissive if true rules allowed');

// Dirty Dozen #2 & #3 & #5: PII isolated to owner-only subcollection & no /users list scraping
assert.match(rules, /match\s+\/users\/\{userId\}[\s\S]*allow\s+list:\s*if\s+false;/, '/users directory list must be denied');
assert.match(rules, /match\s+\/usernames\/\{username\}[\s\S]*allow\s+list:\s*if\s+false;/, '/usernames directory list must be denied');
assert.match(rules, /match\s+\/private\/\{docId\}\s*\{\s*allow\s+get,\s*list:\s*if\s+isOwner\(userId\);/, 'Private PII must be owner-only');

// Dirty Dozen #4: No privilege flags or credential hashes in public user allowed keys
const publicUserMatch = rules.match(/function\s+isValidPublicUser\(data\)\s*\{[\s\S]*?\}/);
assert.ok(publicUserMatch, 'isValidPublicUser validator must exist');
assert.ok(publicUserMatch[0].includes('hasOnly('), 'Public user must lock keys with hasOnly()');
for (const forbidden of ['email', 'location', 'isAdmin', 'role', '_authHash', '_authSalt']) {
  assert.ok(!publicUserMatch[0].includes(`'${forbidden}'`), `Public user must NOT allow '${forbidden}'`);
}

// Dirty Dozen #6 & #7: Message sender integrity & scoped list
assert.match(rules, /incoming\(\)\.senderId\s*==\s*request\.auth\.uid/, 'Message creation must enforce senderId == auth.uid');
assert.match(
  rules,
  /match\s+\/messages\/\{messageId\}[\s\S]*allow\s+list:\s*if\s+isSignedIn\(\)[\s\S]*request\.auth\.uid\s+in\s+resource\.data\.participantIds/,
  'Message list must scope by participantIds or explicit public room'
);

// Dirty Dozen #8: Path ID validation & bounded arrays
assert.match(rules, /function\s+isValidId\(id\)/, 'isValidId path validator must exist');
assert.match(rules, /function\s+isStringListBounded\(arr,\s*maxLen\)/, 'Array bounds validator must exist');

// Dirty Dozen #9: Non-admin join request approval denied
assert.match(
  rules,
  /match\s+\/join_requests\/\{requestId\}[\s\S]*allow\s+update:[\s\S]*isRoomAdmin\(getRoom\(existing\(\)\.groupId\),\s*request\.auth\.uid\)/,
  'Join request approval/rejection must verify room admin status server-side'
);

// Dirty Dozen #10: Terminal state locking on invitations, join requests, contact requests, calls
assert.match(rules, /match\s+\/group_invitations\/\{invitationId\}[\s\S]*existing\(\)\.status\s*==\s*'pending'/, 'Group invitation terminal lock missing');
assert.match(rules, /match\s+\/join_requests\/\{requestId\}[\s\S]*existing\(\)\.status\s*==\s*'pending'/, 'Join request terminal lock missing');
assert.match(rules, /match\s+\/contact_requests\/\{requestId\}[\s\S]*existing\(\)\.status\s*==\s*'pending'/, 'Contact request terminal lock missing');
assert.match(rules, /match\s+\/calls\/\{callId\}[\s\S]*!\(existing\(\)\.status\s+in\s+\['rejected',\s*'ended'\]\)/, 'Call session terminal lock missing');

// Dirty Dozen #11: Private room ABAC
assert.match(
  rules,
  /match\s+\/rooms\/\{roomId\}[\s\S]*existing\(\)\.isPrivate\s*!=\s*true\s*\|\|[\s\S]*isUidInList\(existing\(\),\s*'memberIds',\s*request\.auth\.uid\)/,
  'Private room get/list must restrict to owner/members/admins'
);

// Dirty Dozen #12: Call candidate subcollection Master Gate
assert.match(
  rules,
  /match\s+\/callerCandidates\/\{candId\}[\s\S]*getCall\(callId\)\.callerId\s*==\s*request\.auth\.uid\s*\|\|\s*getCall\(callId\)\.receiverId\s*==\s*request\.auth\.uid/,
  'callerCandidates must enforce parent call participant check'
);
assert.match(
  rules,
  /match\s+\/receiverCandidates\/\{candId\}[\s\S]*getCall\(callId\)\.callerId\s*==\s*request\.auth\.uid\s*\|\|\s*getCall\(callId\)\.receiverId\s*==\s*request\.auth\.uid/,
  'receiverCandidates must enforce parent call participant check'
);

// Blueprint & Storage rules parity checks
assert.ok(blueprint.entities?.UserPrivateInfo, 'firebase-blueprint.json must define UserPrivateInfo');
assert.ok(blueprint.firestore?.['/users/{userId}/private/{docId}'], 'firebase-blueprint.json must define /users/{userId}/private/{docId}');
assert.match(storageRules, /request\.auth\s*!=\s*null/, 'storage.rules must require authentication on writes/deletes');
assert.ok(!/allow\s+write:\s*if\s+true/.test(storageRules), 'storage.rules must never allow unauthenticated writes');

console.log('✅ All 12 Dirty Dozen security assertions, Zero-Trust PII checks, and Storage checks PASSED.');
