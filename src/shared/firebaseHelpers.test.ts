import test from 'node:test';
import assert from 'node:assert/strict';
import { createKeyedSingleFlight, formatFirebaseAuthError } from './firebaseHelpers';

test('createKeyedSingleFlight deduplicates concurrent calls for the same key', async () => {
  const runOnce = createKeyedSingleFlight<string>();
  let executions = 0;

  const task = async () => {
    const callNum = ++executions;
    await new Promise((resolve) => setTimeout(resolve, 15));
    return `result-${callNum}`;
  };

  const [a, b, c] = await Promise.all([
    runOnce('uid-1', task),
    runOnce('uid-1', task),
    runOnce('uid-2', task),
  ]);

  assert.equal(a, 'result-1');
  assert.equal(b, 'result-1');
  assert.equal(c, 'result-2');
  assert.equal(executions, 2);

  // After settling, a subsequent call for uid-1 runs fresh
  const d = await runOnce('uid-1', task);
  assert.equal(d, 'result-3');
  assert.equal(executions, 3);
});

test('createKeyedSingleFlight clears key after rejection so retries succeed', async () => {
  const runOnce = createKeyedSingleFlight<number>();
  let attempt = 0;

  await assert.rejects(
    () =>
      runOnce('uid-err', async () => {
        attempt += 1;
        throw new Error('transient');
      }),
    /transient/,
  );

  const recovered = await runOnce('uid-err', async () => {
    attempt += 1;
    return 42;
  });

  assert.equal(recovered, 42);
  assert.equal(attempt, 2);
});

test('formatFirebaseAuthError maps common auth error codes to readable messages', () => {
  assert.match(
    formatFirebaseAuthError({ code: 'auth/popup-blocked', message: 'raw' }),
    /blocked the Google sign-in popup/i,
  );
  assert.match(
    formatFirebaseAuthError({ code: 'auth/popup-closed-by-user', message: 'raw' }),
    /cancelled/i,
  );
  assert.match(
    formatFirebaseAuthError({ code: 'auth/unauthorized-domain', message: 'raw' }),
    /not yet authorized/i,
  );
  assert.match(
    formatFirebaseAuthError(new Error('Missing or insufficient permissions')),
    /security rules/i,
  );
});
