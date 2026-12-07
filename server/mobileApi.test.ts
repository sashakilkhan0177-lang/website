import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MOBILE_APP_CONFIG,
  buildAndroidAssetLinks,
  buildAppleAppSiteAssociation,
  buildMobileOpenApiSpec,
  compareSemver,
  evaluateAppVersion,
  generateMobileApiKey,
  isOriginAllowed,
  normalizeAssetUrl,
  parseAllowedOrigins,
  sanitizeMobileAppConfigPatch,
  verifyMobileApiKey,
} from './mobileApi';

test('normalizeAssetUrl resolves relative paths and rejects unsafe schemes', () => {
  assert.equal(
    normalizeAssetUrl('/uploads/img-123.jpg', 'https://brelvano.com/'),
    'https://brelvano.com/uploads/img-123.jpg',
  );
  assert.equal(
    normalizeAssetUrl('https://cdn.example.com/a.webp', 'https://brelvano.com'),
    'https://cdn.example.com/a.webp',
  );
  assert.equal(normalizeAssetUrl('javascript:alert(1)', 'https://brelvano.com'), '');
  assert.equal(normalizeAssetUrl('data:text/html;base64,abc', 'https://brelvano.com'), '');
});

test('CORS origin allowlist blocks wildcard and untrusted origins while accepting allowlisted origins', () => {
  const allowlist = parseAllowedOrigins(
    '*, capacitor://localhost, https://app.brelvano.com, invalid-origin',
    'https://brelvano.com',
  );
  assert.equal(isOriginAllowed('https://brelvano.com', allowlist), true);
  assert.equal(isOriginAllowed('capacitor://localhost', allowlist), true);
  assert.equal(isOriginAllowed('https://app.brelvano.com', allowlist), true);
  assert.equal(isOriginAllowed('https://evil.example.com', allowlist), false);
  assert.equal(isOriginAllowed('*', allowlist), false);
  assert.equal(isOriginAllowed('null', allowlist), false);
});

test('Mobile API key generation and constant-time hash verification reject tampered and revoked keys', () => {
  const gen = generateMobileApiKey();
  assert.ok(gen.rawKey.startsWith('brv_mob_'));
  assert.equal(gen.keyPrefix, gen.rawKey.slice(0, 14));
  assert.notEqual(gen.keyHash, gen.rawKey);

  const stored = [
    {
      id: 'mkey-1',
      name: 'Brelvano Flutter',
      platform: 'flutter' as const,
      keyPrefix: gen.keyPrefix,
      keyHash: gen.keyHash,
      active: true,
      createdAt: new Date().toISOString(),
      createdBy: 'admin@brelvano.com',
    },
  ];

  assert.deepEqual(verifyMobileApiKey(gen.rawKey, stored), { valid: true, matchedKeyId: 'mkey-1' });
  assert.deepEqual(verifyMobileApiKey(`${gen.rawKey}x`, stored), { valid: false });

  stored[0].active = false;
  assert.deepEqual(verifyMobileApiKey(gen.rawKey, stored), { valid: false });

  assert.deepEqual(verifyMobileApiKey('env-secret-key', stored, 'env-secret-key'), {
    valid: true,
    matchedKeyId: 'env',
  });
});

test('compareSemver and evaluateAppVersion enforce minSupportedVersion and forceUpdate', () => {
  assert.equal(compareSemver('1.2.0', '1.10.0'), -1);
  assert.equal(compareSemver('2.0.0', '1.9.9'), 1);
  assert.equal(compareSemver('1.0.0', '1.0.0'), 0);

  const cfg = {
    ...DEFAULT_MOBILE_APP_CONFIG,
    minSupportedVersion: '1.2.0',
    latestVersion: '1.5.0',
    forceUpdate: false,
  };
  assert.deepEqual(evaluateAppVersion('1.1.9', cfg), {
    clientVersion: '1.1.9',
    updateAvailable: true,
    forceUpdateRequired: true,
  });
  assert.deepEqual(evaluateAppVersion('1.3.0', cfg), {
    clientVersion: '1.3.0',
    updateAvailable: true,
    forceUpdateRequired: false,
  });
  assert.deepEqual(evaluateAppVersion('1.5.0', cfg), {
    clientVersion: '1.5.0',
    updateAvailable: false,
    forceUpdateRequired: false,
  });
});

test('sanitizeMobileAppConfigPatch validates deep-link identifiers and store URLs', () => {
  const validSha = Array(32).fill('AB').join(':');
  const updated = sanitizeMobileAppConfigPatch(
    {
      androidPackageName: 'com.brelvano.mobile',
      androidSha256Fingerprint: validSha.toLowerCase(),
      iosBundleId: 'com.brelvano.ios',
      iosTeamId: 'team123456',
      androidStoreUrl: 'javascript:alert(1)',
      iosStoreUrl: 'https://apps.apple.com/app/brelvano',
    },
    DEFAULT_MOBILE_APP_CONFIG,
  );
  assert.equal(updated.androidPackageName, 'com.brelvano.mobile');
  assert.equal(updated.androidSha256Fingerprint, validSha);
  assert.equal(updated.iosTeamId, 'TEAM123456');
  assert.equal(updated.androidStoreUrl, '');
  assert.equal(updated.iosStoreUrl, 'https://apps.apple.com/app/brelvano');

  const assetLinks = buildAndroidAssetLinks(updated);
  assert.equal(assetLinks.length, 1);
  assert.equal(assetLinks[0].target.package_name, 'com.brelvano.mobile');

  const aasa = buildAppleAppSiteAssociation(updated);
  assert.equal(aasa.applinks.details[0].appID, 'TEAM123456.com.brelvano.ios');
});

test('buildMobileOpenApiSpec returns valid OpenAPI 3.0 manifest', () => {
  const spec = buildMobileOpenApiSpec('https://brelvano.com/', 'Brelvano');
  assert.equal(spec.openapi, '3.0.3');
  assert.equal(spec.servers[0].url, 'https://brelvano.com');
  assert.ok('/api/v1/mobile/bootstrap' in spec.paths);
  assert.ok('/api/v1/mobile/orders/{orderNumber}/receipt' in spec.paths);
  assert.ok('/api/v1/mobile/devices/register' in spec.paths);
});
