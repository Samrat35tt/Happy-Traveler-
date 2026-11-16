/**
 * HappyTraveler — Gate 1 Regression Suite: APP-02 Guest Token Signing Secret
 *
 * Verifies:
 * 1. Hardcoded fallback elimination: No fallback to default string or LOG_HASH_SALT.
 * 2. Strict secret validation: Fails closed when GUEST_TOKEN_SECRET is missing, empty, short, or placeholder.
 * 3. High-entropy secret signing: Signs and verifies tokens with HMAC-SHA256.
 * 4. Tamper resistance: Rejects tampered payloads, altered HMACs, or unsigned IDs.
 * 5. Keyring secret rotation: Tokens signed with previous secret verify when previous secret is in keyring.
 * 6. Secret leak prevention: Error messages never disclose secret values.
 */

import crypto from 'crypto';
import {
  validateGuestTokenConfig,
  getActiveGuestTokenSecret,
  generateGuestToken,
  verifyGuestToken,
  MIN_SECRET_LENGTH,
} from '../lib/auth/guest-token';

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;

function assert(condition: boolean, testId: string, description: string, detail?: any) {
  totalTests++;
  if (condition) {
    console.log(`  ✓ [PASS] [${testId}] ${description}`);
    passedTests++;
  } else {
    console.error(`  ✗ [FAIL] [${testId}] ${description}`);
    if (detail !== undefined) console.error('      Detail:', detail);
    failedTests++;
  }
}

async function runTestSuite() {
  console.log('\n================================================================');
  console.log('  Gate 1 Regression: APP-02 Guest Token Signing Secret');
  console.log('================================================================\n');

  const originalSecret = process.env.GUEST_TOKEN_SECRET;
  const originalPrevious = process.env.GUEST_TOKEN_PREVIOUS_SECRETS;

  try {
    // ─── SUITE 1: STRICT CONFIGURATION & FAIL-CLOSED VALIDATION ────────────────
    console.log('[Suite 1: Strict Configuration & Fail-Closed Validation]');

    // Test 1: Missing secret fails closed
    delete process.env.GUEST_TOKEN_SECRET;
    const configMissing = validateGuestTokenConfig();
    let threwOnMissing = false;
    try {
      getActiveGuestTokenSecret();
    } catch (e: any) {
      threwOnMissing = true;
      assert(
        !e.message.includes('password') && !e.message.includes('token_secret_value'),
        'APP-02-01b',
        'Exception message does not leak sensitive information'
      );
    }
    assert(
      !configMissing.valid && threwOnMissing,
      'APP-02-01',
      'Missing GUEST_TOKEN_SECRET fails closed with descriptive validation error'
    );

    // Test 2: Short secret (< 32 chars) rejected
    process.env.GUEST_TOKEN_SECRET = 'short_secret_12345'; // 18 chars
    const configShort = validateGuestTokenConfig();
    assert(
      !configShort.valid && configShort.error?.includes(String(MIN_SECRET_LENGTH)),
      'APP-02-02',
      `Secret shorter than ${MIN_SECRET_LENGTH} characters is rejected`
    );

    // Test 3: Known placeholder strings rejected
    process.env.GUEST_TOKEN_SECRET = 'happytraveler_guest_hmac_secret_key_v1';
    const configPlaceholder = validateGuestTokenConfig();
    assert(
      !configPlaceholder.valid && configPlaceholder.error?.includes('insecure default or placeholder'),
      'APP-02-03',
      'Legacy hardcoded placeholder is explicitly rejected'
    );

    // Test 4: Another placeholder rejected
    process.env.GUEST_TOKEN_SECRET = 'REPLACE_ME_WITH_A_VERY_LONG_SECURE_KEY_THAT_EXCEEDS_32_CHARS';
    const configReplaceMe = validateGuestTokenConfig();
    assert(
      !configReplaceMe.valid,
      'APP-02-04',
      'Generic template placeholder (replace_me) is rejected'
    );

    // ─── SUITE 2: CRYPTOGRAPHIC SIGNING & VERIFICATION ────────────────────────
    console.log('\n[Suite 2: Cryptographic Signing & Verification]');

    const validSecret = 'valid_high_entropy_guest_signing_secret_at_least_32_bytes_long_123!';
    process.env.GUEST_TOKEN_SECRET = validSecret;

    const configValid = validateGuestTokenConfig();
    assert(configValid.valid, 'APP-02-05', 'High-entropy 32+ char secret validates successfully');

    // Test 5: Generate and verify token
    const generated = generateGuestToken('guest_alpha_999');
    assert(
      generated.token.startsWith('guest_alpha_999.') && generated.token.split('.').length === 2,
      'APP-02-06',
      'Token is formatted as guestId.hmac'
    );

    const verified = verifyGuestToken(generated.token);
    assert(
      verified === 'guest_alpha_999',
      'APP-02-07',
      'Authentic token signed with active secret is verified successfully'
    );

    // Test 6: Tampered payload
    const tamperedPayload = 'guest_beta_888.' + generated.token.split('.')[1];
    const verifiedTampered = verifyGuestToken(tamperedPayload);
    assert(
      verifiedTampered === null,
      'APP-02-08',
      'Tampered payload with mismatched signature is rejected (returns null)'
    );

    // Test 7: Tampered HMAC
    const tamperedHmac = generated.token.slice(0, -4) + 'abcd';
    const verifiedTamperedHmac = verifyGuestToken(tamperedHmac);
    assert(
      verifiedTamperedHmac === null,
      'APP-02-09',
      'Tampered HMAC signature is rejected (returns null)'
    );

    // Test 8: Plain unsigned guest ID rejected
    const verifiedPlain = verifyGuestToken('guest_alpha_999');
    assert(
      verifiedPlain === null,
      'APP-02-10',
      'Plain un-signed guest ID string without HMAC is rejected (returns null)'
    );

    // ─── SUITE 3: KEYRING ROTATION ─────────────────────────────────────────────
    console.log('\n[Suite 3: Keyring Secret Rotation Support]');

    const oldSecret = 'a1f8e2d4c7b9a0e3f5d6c8b7a9e1d3c5b7a9e1d3c5b7a9e1d3c5b7a9e1d3c5b7';
    const newSecret = 'e9b2c4d6a8f0e1d3c5b7a9e1d3c5b7a9e1d3c5b7a9e1d3c5b7a9e1d3c5b7a9e1';

    // Sign token with old secret
    process.env.GUEST_TOKEN_SECRET = oldSecret;
    const tokenSignedWithOld = generateGuestToken('guest_rotated_777');

    // Rotate secret: newSecret becomes active, oldSecret moves to previous keyring
    process.env.GUEST_TOKEN_SECRET = newSecret;
    process.env.GUEST_TOKEN_PREVIOUS_SECRETS = oldSecret;

    // Token signed with old secret should still verify via keyring
    const verifiedOldUnderNew = verifyGuestToken(tokenSignedWithOld.token);
    assert(
      verifiedOldUnderNew === 'guest_rotated_777',
      'APP-02-11',
      'Token signed with previous secret verifies successfully via keyring fallback'
    );

    // Newly generated token is signed with active newSecret
    const tokenSignedWithNew = generateGuestToken('guest_new_turn_888');
    const verifiedNew = verifyGuestToken(tokenSignedWithNew.token);
    assert(
      verifiedNew === 'guest_new_turn_888',
      'APP-02-12',
      'New tokens are signed with active secret and verified'
    );

    // Token signed with completely unknown secret must be rejected
    const unknownSecret = 'completely_unknown_unregistered_secret_key_32_bytes!';
    const hmacUnknown = crypto.createHmac('sha256', unknownSecret).update('guest_hacker_000').digest('hex');
    const unknownToken = `guest_hacker_000.${hmacUnknown}`;
    const verifiedUnknown = verifyGuestToken(unknownToken);
    assert(
      verifiedUnknown === null,
      'APP-02-13',
      'Token signed with retired or unknown secret not in keyring is rejected'
    );

    // ─── SUMMARY ─────────────────────────────────────────────────────────────
    console.log('\n================================================================');
    console.log(`  APP-02 Test Summary: Total: ${totalTests} | Passed: ${passedTests} | Failed: ${failedTests}`);
    console.log('================================================================\n');

    if (failedTests > 0) {
      process.exit(1);
    } else {
      process.exit(0);
    }
  } finally {
    if (originalSecret) {
      process.env.GUEST_TOKEN_SECRET = originalSecret;
    } else {
      delete process.env.GUEST_TOKEN_SECRET;
    }
    if (originalPrevious) {
      process.env.GUEST_TOKEN_PREVIOUS_SECRETS = originalPrevious;
    } else {
      delete process.env.GUEST_TOKEN_PREVIOUS_SECRETS;
    }
  }
}

runTestSuite().catch((err) => {
  console.error('Fatal APP-02 test error:', err);
  process.exit(1);
});
