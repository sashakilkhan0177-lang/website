import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Firestore,
} from 'firebase/firestore';
import firebaseAppletConfig from '../firebase-applet-config.json';
import {
  createKeyedSingleFlight,
  formatFirebaseAuthError,
} from '../src/shared/firebaseHelpers';
import type { Category, Order, Product, ShippingAddress } from '../src/shared/types';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

const env = (typeof import.meta !== 'undefined' && import.meta.env
  ? import.meta.env
  : {}) as Record<string, string | undefined>;

const resolvedFirebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || firebaseAppletConfig.apiKey,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || firebaseAppletConfig.authDomain,
  projectId: env.VITE_FIREBASE_PROJECT_ID || firebaseAppletConfig.projectId,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || firebaseAppletConfig.storageBucket,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || firebaseAppletConfig.messagingSenderId,
  appId: env.VITE_FIREBASE_APP_ID || firebaseAppletConfig.appId,
  ...(env.VITE_FIREBASE_MEASUREMENT_ID
    ? { measurementId: env.VITE_FIREBASE_MEASUREMENT_ID }
    : {}),
};

const resolvedFirestoreDatabaseId =
  firebaseAppletConfig.firestoreDatabaseId || '(default)';

export const firebaseAppConfig = {
  projectId: resolvedFirebaseConfig.projectId,
  firestoreDatabaseId: resolvedFirestoreDatabaseId,
  authDomain: resolvedFirebaseConfig.authDomain,
  storageBucket: resolvedFirebaseConfig.storageBucket,
};

const app: FirebaseApp =
  getApps().length > 0 ? getApps()[0] : initializeApp(resolvedFirebaseConfig);
export const firestoreDb: Firestore = getFirestore(app, resolvedFirestoreDatabaseId);
export const firebaseAuth: Auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

// Ensure persistent customer sessions across reloads
if (typeof window !== 'undefined') {
  setPersistence(firebaseAuth, browserLocalPersistence).catch(() => {});
}

const runProfileSingleFlight = createKeyedSingleFlight<{ wishlistProductIds: string[] }>();
const runOrderSyncSingleFlight = createKeyedSingleFlight<void>();

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: firebaseAuth.currentUser?.uid,
      email: firebaseAuth.currentUser?.email,
      emailVerified: firebaseAuth.currentUser?.emailVerified,
      isAnonymous: firebaseAuth.currentUser?.isAnonymous,
      tenantId: firebaseAuth.currentUser?.tenantId,
      providerInfo:
        firebaseAuth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Validate Firestore connectivity on app startup
async function testConnection() {
  try {
    await getDocFromServer(doc(firestoreDb, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

// Optional Firebase App Check (enabled automatically when VITE_FIREBASE_RECAPTCHA_SITE_KEY is configured)
async function initOptionalAppCheck() {
  const siteKey = env.VITE_FIREBASE_RECAPTCHA_SITE_KEY;
  if (!siteKey || typeof window === 'undefined') return;
  try {
    const { initializeAppCheck, ReCaptchaV3Provider } = await import('firebase/app-check');
    initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(siteKey),
      isTokenAutoRefreshEnabled: true,
    });
  } catch {
    // Non-blocking in local dev / preview
  }
}

let analyticsInstancePromise: Promise<import('firebase/analytics').Analytics | null> | null = null;

function getOptionalAnalytics(): Promise<import('firebase/analytics').Analytics | null> {
  if (typeof window === 'undefined' || !resolvedFirebaseConfig.measurementId) {
    return Promise.resolve(null);
  }
  if (!analyticsInstancePromise) {
    analyticsInstancePromise = import('firebase/analytics')
      .then(async ({ getAnalytics, isSupported }) => {
        const supported = await isSupported();
        return supported ? getAnalytics(app) : null;
      })
      .catch(() => null);
  }
  return analyticsInstancePromise;
}

export async function trackFirebaseAnalyticsEvent(
  eventName: string,
  params?: Record<string, unknown>,
): Promise<void> {
  try {
    const analytics = await getOptionalAnalytics();
    if (!analytics) return;
    const { logEvent } = await import('firebase/analytics');
    logEvent(analytics, eventName, params);
  } catch {
    // Analytics never blocks storefront UX
  }
}

export async function requestFirebasePushToken(user: User): Promise<string | null> {
  const vapidKey = env.VITE_FIREBASE_VAPID_KEY;
  if (typeof window === 'undefined' || !vapidKey || !('Notification' in window)) return null;
  try {
    const { getMessaging, getToken, isSupported } = await import('firebase/messaging');
    if (!(await isSupported())) return null;
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return null;
    const messaging = getMessaging(app);
    const token = await getToken(messaging, { vapidKey });
    if (token && user.emailVerified) {
      await ensureFirebaseUserProfile(user);
      await updateDoc(doc(firestoreDb, 'users', user.uid), {
        fcmToken: token.slice(0, 512),
        updatedAt: serverTimestamp(),
      });
    }
    return token || null;
  } catch {
    return null;
  }
}

if (typeof window !== 'undefined') {
  testConnection();
  initOptionalAppCheck();
}

// ============================================================================
// FIREBASE AUTHENTICATION (Google Sign-In + Email/Password + Verification)
// ============================================================================
export async function signInWithGoogleFirebase(): Promise<User> {
  try {
    const cred = await signInWithPopup(firebaseAuth, googleProvider);
    await ensureFirebaseUserProfile(cred.user);
    return cred.user;
  } catch (error) {
    throw new Error(formatFirebaseAuthError(error));
  }
}

export async function registerWithEmailFirebase(
  email: string,
  password: string,
  displayName: string,
): Promise<{ user: User | null; unsupportedProvider?: boolean; verificationSent?: boolean }> {
  try {
    const cred = await createUserWithEmailAndPassword(firebaseAuth, email, password);
    if (displayName.trim()) {
      await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 100) }).catch(() => {});
    }
    let verificationSent = false;
    try {
      await sendEmailVerification(cred.user);
      verificationSent = true;
    } catch {
      verificationSent = false;
    }
    return { user: cred.user, verificationSent };
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
    if (code === 'auth/operation-not-allowed') {
      return { user: null, unsupportedProvider: true };
    }
    throw new Error(formatFirebaseAuthError(error));
  }
}

export async function loginWithEmailFirebase(
  email: string,
  password: string,
): Promise<{ user: User | null; unsupportedProvider?: boolean }> {
  try {
    const cred = await signInWithEmailAndPassword(firebaseAuth, email, password);
    if (cred.user.emailVerified) {
      await ensureFirebaseUserProfile(cred.user).catch(() => {});
    }
    return { user: cred.user };
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
    if (code === 'auth/operation-not-allowed' || code === 'auth/user-not-found') {
      return { user: null, unsupportedProvider: true };
    }
    throw new Error(formatFirebaseAuthError(error));
  }
}

export async function sendPasswordResetFirebase(email: string): Promise<boolean> {
  try {
    await sendPasswordResetEmail(firebaseAuth, email);
    return true;
  } catch {
    return false;
  }
}

export async function sendVerificationEmailFirebase(user: User): Promise<void> {
  await sendEmailVerification(user);
}

export async function signOutFirebase(): Promise<void> {
  await signOut(firebaseAuth);
}

export function subscribeFirebaseAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(firebaseAuth, callback);
}

// ============================================================================
// FIREBASE STORAGE (Upload with Progress + Validation + Deletion)
// ============================================================================
const ALLOWED_IMAGE_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export function validateImageFile(file: File): string | null {
  if (!ALLOWED_IMAGE_MIME.has(file.type)) {
    return 'Only JPG, PNG, WebP, GIF, or AVIF images are allowed.';
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return 'Image exceeds the 5 MB upload limit.';
  }
  return null;
}

export async function uploadImageToFirebaseStorage(
  file: File,
  folder: 'products' | 'categories' | 'banners' | 'promotions' | `users/${string}/avatar`,
  onProgress?: (percent: number) => void,
): Promise<{ url: string; storagePath: string }> {
  const validationError = validateImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }
  const {
    getDownloadURL,
    getStorage,
    ref: storageRef,
    uploadBytesResumable,
  } = await import('firebase/storage');
  const storage = getStorage(app);
  const ext = file.name.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'jpg';
  const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const storagePath = `${folder}/${safeName}`;
  const fileRef = storageRef(storage, storagePath);

  return new Promise((resolve, reject) => {
    const task = uploadBytesResumable(fileRef, file, {
      contentType: file.type,
      cacheControl: 'public,max-age=31536000',
    });
    task.on(
      'state_changed',
      (snapshot) => {
        if (onProgress && snapshot.totalBytes > 0) {
          onProgress(Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
        }
      },
      (error) => reject(error),
      async () => {
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          resolve({ url, storagePath });
        } catch (err) {
          reject(err);
        }
      },
    );
  });
}

export async function deleteFirebaseStorageFile(pathOrUrl: string): Promise<void> {
  if (!pathOrUrl) return;
  try {
    const { deleteObject, getStorage, ref: storageRef } = await import('firebase/storage');
    const storage = getStorage(app);
    const ref = storageRef(storage, pathOrUrl);
    await deleteObject(ref);
  } catch {
    // Ignore if local /api/uploads asset or already removed
  }
}

// ============================================================================
// CLOUD FIRESTORE — USER PROFILE, WISHLIST, CART, ADDRESSES & ORDERS
// ============================================================================
export function ensureFirebaseUserProfile(
  user: User,
  wishlistIds: string[] = [],
): Promise<{ wishlistProductIds: string[] }> {
  if (!user.emailVerified) {
    return Promise.resolve({ wishlistProductIds: wishlistIds });
  }
  return runProfileSingleFlight(user.uid, async () => {
    const path = `users/${user.uid}`;
    const ref = doc(firestoreDb, 'users', user.uid);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const data = snap.data();
        const existingWishlist = Array.isArray(data.wishlistProductIds)
          ? data.wishlistProductIds.filter((x): x is string => typeof x === 'string')
          : [];
        return { wishlistProductIds: existingWishlist };
      }
      const safeWishlist = Array.from(new Set(wishlistIds))
        .map((id) => id.trim().slice(0, 64))
        .filter(Boolean)
        .slice(0, 50);

      await setDoc(ref, {
        uid: user.uid,
        displayName: (user.displayName || user.email?.split('@')[0] || 'Brelvano Client').slice(0, 100),
        email: (user.email || `${user.uid}@users.brelvano.local`).slice(0, 150),
        ...(user.photoURL ? { photoURL: user.photoURL.slice(0, 500) } : {}),
        wishlistProductIds: safeWishlist,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { wishlistProductIds: safeWishlist };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  });
}

export async function syncFirebaseWishlist(user: User, wishlistIds: string[]): Promise<void> {
  if (!user.emailVerified) return;
  const path = `users/${user.uid}`;
  const safeWishlist = Array.from(new Set(wishlistIds))
    .map((id) => id.trim().slice(0, 64))
    .filter(Boolean)
    .slice(0, 50);
  try {
    await ensureFirebaseUserProfile(user, safeWishlist);
    await updateDoc(doc(firestoreDb, 'users', user.uid), {
      wishlistProductIds: safeWishlist,
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(firestoreDb, 'wishlists', user.uid), {
      uid: user.uid,
      productIds: safeWishlist,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncCartToFirestore(
  user: User,
  items: Array<{ productId: string; variantId: string; quantity: number }>,
): Promise<void> {
  if (!user.emailVerified) return;
  const path = `carts/${user.uid}`;
  const bounded = items.slice(0, 50).map((it) => ({
    productId: String(it.productId).slice(0, 64),
    variantId: String(it.variantId).slice(0, 64),
    quantity: Math.max(1, Math.min(99, Number(it.quantity) || 1)),
  }));
  try {
    await setDoc(doc(firestoreDb, 'carts', user.uid), {
      uid: user.uid,
      items: bounded,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncUserAddressesToFirestore(
  user: User,
  addresses: ShippingAddress[],
  phone?: string,
): Promise<void> {
  if (!user.emailVerified) return;
  const path = `users/${user.uid}`;
  try {
    await ensureFirebaseUserProfile(user);
    await updateDoc(doc(firestoreDb, 'users', user.uid), {
      addresses: addresses.slice(0, 10),
      ...(phone ? { phone: phone.slice(0, 40) } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function syncOrderToFirestore(user: User, order: Order): Promise<void> {
  if (!user.emailVerified) return Promise.resolve();
  const safeOrderId = order.orderNumber.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  if (!safeOrderId) return Promise.resolve();

  return runOrderSyncSingleFlight(`${user.uid}::${safeOrderId}`, async () => {
    const path = `users/${user.uid}/orders/${safeOrderId}`;
    const orderRef = doc(firestoreDb, 'users', user.uid, 'orders', safeOrderId);
    const topOrderRef = doc(firestoreDb, 'orders', safeOrderId);
    try {
      await ensureFirebaseUserProfile(user);
      const existing = await getDoc(orderRef);
      if (existing.exists()) {
        return;
      }
      const payload = {
        orderNumber: safeOrderId,
        ownerUid: user.uid,
        status: 'New',
        totalAmount: Math.max(0, Number(order.totalAmount) || 0),
        deliveryCharge: Math.max(0, Number(order.deliveryCharge) || 0),
        paymentMethod: order.paymentMethod,
        itemCount: Math.max(
          1,
          order.items.reduce((sum, i) => sum + (Number(i.quantity) || 1), 0),
        ),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(orderRef, payload);
      await setDoc(topOrderRef, payload).catch(() => {});
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  });
}

export interface FirebaseSyncedOrderSummary {
  orderNumber: string;
  status: string;
  totalAmount: number;
  deliveryCharge: number;
  paymentMethod: string;
  itemCount: number;
}

export async function fetchFirebaseUserOrders(user: User): Promise<FirebaseSyncedOrderSummary[]> {
  if (!user.emailVerified) return [];
  const path = `users/${user.uid}/orders`;
  try {
    const q = query(
      collection(firestoreDb, 'users', user.uid, 'orders'),
      where('ownerUid', '==', user.uid),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        orderNumber: String(data.orderNumber || d.id),
        status: String(data.status || 'New'),
        totalAmount: Number(data.totalAmount || 0),
        deliveryCharge: Number(data.deliveryCharge || 0),
        paymentMethod: String(data.paymentMethod || 'Cash on Delivery'),
        itemCount: Number(data.itemCount || 1),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ============================================================================
// CLOUD FIRESTORE — ADMIN CATALOG SYNC (Categories & Products)
// ============================================================================
export async function syncCategoryToFirestore(category: Category): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user || !user.emailVerified) return;
  const safeId = category.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!safeId) return;
  const path = `categories/${safeId}`;
  try {
    await setDoc(doc(firestoreDb, 'categories', safeId), {
      id: safeId,
      name: category.name.slice(0, 120),
      slug: category.slug.slice(0, 120),
      description: (category.description || '').slice(0, 1000),
      subcategories: (category.subcategories || []).slice(0, 40),
      displayOrder: Math.max(0, Math.min(1000, Number(category.displayOrder) || 0)),
      featured: Boolean(category.featured),
      status: category.status === 'Inactive' ? 'Inactive' : 'Active',
      ...(category.image ? { image: category.image.slice(0, 600) } : {}),
      ...(category.bannerImage ? { bannerImage: category.bannerImage.slice(0, 600) } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Only Firebase-verified admins write to Firestore catalog; Express DB remains authoritative
  }
}

export async function deleteCategoryFromFirestore(categoryId: string): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user || !user.emailVerified) return;
  const safeId = categoryId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!safeId) return;
  try {
    await deleteDoc(doc(firestoreDb, 'categories', safeId));
  } catch {
    // Non-blocking fallback
  }
}

export async function syncProductToFirestore(product: Product): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user || !user.emailVerified) return;
  const safeId = product.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!safeId) return;
  const ref = doc(firestoreDb, 'products', safeId);
  try {
    const existing = await getDoc(ref);
    const payload = {
      id: safeId,
      name: product.name.slice(0, 200),
      slug: product.slug.slice(0, 200),
      sku: product.sku.slice(0, 64),
      brand: (product.brand || 'Brelvano').slice(0, 100),
      categoryId: product.categoryId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128),
      subcategory: (product.subcategory || '').slice(0, 120),
      description: (product.description || '').slice(0, 5000),
      regularPrice: Math.max(1, Number(product.regularPrice) || 1),
      discountedPrice: Math.max(0, Number(product.discountedPrice) || 0),
      images: (product.images || []).slice(0, 12),
      variants: (product.variants || []).slice(0, 100),
      sizeSelectionEnabled: product.sizeSelectionEnabled !== false,
      featured: Boolean(product.featured),
      newArrival: Boolean(product.newArrival),
      bestSeller: Boolean(product.bestSeller),
      trending: Boolean(product.trending),
      specialOffer: Boolean(product.specialOffer),
      status: product.status || 'Active',
      ratingAverage: Number(product.ratingAverage || 5),
      ratingCount: Number(product.ratingCount || 0),
      createdAt: existing.exists() ? existing.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
  } catch {
    // Non-blocking fallback if current browser session isn't Firebase-admin authenticated
  }
}

export async function deleteProductFromFirestore(productId: string): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user || !user.emailVerified) return;
  const safeId = productId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!safeId) return;
  try {
    await deleteDoc(doc(firestoreDb, 'products', safeId));
  } catch {
    // Non-blocking fallback
  }
}
