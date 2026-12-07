import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesContent = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');
const storageRulesContent = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf-8');
const blueprint = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf-8'),
);
const indexes = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firestore.indexes.json'), 'utf-8'),
);

test('firestore.rules enforces default-deny safety net and rules_version 2', () => {
  assert.ok(rulesContent.includes("rules_version = '2';"));
  assert.ok(rulesContent.includes('match /{document=**}'));
  assert.ok(rulesContent.includes('allow read, write: if false;'));
});

test('firestore.rules covers all 12 Brelvano collections defined in firebase-blueprint.json', () => {
  const expectedPaths = [
    '/users/{userId}',
    '/users/{userId}/orders/{orderId}',
    '/products/{productId}',
    '/categories/{categoryId}',
    '/orders/{orderId}',
    '/carts/{userId}',
    '/wishlists/{userId}',
    '/reviews/{reviewId}',
    '/coupons/{couponId}',
    '/banners/{bannerId}',
    '/notifications/{notificationId}',
    '/admins/{adminId}',
    '/settings/{settingId}',
  ];
  const blueprintPaths = Object.keys(blueprint.firestore);
  for (const p of expectedPaths) {
    assert.ok(blueprintPaths.includes(p), `Missing path in firebase-blueprint.json: ${p}`);
  }
  const expectedMatches = [
    'match /users/{userId}',
    'match /orders/{orderId}',
    'match /products/{productId}',
    'match /categories/{categoryId}',
    'match /carts/{userId}',
    'match /wishlists/{userId}',
    'match /reviews/{reviewId}',
    'match /coupons/{couponId}',
    'match /banners/{bannerId}',
    'match /notifications/{notificationId}',
    'match /admins/{adminId}',
    'match /settings/{settingId}',
  ];
  for (const m of expectedMatches) {
    assert.ok(rulesContent.includes(m), `Missing match block in firestore.rules: ${m}`);
  }
});

test('firestore.rules enforces Eight Pillars security invariants (Dirty Dozen defenses)', () => {
  // Pillar 1: Master Gate on orders subcollection
  assert.ok(rulesContent.includes('get(/databases/$(database)/documents/users/$(userId)).data.uid == userId'));
  // Pillar 2: Validation helpers + strict keys + immutability
  assert.ok(rulesContent.includes('function isValidUserProfile'));
  assert.ok(rulesContent.includes('function isValidUserOrder'));
  assert.ok(rulesContent.includes('function isValidProduct'));
  assert.ok(rulesContent.includes('function isValidCategory'));
  assert.ok(rulesContent.includes('function isValidCart'));
  assert.ok(rulesContent.includes('function isValidWishlist'));
  assert.ok(rulesContent.includes('function isValidReview'));
  assert.ok(rulesContent.includes('function isValidCoupon'));
  assert.ok(rulesContent.includes('function isValidBanner'));
  assert.ok(rulesContent.includes('function isValidNotification'));
  assert.ok(rulesContent.includes('function isValidAdminRecord'));
  assert.ok(rulesContent.includes('function isValidStorefrontSettings'));
  assert.ok(rulesContent.includes('data.keys().hasAll'));
  assert.ok(rulesContent.includes('data.keys().hasOnly'));
  assert.ok(rulesContent.includes('affectedKeys().hasOnly'));
  // Pillar 3: Path variable ID hardening
  assert.ok(rulesContent.includes('function isValidId(id)'));
  // Pillar 4 & 6: Email verified + bootstrapped admin + PII isolation
  assert.ok(rulesContent.includes('request.auth.token.email_verified == true'));
  assert.ok(rulesContent.includes("request.auth.token.email == 'sa.shakil.khan0177@gmail.com'"));
  // Pillar 5: Bounded array guards
  assert.ok(rulesContent.includes('data.wishlistProductIds.size() <= 50'));
  assert.ok(rulesContent.includes('data.items.size() <= 50'));
  assert.ok(rulesContent.includes('data.subcategories.size() <= 40'));
  // Temporal integrity & terminal state locking
  assert.ok(rulesContent.includes('incoming().createdAt == request.time'));
  assert.ok(rulesContent.includes('incoming().updatedAt == request.time'));
  assert.ok(rulesContent.includes('!isTerminalOrderStatus(existing().status)'));
  // Pillar 8: Secure list query checks resource.data (no blanket allow list: if isSignedIn())
  assert.ok(rulesContent.includes('resource.data.ownerUid == request.auth.uid'));
  assert.ok(!rulesContent.includes('allow list: if isSignedIn();'));
});

test('storage.rules and firestore.indexes.json enforce image upload limits and catalog indexes', () => {
  assert.ok(storageRulesContent.includes('service firebase.storage'));
  assert.ok(storageRulesContent.includes('allow read, write: if false;'));
  assert.ok(storageRulesContent.includes('5 * 1024 * 1024'));
  assert.ok(storageRulesContent.includes('match /products/{allPaths=**}'));
  assert.ok(storageRulesContent.includes('match /categories/{allPaths=**}'));
  assert.ok(storageRulesContent.includes('match /banners/{allPaths=**}'));
  assert.ok(Array.isArray(indexes.indexes) && indexes.indexes.length >= 6);
});

test('config/ folder centralizes Firebase and server env configuration cleanly', () => {
  const configDir = path.resolve(process.cwd(), 'config');
  assert.ok(fs.existsSync(path.join(configDir, 'env.ts')));
  assert.ok(fs.existsSync(path.join(configDir, 'firebase.ts')));
  assert.ok(fs.existsSync(path.join(configDir, 'index.ts')));
  assert.ok(fs.existsSync(path.join(configDir, 'README.md')));
  const firebaseTs = fs.readFileSync(path.join(configDir, 'firebase.ts'), 'utf-8');
  assert.ok(firebaseTs.includes('getFirestore(app,'));
  assert.ok(firebaseTs.includes('getDocFromServer'));
  assert.ok(firebaseTs.includes('handleFirestoreError'));
});
