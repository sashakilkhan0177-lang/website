/**
 * Pure, framework-agnostic helpers for Firebase Auth error formatting and
 * single-flight deduplication of concurrent Firestore bootstrap writes.
 */

export function createKeyedSingleFlight<T>(): (
  key: string,
  task: () => Promise<T>,
) => Promise<T> {
  const inFlight = new Map<string, Promise<T>>();

  return (key: string, task: () => Promise<T>): Promise<T> => {
    const existing = inFlight.get(key);
    if (existing) {
      return existing;
    }

    const promise = Promise.resolve()
      .then(task)
      .finally(() => {
        if (inFlight.get(key) === promise) {
          inFlight.delete(key);
        }
      });

    inFlight.set(key, promise);
    return promise;
  };
}

export function formatFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const message = error instanceof Error ? error.message : String(error || '');

  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Google sign-in was cancelled before completion.';
    case 'auth/cancelled-popup-request':
      return 'Another sign-in window is already open. Please complete or close it and try again.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.';
    case 'auth/unauthorized-domain':
      return 'This preview domain is not yet authorized for Google sign-in in Firebase Auth.';
    case 'auth/network-request-failed':
      return 'Network error while connecting to Google sign-in. Please check your connection and try again.';
    case 'auth/too-many-requests':
      return 'Too many sign-in attempts. Please wait a moment and try again.';
    default:
      if (message.includes('permission-denied') || message.includes('Missing or insufficient permissions')) {
        return 'Signed in, but cloud profile sync was denied by security rules. Please refresh and try again.';
      }
      return message || 'Unable to sign in with Google right now. Please try again.';
  }
}
