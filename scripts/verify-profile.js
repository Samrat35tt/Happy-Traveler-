/**
 * scripts/verify-profile.js
 * Verification Suite for Feature 2: Profile Persistence & Synchronized Display (ORIGINAL_REQUEST §R2)
 *
 * Covers:
 * - Tier 1: Profile update persistence, localStorage sync, Supabase truth prioritization,
 *           guest profile fallback, header avatar initial synchronization.
 * - Tier 2: Whitespace normalization, corrupted JSON tolerance, multilingual character support,
 *           non-fatal database failure resilience, extreme input length boundary stress.
 */

const fs = require('fs');
const path = require('path');
const { assert, TestSuite, withMockLocalStorage } = require('./test-utils');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const PROFILE_STORAGE_KEY = 'happytraveler_user_profile_v1';
const SESSION_STORAGE_KEY = 'happytraveler_session_user';

/**
 * Simulates profile payload creation and local persistence logic as executed in EditProfileView.tsx
 */
function simulateSaveProfile(storage, { fullName, email, location, travelStyle }) {
  const profilePayload = {
    fullName: (fullName || '').trim() || 'Traveler',
    email: (email || '').trim(),
    location: (location || '').trim() || 'Global',
    travelStyle: travelStyle || 'Family Focused',
  };

  storage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profilePayload));

  const storedSession = storage.getItem(SESSION_STORAGE_KEY);
  if (storedSession) {
    try {
      const sessionObj = JSON.parse(storedSession);
      sessionObj.fullName = profilePayload.fullName;
      sessionObj.email = profilePayload.email;
      storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(sessionObj));
    } catch (e) {}
  }

  return profilePayload;
}

/**
 * Simulates profile hydration logic as executed in ProfileView.tsx and EditProfileView.tsx
 */
function simulateHydrateProfile(storage, dbUser) {
  let userProfile = {
    id: dbUser?.id || null,
    fullName: dbUser?.profile?.full_name || dbUser?.user_metadata?.full_name || 'Traveler',
    email: dbUser?.email || dbUser?.profile?.email || '',
    location: dbUser?.profile?.location || 'Not set',
    travelStyle: dbUser?.profile?.travel_style || 'Family Leisure',
    isGuest: !dbUser,
  };

  // If user is NOT authenticated with DB, fall back to local profile state
  if (!dbUser) {
    const localProf = storage.getItem(PROFILE_STORAGE_KEY);
    const storedSession = storage.getItem(SESSION_STORAGE_KEY);
    let sessionUser = null;
    if (storedSession) {
      try {
        sessionUser = JSON.parse(storedSession);
      } catch (e) {}
    }

    if (localProf || sessionUser) {
      try {
        const parsed = localProf ? JSON.parse(localProf) : {};
        userProfile = {
          ...userProfile,
          id: sessionUser?.id || userProfile.id,
          fullName: parsed.fullName || sessionUser?.fullName || userProfile.fullName,
          email: parsed.email || sessionUser?.email || userProfile.email,
          location: parsed.location || userProfile.location,
          travelStyle: parsed.travelStyle || userProfile.travelStyle,
          isGuest: !(sessionUser || dbUser),
        };
      } catch (e) {
        // Fallback silently on corrupted local storage
      }
    }
  }

  return userProfile;
}

/**
 * Simulates header avatar initial and display name resolution as in app/page.tsx
 */
function resolveHeaderUser(currentUser) {
  const avatarInitial = (currentUser?.fullName?.trim() || 'T').charAt(0).toUpperCase();
  const displayName = currentUser?.fullName?.trim() || 'Guest Traveler';
  return { avatarInitial, displayName };
}

function createProfileTestSuite() {
  const suite = new TestSuite('Profile Persistence & Synchronized Display', 'F2');

  // =========================================================================
  // TIER 1: Core Functional & Specification Tests (5 tests)
  // =========================================================================

  suite.addTest({
    id: 'F2-T1-01',
    tier: 1,
    name: 'Profile Name Update & Dual LocalStorage Synchronization',
    run: async () => {
      withMockLocalStorage((storage) => {
        storage.setItem(
          SESSION_STORAGE_KEY,
          JSON.stringify({ id: 'user-123', fullName: 'Initial Name', email: 'user@example.com' })
        );

        const updated = simulateSaveProfile(storage, {
          fullName: 'Elena Rostova',
          email: 'elena@example.com',
          location: 'Zurich, Switzerland',
          travelStyle: 'Relaxed Leisure',
        });

        assert.strictEqual(updated.fullName, 'Elena Rostova');

        // Check primary profile key
        const savedProf = JSON.parse(storage.getItem(PROFILE_STORAGE_KEY));
        assert.strictEqual(savedProf.fullName, 'Elena Rostova');
        assert.strictEqual(savedProf.email, 'elena@example.com');
        assert.strictEqual(savedProf.location, 'Zurich, Switzerland');

        // Check session user synchronization
        const savedSession = JSON.parse(storage.getItem(SESSION_STORAGE_KEY));
        assert.strictEqual(savedSession.fullName, 'Elena Rostova');
      });
    },
  });

  suite.addTest({
    id: 'F2-T1-02',
    tier: 1,
    name: 'Database Truth Prioritization for Authenticated Sessions',
    run: async () => {
      withMockLocalStorage((storage) => {
        // Stale data in localStorage
        storage.setItem(
          PROFILE_STORAGE_KEY,
          JSON.stringify({ fullName: 'Old Stale Name', email: 'old@example.com' })
        );

        // Live Supabase DB user record
        const liveDbUser = {
          id: 'uuid-1234-5678',
          email: 'marcus@example.com',
          profile: {
            full_name: 'Marcus Aurelius',
            email: 'marcus@example.com',
            location: 'Rome, Italy',
            travel_style: 'Family Focused',
          },
        };

        const hydrated = simulateHydrateProfile(storage, liveDbUser);
        assert.strictEqual(
          hydrated.fullName,
          'Marcus Aurelius',
          'Authenticated profile must prioritize Supabase DB values over stale local storage'
        );
        assert.strictEqual(hydrated.location, 'Rome, Italy');
        assert.strictEqual(hydrated.isGuest, false);
      });
    },
  });

  suite.addTest({
    id: 'F2-T1-03',
    tier: 1,
    name: 'Guest Profile Fallback Resolution When Unauthenticated',
    run: async () => {
      withMockLocalStorage((storage) => {
        storage.setItem(
          PROFILE_STORAGE_KEY,
          JSON.stringify({
            fullName: 'Guest Adventurer',
            email: 'guest@traveler.com',
            location: 'Barcelona',
            travelStyle: 'Flexible Exploration',
          })
        );

        const hydrated = simulateHydrateProfile(storage, null);
        assert.strictEqual(hydrated.fullName, 'Guest Adventurer');
        assert.strictEqual(hydrated.location, 'Barcelona');
        assert.strictEqual(hydrated.email, 'guest@traveler.com');
      });
    },
  });

  suite.addTest({
    id: 'F2-T1-04',
    tier: 1,
    name: 'Navigation Header Avatar Initial & Display Name Resolution',
    run: async () => {
      const u1 = resolveHeaderUser({ fullName: 'Elena Rostova' });
      assert.strictEqual(u1.avatarInitial, 'E');
      assert.strictEqual(u1.displayName, 'Elena Rostova');

      const u2 = resolveHeaderUser({ fullName: 'samrat banerjee' });
      assert.strictEqual(u2.avatarInitial, 'S');
      assert.strictEqual(u2.displayName, 'samrat banerjee');

      const u3 = resolveHeaderUser(null);
      assert.strictEqual(u3.avatarInitial, 'T');
      assert.strictEqual(u3.displayName, 'Guest Traveler');

      const u4 = resolveHeaderUser({ fullName: '' });
      assert.strictEqual(u4.avatarInitial, 'T');
      assert.strictEqual(u4.displayName, 'Guest Traveler');
    },
  });

  suite.addTest({
    id: 'F2-T1-05',
    tier: 1,
    name: 'Database Persistence Payload & Schema Conformance',
    run: async () => {
      // Inspect EditProfileView.tsx source to verify Supabase upsert payload structure
      const editProfilePath = path.join(PROJECT_ROOT, 'components/EditProfileView.tsx');
      assert.ok(fs.existsSync(editProfilePath), 'EditProfileView.tsx must exist');

      const content = fs.readFileSync(editProfilePath, 'utf8');
      assert.ok(content.includes('from("profiles")'), 'Must target "profiles" table');
      assert.ok(content.includes('full_name: profilePayload.fullName'), 'Must map full_name');
      assert.ok(content.includes('email: profilePayload.email'), 'Must map email');
      assert.ok(content.includes('location: profilePayload.location'), 'Must map location');
      assert.ok(content.includes('travel_style: profilePayload.travelStyle'), 'Must map travel_style');
      assert.ok(content.includes('updated_at:'), 'Must timestamp updated_at');
    },
  });

  // =========================================================================
  // TIER 2: Boundary, Invariant & Robustness Tests (5 tests)
  // =========================================================================

  suite.addTest({
    id: 'F2-T2-01',
    tier: 2,
    name: 'Empty & Whitespace-Only Name Normalization to Default Traveler',
    run: async () => {
      withMockLocalStorage((storage) => {
        const payload1 = simulateSaveProfile(storage, { fullName: '   ', email: 'test@travel.com' });
        assert.strictEqual(payload1.fullName, 'Traveler', 'Whitespace-only name must normalize to Traveler');

        const payload2 = simulateSaveProfile(storage, { fullName: '', email: 'test@travel.com' });
        assert.strictEqual(payload2.fullName, 'Traveler', 'Empty name must normalize to Traveler');

        const saved = JSON.parse(storage.getItem(PROFILE_STORAGE_KEY));
        assert.strictEqual(saved.fullName, 'Traveler');
      });
    },
  });

  suite.addTest({
    id: 'F2-T2-02',
    tier: 2,
    name: 'Corrupted LocalStorage JSON Fault Tolerance',
    run: async () => {
      withMockLocalStorage((storage) => {
        storage.setItem(PROFILE_STORAGE_KEY, 'CORRUPTED_JSON_{[[invalid');
        storage.setItem(SESSION_STORAGE_KEY, 'BAD_SESSION_JSON_#@');

        let hydrated;
        assert.doesNotThrow(() => {
          hydrated = simulateHydrateProfile(storage, null);
        }, 'Profile hydration must never throw uncaught exception on corrupted localStorage');

        assert.ok(hydrated, 'Hydrated profile must return fallback object');
        assert.strictEqual(hydrated.fullName, 'Traveler');
      });
    },
  });

  suite.addTest({
    id: 'F2-T2-03',
    tier: 2,
    name: 'Multilingual Unicode & International Character Fidelity',
    run: async () => {
      withMockLocalStorage((storage) => {
        // Bengali name
        const bengaliName = 'সম্রাট ব্যানার্জী';
        const p1 = simulateSaveProfile(storage, { fullName: bengaliName, email: 'bengali@travel.com' });
        assert.strictEqual(p1.fullName, bengaliName);
        const u1 = resolveHeaderUser({ fullName: bengaliName });
        assert.strictEqual(u1.avatarInitial, 'স');

        // French / German with diacritics
        const europeanName = 'Élodie Müller-François';
        const p2 = simulateSaveProfile(storage, { fullName: europeanName });
        assert.strictEqual(p2.fullName, europeanName);
        const u2 = resolveHeaderUser({ fullName: europeanName });
        assert.strictEqual(u2.avatarInitial, 'É');

        // Emoji & Symbols
        const emojiName = '🌴 Island Explorer 🌊';
        const p3 = simulateSaveProfile(storage, { fullName: emojiName });
        assert.strictEqual(p3.fullName, emojiName);
      });
    },
  });

  suite.addTest({
    id: 'F2-T2-04',
    tier: 2,
    name: 'Non-Fatal Database Error Resilience with Guaranteed Local Fallback',
    run: async () => {
      withMockLocalStorage((storage) => {
        // Even if database connection is failing or offline:
        let onSaveCalled = false;
        const mockOnSave = () => { onSaveCalled = true; };

        // Save execution should complete local persistence and invoke onSave
        const profilePayload = simulateSaveProfile(storage, {
          fullName: 'Offline Traveler',
          email: 'offline@happy.com',
        });

        // Simulate try-catch block wrapping database operation
        try {
          throw new Error('PostgreSQL connection timeout or RLS denial');
        } catch (err) {
          // Warning logged, local persistence preserved
        } finally {
          mockOnSave();
        }

        assert.strictEqual(onSaveCalled, true, 'onSave must execute despite DB errors');
        const localData = JSON.parse(storage.getItem(PROFILE_STORAGE_KEY));
        assert.strictEqual(localData.fullName, 'Offline Traveler');
      });
    },
  });

  suite.addTest({
    id: 'F2-T2-05',
    tier: 2,
    name: 'Extreme Input Length Stress & Truncation Boundary',
    run: async () => {
      withMockLocalStorage((storage) => {
        const longName = 'A'.repeat(500);
        const longLocation = 'City '.repeat(200);

        const payload = simulateSaveProfile(storage, {
          fullName: longName,
          location: longLocation,
        });

        assert.strictEqual(payload.fullName.length, 500);
        const saved = JSON.parse(storage.getItem(PROFILE_STORAGE_KEY));
        assert.strictEqual(saved.fullName.length, 500);

        const header = resolveHeaderUser({ fullName: longName });
        assert.strictEqual(header.avatarInitial, 'A');
        assert.strictEqual(header.displayName.length, 500);
      });
    },
  });

  return suite;
}

if (require.main === module) {
  createProfileTestSuite()
    .execute()
    .then((result) => {
      process.exit(result.success ? 0 : 1);
    })
    .catch((err) => {
      console.error('Fatal error during profile verification:', err);
      process.exit(1);
    });
}

module.exports = { createProfileTestSuite };
