/**
 * Advanced Admin Dashboard & Website Management Upgrade Test Suite
 * (`server/tests/adminManagement.test.ts`)
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, beforeEach, describe, it } from 'node:test';
import { createApp } from '../app';
import { db } from '../db';
import { revokeSession } from '../security';

function extractCookiePair(setCookieHeaders: string[], name: string): string | null {
  for (const header of setCookieHeaders) {
    const first = header.split(';')[0]?.trim();
    if (first && first.startsWith(`${name}=`)) {
      return first;
    }
  }
  return null;
}

describe('Brelvano Admin Management, HttpOnly Session, Categories, Contact, Announcement & Popups', () => {
  let server: http.Server;
  let baseUrl = '';

  const prevEnv = {
    ADMIN_EMAIL: process.env.ADMIN_EMAIL,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    SESSION_SECRET: process.env.SESSION_SECRET,
  };

  before(async () => {
    process.env.ADMIN_EMAIL = 'admin-env@brelvano.test';
    process.env.ADMIN_PASSWORD = 'EnvStrongPassword!2026';
    process.env.SESSION_SECRET = 'brelvano-test-session-secret-0123456789abcdef0123456789';

    db.resetInMemoryForTests();
    const app = createApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to start ephemeral HTTP test server');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (prevEnv.ADMIN_EMAIL === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = prevEnv.ADMIN_EMAIL;

    if (prevEnv.ADMIN_PASSWORD === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = prevEnv.ADMIN_PASSWORD;

    if (prevEnv.SESSION_SECRET === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevEnv.SESSION_SECRET;

    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    db.resetInMemoryForTests();
  });

  async function loginViaEnvAdmin(): Promise<{ cookiePair: string; rawSetCookies: string[]; token: string }> {
    const res = await fetch(`${baseUrl}/api/v1/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin-env@brelvano.test',
        password: 'EnvStrongPassword!2026',
      }),
    });
    assert.equal(res.status, 200);
    const setCookies =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : [res.headers.get('set-cookie') || ''].filter(Boolean);
    const cookiePair = extractCookiePair(setCookies, 'brv_admin_session');
    assert.ok(cookiePair, 'Expected brv_admin_session HttpOnly cookie');
    const json = (await res.json()) as { token: string; admin: { email: string; role: string } };
    assert.equal(json.admin.email, 'admin-env@brelvano.test');
    assert.equal(json.admin.role, 'Super Admin');
    return { cookiePair, rawSetCookies: setCookies, token: json.token };
  }

  it('authenticates via .env ADMIN_EMAIL/ADMIN_PASSWORD with HttpOnly cookie, CSRF enforcement, and logout revocation', async () => {
    // 1. Auth status must not expose ADMIN_EMAIL
    const statusRes = await fetch(`${baseUrl}/api/v1/admin/auth/status`);
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as {
      needsSetup: boolean;
      envCredentialsSet: boolean;
      defaultEmail: string;
    };
    assert.equal(statusJson.needsSetup, false);
    assert.equal(statusJson.envCredentialsSet, true);
    assert.equal(statusJson.defaultEmail, '');

    // 2. Wrong password -> 401
    const badRes = await fetch(`${baseUrl}/api/v1/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin-env@brelvano.test', password: 'WrongPassword1' }),
    });
    assert.equal(badRes.status, 401);

    // 3. Valid .env login returns HttpOnly signed brv_admin_session cookie
    const { cookiePair, rawSetCookies } = await loginViaEnvAdmin();
    assert.ok(
      rawSetCookies.some((c) => c.includes('brv_admin_session=') && c.includes('HttpOnly')),
      'Cookie must include HttpOnly flag',
    );

    // 4. Cookie-only GET works without Authorization header
    const meRes = await fetch(`${baseUrl}/api/v1/admin/auth/me`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(meRes.status, 200);

    const catRes = await fetch(`${baseUrl}/api/v1/admin/categories`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(catRes.status, 200);

    // 5. Cookie-only state-changing request without Origin or X-Requested-With -> 403 CSRF
    const csrfBlocked = await fetch(`${baseUrl}/api/v1/admin/contact`, {
      method: 'PUT',
      headers: { Cookie: cookiePair, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        businessName: 'Brelvano',
        phone: '+8801700000000',
        email: 'concierge@brelvano.com',
        address: 'Banani, Dhaka',
        openingHours: 'Daily 10 AM - 10 PM',
      }),
    });
    assert.equal(csrfBlocked.status, 403);

    // 6. Cookie-only state-changing request WITH X-Requested-With -> 200
    const csrfAllowed = await fetch(`${baseUrl}/api/v1/admin/contact`, {
      method: 'PUT',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'BrelvanoSPA',
      },
      body: JSON.stringify({
        businessName: 'Brelvano Atelier',
        phone: '+8801700000000',
        whatsappNumber: '+8801700000000',
        email: 'concierge@brelvano.com',
        address: 'Banani, Dhaka',
        facebookUrl: 'https://facebook.com/brelvano',
        instagramUrl: 'https://instagram.com/brelvano',
        openingHours: 'Daily 10 AM - 10 PM',
      }),
    });
    assert.equal(csrfAllowed.status, 200);

    // 7. Logout clears cookie (Max-Age=0) and revokes session so cookie cannot be reused
    const logoutRes = await fetch(`${baseUrl}/api/v1/admin/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookiePair, 'X-Requested-With': 'BrelvanoSPA' },
    });
    assert.equal(logoutRes.status, 200);
    const logoutSetCookies =
      typeof logoutRes.headers.getSetCookie === 'function'
        ? logoutRes.headers.getSetCookie()
        : [logoutRes.headers.get('set-cookie') || ''].filter(Boolean);
    assert.ok(logoutSetCookies.some((c) => c.includes('brv_admin_session=;') || c.includes('Max-Age=0')));

    const afterLogoutMe = await fetch(`${baseUrl}/api/v1/admin/auth/me`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(afterLogoutMe.status, 401);
  });

  it('manages categories with product counts, Active/Inactive storefront filtering, and 409 deletion guard', async () => {
    const { cookiePair } = await loginViaEnvAdmin();

    // 1. Existing category with products returns productCount and blocks deletion (409)
    const listRes = await fetch(`${baseUrl}/api/v1/admin/categories`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(listRes.status, 200);
    const { categories } = (await listRes.json()) as {
      categories: Array<{ id: string; name: string; productCount: number }>;
    };
    const nonEmptyCat = categories.find((c) => c.productCount > 0);
    assert.ok(nonEmptyCat, 'Expected seeded category with products');

    const delBlocked = await fetch(`${baseUrl}/api/v1/admin/categories/${nonEmptyCat.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookiePair, 'X-Requested-With': 'BrelvanoSPA' },
    });
    assert.equal(delBlocked.status, 409);

    // 2. Create Active category -> appears in storefront bootstrap
    const createRes = await fetch(`${baseUrl}/api/v1/admin/categories`, {
      method: 'POST',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'BrelvanoSPA',
      },
      body: JSON.stringify({
        name: 'Evening Atelier',
        description: 'Bespoke evening wear',
        subcategories: ['Silk Gowns', 'Evening Blazers'],
        status: 'Active',
        featured: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const createdCat = ((await createRes.json()) as { category: { id: string; slug: string } }).category;

    const boot1 = (await (await fetch(`${baseUrl}/api/v1/storefront/bootstrap`)).json()) as {
      categories: Array<{ id: string; name: string }>;
    };
    assert.ok(boot1.categories.some((c) => c.id === createdCat.id));

    // 3. Toggle to Inactive -> excluded from storefront bootstrap
    const deactivateRes = await fetch(`${baseUrl}/api/v1/admin/categories/${createdCat.id}`, {
      method: 'PUT',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'BrelvanoSPA',
      },
      body: JSON.stringify({ status: 'Inactive' }),
    });
    assert.equal(deactivateRes.status, 200);

    const boot2 = (await (await fetch(`${baseUrl}/api/v1/storefront/bootstrap`)).json()) as {
      categories: Array<{ id: string }>;
    };
    assert.equal(
      boot2.categories.some((c) => c.id === createdCat.id),
      false,
    );

    // 4. Empty category can be deleted cleanly (200)
    const delEmpty = await fetch(`${baseUrl}/api/v1/admin/categories/${createdCat.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookiePair, 'X-Requested-With': 'BrelvanoSPA' },
    });
    assert.equal(delEmpty.status, 200);

    revokeSession({ headers: { cookie: cookiePair } } as unknown as Parameters<typeof revokeSession>[0]);
  });

  it('persists contact details + social links, syncs storefront bootstrap, and rejects unsafe social URLs', async () => {
    const { cookiePair } = await loginViaEnvAdmin();

    const unsafeRes = await fetch(`${baseUrl}/api/v1/admin/contact`, {
      method: 'PUT',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'BrelvanoSPA',
      },
      body: JSON.stringify({
        businessName: 'Brelvano',
        phone: '+8801700112233',
        email: 'support@brelvano.com',
        address: 'Gulshan 2, Dhaka',
        facebookUrl: 'javascript:alert(1)',
        openingHours: '10 AM - 10 PM',
      }),
    });
    assert.equal(unsafeRes.status, 400);

    const saveRes = await fetch(`${baseUrl}/api/v1/admin/contact`, {
      method: 'PUT',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'BrelvanoSPA',
      },
      body: JSON.stringify({
        businessName: 'Brelvano Flagship',
        phone: '+8801700112233',
        whatsappNumber: '+8801700112233',
        email: 'concierge@brelvano.com',
        address: 'House 24, Road 11, Banani, Dhaka',
        facebookUrl: 'https://facebook.com/brelvano.bd',
        instagramUrl: 'https://instagram.com/brelvano.bd',
        tiktokUrl: 'https://tiktok.com/@brelvano',
        youtubeUrl: 'https://youtube.com/@brelvano',
        otherSocialLinks: [{ platform: 'LinkedIn', url: 'https://linkedin.com/company/brelvano' }],
        customerSupportInfo: 'Dedicated concierge replies within 2 hours.',
        openingHours: 'Sat - Thu: 10 AM - 10 PM',
      }),
    });
    assert.equal(saveRes.status, 200);

    const boot = (await (await fetch(`${baseUrl}/api/v1/storefront/bootstrap`)).json()) as {
      settings: { contact: { businessName: string; whatsappNumber: string; otherSocialLinks: Array<{ platform: string }> } };
    };
    assert.equal(boot.settings.contact.businessName, 'Brelvano Flagship');
    assert.equal(boot.settings.contact.whatsappNumber, '+8801700112233');
    assert.equal(boot.settings.contact.otherSocialLinks[0]?.platform, 'LinkedIn');

    revokeSession({ headers: { cookie: cookiePair } } as unknown as Parameters<typeof revokeSession>[0]);
  });

  it('controls Announcement Bar draft/published state, version bumps, and delivery sync', async () => {
    const { cookiePair } = await loginViaEnvAdmin();

    // 1. Draft hides activeAnnouncement
    const draftRes = await fetch(`${baseUrl}/api/v1/admin/announcements`, {
      method: 'PUT',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'BrelvanoSPA',
      },
      body: JSON.stringify({
        enabled: true,
        text: 'Winter Couture Drop Coming Soon',
        promoMessage: 'Private Preview',
        promoCode: 'WINTER10',
        insideDhakaCharge: 75,
        outsideDhakaCharge: 140,
        freeShippingThreshold: 6000,
        backgroundColor: '#141414',
        textColor: '#D4AF37',
        status: 'draft',
        publishNewVersion: false,
      }),
    });
    assert.equal(draftRes.status, 200);

    const bootDraft = (await (await fetch(`${baseUrl}/api/v1/storefront/bootstrap`)).json()) as {
      activeAnnouncement: unknown;
      settings: { insideDhakaCharge: number; outsideDhakaCharge: number; freeShippingThreshold: number };
    };
    assert.equal(bootDraft.activeAnnouncement, null);
    assert.equal(bootDraft.settings.insideDhakaCharge, 75);
    assert.equal(bootDraft.settings.outsideDhakaCharge, 140);
    assert.equal(bootDraft.settings.freeShippingThreshold, 6000);

    // 2. Publish with publishNewVersion=true exposes banner and increments version
    const pubRes = await fetch(`${baseUrl}/api/v1/admin/announcements`, {
      method: 'PUT',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'BrelvanoSPA',
      },
      body: JSON.stringify({
        enabled: true,
        text: 'Winter Couture Live Now',
        promoMessage: 'Complimentary Atelier Packaging',
        promoCode: 'COUTURE15',
        backgroundColor: '#0B0B0B',
        textColor: '#D4AF37',
        status: 'published',
        publishNewVersion: true,
      }),
    });
    assert.equal(pubRes.status, 200);
    const { announcement: pubAnn } = (await pubRes.json()) as {
      announcement: { id: string; version: number; promoCode: string };
    };
    assert.ok(pubAnn.version >= 2);
    assert.equal(pubAnn.promoCode, 'COUTURE15');

    const bootPub = (await (await fetch(`${baseUrl}/api/v1/storefront/bootstrap`)).json()) as {
      activeAnnouncement: { id: string; text: string; version: number } | null;
    };
    assert.equal(bootPub.activeAnnouncement?.id, pubAnn.id);
    assert.equal(bootPub.activeAnnouncement?.text, 'Winter Couture Live Now');

    // 3. Disable globally -> activeAnnouncement becomes null
    const offRes = await fetch(`${baseUrl}/api/v1/admin/announcements`, {
      method: 'PUT',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'BrelvanoSPA',
      },
      body: JSON.stringify({
        enabled: false,
        text: 'Winter Couture Live Now',
        backgroundColor: '#0B0B0B',
        textColor: '#D4AF37',
        status: 'published',
      }),
    });
    assert.equal(offRes.status, 200);
    const bootOff = (await (await fetch(`${baseUrl}/api/v1/storefront/bootstrap`)).json()) as {
      activeAnnouncement: unknown;
    };
    assert.equal(bootOff.activeAnnouncement, null);

    revokeSession({ headers: { cookie: cookiePair } } as unknown as Parameters<typeof revokeSession>[0]);
  });

  it('manages Promotional Popups with URL sanitization, global toggle, and storefront delivery', async () => {
    const { cookiePair } = await loginViaEnvAdmin();

    // 1. Unsafe CTA URL rejected (400)
    const unsafePopup = await fetch(`${baseUrl}/api/v1/admin/popups`, {
      method: 'POST',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'BrelvanoSPA',
      },
      body: JSON.stringify({
        name: 'Unsafe Popup',
        title: 'XSS Attempt',
        ctaText: 'Click',
        ctaUrl: 'javascript:alert(1)',
        delaySeconds: 2,
        frequency: 'once_per_session',
        deviceTarget: 'both',
        status: 'published',
      }),
    });
    assert.equal(unsafePopup.status, 400);

    // 2. Create published popup -> exposed as activePopup in bootstrap
    const createRes = await fetch(`${baseUrl}/api/v1/admin/popups`, {
      method: 'POST',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'BrelvanoSPA',
      },
      body: JSON.stringify({
        name: 'Eid Atelier Launch',
        title: 'Unlock 15% Off Your First Order',
        description: 'Curated tailoring and evening silhouettes.',
        offerText: '15% OFF PRIVATE OFFER',
        couponCode: 'ATELIER15',
        ctaText: 'Shop New Arrivals',
        ctaUrl: '/new-arrivals',
        delaySeconds: 3,
        frequency: 'once_per_session',
        deviceTarget: 'both',
        status: 'published',
      }),
    });
    assert.equal(createRes.status, 201);
    const { popup } = (await createRes.json()) as { popup: { id: string; couponCode: string } };
    assert.equal(popup.couponCode, 'ATELIER15');

    const bootActive = (await (await fetch(`${baseUrl}/api/v1/storefront/bootstrap`)).json()) as {
      activePopup: { id: string; couponCode: string } | null;
      popupGlobalEnabled: boolean;
    };
    assert.equal(bootActive.popupGlobalEnabled, true);
    assert.equal(bootActive.activePopup?.id, popup.id);

    // 3. Global popup disable -> activePopup becomes null
    const disableGlobal = await fetch(`${baseUrl}/api/v1/admin/popups/global`, {
      method: 'PATCH',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'BrelvanoSPA',
      },
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal(disableGlobal.status, 200);

    const bootDisabled = (await (await fetch(`${baseUrl}/api/v1/storefront/bootstrap`)).json()) as {
      activePopup: unknown;
      popupGlobalEnabled: boolean;
    };
    assert.equal(bootDisabled.popupGlobalEnabled, false);
    assert.equal(bootDisabled.activePopup, null);

    // 4. Delete popup -> clean removal
    const delRes = await fetch(`${baseUrl}/api/v1/admin/popups/${popup.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookiePair, 'X-Requested-With': 'BrelvanoSPA' },
    });
    assert.equal(delRes.status, 200);

    revokeSession({ headers: { cookie: cookiePair } } as unknown as Parameters<typeof revokeSession>[0]);
  });

  it('deletes products cleanly via cookie+CSRF and Bearer auth without breaking session, and serves no-store storefront headers', async () => {
    const { cookiePair, token } = await loginViaEnvAdmin();

    // Fetch a real category ID first
    const catRes = await fetch(`${baseUrl}/api/v1/admin/categories`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(catRes.status, 200);
    const { categories } = (await catRes.json()) as { categories: Array<{ id: string }> };
    const categoryId = categories[0]?.id;
    assert.ok(categoryId, 'Expected at least one seeded category');

    const createPayload = (suffix: string) => ({
      name: `Test Obsidian Coat ${suffix}`,
      sku: `BRV-DEL-${suffix}`,
      brand: 'Brelvano',
      categoryId,
      subcategory: 'Coats',
      description: 'Luxury double-breasted wool coat for deletion test.',
      regularPrice: 12000,
      discountedPrice: 9500,
      status: 'Active',
      sizeSelectionEnabled: true,
      images: ['/assets/aistudio/hero-banner.png'],
      variants: [
        {
          color: 'Obsidian',
          colorHex: '#111111',
          size: 'L',
          sku: `BRV-DEL-${suffix}-L`,
          stock: 5,
          priceAdjustment: 0,
          available: true,
        },
      ],
      specifications: { Brand: 'Brelvano' },
      featured: false,
      newArrival: false,
      bestSeller: false,
      trending: false,
      specialOffer: false,
    });

    // 1. Create + Delete using Cookie + CSRF header only
    const create1 = await fetch(`${baseUrl}/api/v1/admin/products`, {
      method: 'POST',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'BrelvanoSPA',
      },
      body: JSON.stringify(createPayload('COOKIE')),
    });
    assert.equal(create1.status, 201);
    const { product: prod1 } = (await create1.json()) as { product: { id: string } };

    const del1 = await fetch(`${baseUrl}/api/v1/admin/products/${prod1.id}`, {
      method: 'DELETE',
      headers: {
        Cookie: cookiePair,
        'X-Requested-With': 'BrelvanoSPA',
      },
    });
    assert.equal(del1.status, 200);
    const del1Body = (await del1.json()) as { ok: boolean };
    assert.equal(del1Body.ok, true);

    // 2. Verify deleted product is absent from admin catalog, public products, and storefront bootstrap (+ no-store header)
    const [catalogAfter, bootAfter] = await Promise.all([
      fetch(`${baseUrl}/api/v1/admin/catalog`, { headers: { Cookie: cookiePair } }),
      fetch(`${baseUrl}/api/v1/storefront/bootstrap`),
    ]);
    assert.equal(catalogAfter.status, 200);
    assert.equal(bootAfter.status, 200);
    assert.ok(
      (bootAfter.headers.get('cache-control') || '').includes('no-store'),
      'Expected no-store Cache-Control header on storefront bootstrap',
    );
    const catalogJson = (await catalogAfter.json()) as { products: Array<{ id: string }> };
    const bootJson = (await bootAfter.json()) as { products: Array<{ id: string }> };
    assert.equal(catalogJson.products.some((p) => p.id === prod1.id), false);
    assert.equal(bootJson.products.some((p) => p.id === prod1.id), false);

    // 3. Create + Delete using Bearer token & verify session remains valid
    const create2 = await fetch(`${baseUrl}/api/v1/admin/products`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(createPayload('BEARER')),
    });
    assert.equal(create2.status, 201);
    const { product: prod2 } = (await create2.json()) as { product: { id: string } };

    const del2 = await fetch(`${baseUrl}/api/v1/admin/products/${prod2.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(del2.status, 200);

    const meAfterDelete = await fetch(`${baseUrl}/api/v1/admin/auth/me`, {
      headers: { Authorization: `Bearer ${token}`, Cookie: cookiePair },
    });
    assert.equal(meAfterDelete.status, 200);

    // 4. Deleting a non-existent product returns 404
    const delMissing = await fetch(`${baseUrl}/api/v1/admin/products/prd-does-not-exist`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(delMissing.status, 404);

    revokeSession({ headers: { cookie: cookiePair } } as unknown as Parameters<typeof revokeSession>[0]);
  });
});
