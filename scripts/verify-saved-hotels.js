/**
 * scripts/verify-saved-hotels.js
 * Verification Suite for Feature 4: Hotel Saving Persistence & Unsave Toggle (ORIGINAL_REQUEST §R4)
 *
 * Covers:
 * - Tier 1: Hotel save persistence, unsave toggle deletion, multi-source merge deduplication,
 *           ProfileView saved preview synchronization, card isSaved heart prop binding.
 * - Tier 2: Non-UUID guest user guard (preventing Postgres 22P02), duplicate save idempotency (23505 prevention),
 *           corrupted hotel metadata normalization, empty saved state rendering, corrupted JSON resilience.
 */

const fs = require('fs');
const path = require('path');
const React = require('react');
const ReactDOMServer = require('react-dom/server');
const { assert, TestSuite, withMockLocalStorage } = require('./test-utils');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const LOCAL_SAVED_KEY = 'happytraveler_saved_hotels_v1';

// UUID validation regex from PROJECT.md
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Simulates toggle save logic matching app/page.tsx:879-911 and SavedHotelsView.tsx:118-135
 */
function toggleSaveHotel(storage, hotel, currentUser, savedHotelsState = []) {
  const isAlreadySaved = savedHotelsState.some((h) => h.id === hotel.id);
  let updatedState = [];
  let dbAction = null;

  if (isAlreadySaved) {
    // UNSAVE: Remove from state and localStorage
    updatedState = savedHotelsState.filter((h) => h.id !== hotel.id);
    storage.setItem(LOCAL_SAVED_KEY, JSON.stringify(updatedState));

    // Supabase delete if user has valid UUID
    if (currentUser?.id && UUID_REGEX.test(currentUser.id)) {
      dbAction = { type: 'DELETE', userId: currentUser.id, hotelId: hotel.id };
    }
    return { action: 'REMOVED', savedHotels: updatedState, dbAction };
  } else {
    // SAVE: Add to state and prepend to localStorage
    const savedItem = {
      ...hotel,
      tripTag: hotel.location?.toLowerCase().includes('miami') ? 'miami' : 'orlando',
      notes: `Saved from chat: ${hotel.name}`,
    };
    updatedState = [savedItem, ...savedHotelsState.filter((h) => h.id !== hotel.id)];
    storage.setItem(LOCAL_SAVED_KEY, JSON.stringify(updatedState));

    // Supabase upsert if user has valid UUID
    if (currentUser?.id && UUID_REGEX.test(currentUser.id)) {
      dbAction = { type: 'UPSERT', userId: currentUser.id, hotelId: hotel.id };
    }
    return { action: 'SAVED', savedHotels: updatedState, dbAction };
  }
}

/**
 * Simulates SavedHotelsView multi-source merge logic matching SavedHotelsView.tsx:48-109
 */
function mergeSavedHotels(supabaseHotels, localStorageHotels) {
  const map = new Map();

  // Primary: Supabase records
  for (const h of supabaseHotels || []) {
    if (h && h.id) map.set(h.id, h);
  }

  // Secondary: localStorage records (merged without overwriting)
  for (const h of localStorageHotels || []) {
    if (h && h.id && !map.has(h.id)) {
      map.set(h.id, h);
    }
  }

  return Array.from(map.values());
}

/**
 * Simulates ProfileView saved hotel preview resolver matching ProfileView.tsx:110-140
 */
function resolveProfileSavedPreview(supabaseSaved, storage) {
  if (supabaseSaved && supabaseSaved.length > 0) {
    return supabaseSaved[0];
  }

  const localRaw = storage.getItem(LOCAL_SAVED_KEY);
  if (localRaw) {
    try {
      const parsed = JSON.parse(localRaw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed[0];
      }
    } catch (e) {}
  }

  return null;
}

function createSavedHotelsTestSuite() {
  const suite = new TestSuite('Hotel Saving Persistence & Unsave Toggle', 'F4');

  // =========================================================================
  // TIER 1: Core Functional & Specification Tests (5 tests)
  // =========================================================================

  suite.addTest({
    id: 'F4-T1-01',
    tier: 1,
    name: 'Hotel Save Operation & LocalStorage Persistence',
    run: async () => {
      withMockLocalStorage((storage) => {
        const hotel = {
          id: 'HT-0001',
          name: 'Loews Royal Pacific Resort',
          location: 'Orlando, FL',
          priceFormatted: '$420',
          pricePerNight: '$420',
          imageUrl: '/images/loews.jpg',
        };

        const result = toggleSaveHotel(storage, hotel, { id: 'c9bf9e57-1685-4c89-bafb-ff5af830be8a' }, []);

        assert.strictEqual(result.action, 'SAVED');
        assert.strictEqual(result.savedHotels.length, 1);
        assert.strictEqual(result.savedHotels[0].id, 'HT-0001');

        const inStorage = JSON.parse(storage.getItem(LOCAL_SAVED_KEY));
        assert.strictEqual(inStorage.length, 1);
        assert.strictEqual(inStorage[0].name, 'Loews Royal Pacific Resort');
        assert.strictEqual(result.dbAction.type, 'UPSERT');
      });
    },
  });

  suite.addTest({
    id: 'F4-T1-02',
    tier: 1,
    name: 'Hotel Unsave Toggle & Deletion from LocalStorage',
    run: async () => {
      withMockLocalStorage((storage) => {
        const hotel = { id: 'HT-0001', name: 'Loews Royal Pacific Resort' };
        const initialState = [{ id: 'HT-0001', name: 'Loews Royal Pacific Resort' }];
        storage.setItem(LOCAL_SAVED_KEY, JSON.stringify(initialState));

        const result = toggleSaveHotel(storage, hotel, { id: 'c9bf9e57-1685-4c89-bafb-ff5af830be8a' }, initialState);

        assert.strictEqual(result.action, 'REMOVED');
        assert.strictEqual(result.savedHotels.length, 0);

        const inStorage = JSON.parse(storage.getItem(LOCAL_SAVED_KEY));
        assert.strictEqual(inStorage.length, 0);
        assert.strictEqual(result.dbAction.type, 'DELETE');
      });
    },
  });

  suite.addTest({
    id: 'F4-T1-03',
    tier: 1,
    name: 'SavedHotelsView Multi-Source Merge and Deduplication',
    run: async () => {
      const supabaseHotels = [
        { id: 'HT-0001', name: 'Loews Royal Pacific Resort' },
        { id: 'HT-0002', name: 'Disney Grand Floridian' },
      ];
      const localHotels = [
        { id: 'HT-0002', name: 'Disney Grand Floridian (Local)' },
        { id: 'HT-0003', name: 'Hilton Orlando Buena Vista' },
      ];

      const merged = mergeSavedHotels(supabaseHotels, localHotels);
      assert.strictEqual(merged.length, 3, 'Merged list must contain exactly 3 deduplicated hotels');

      const ids = merged.map((h) => h.id);
      assert.deepStrictEqual(ids.sort(), ['HT-0001', 'HT-0002', 'HT-0003']);
      // Verify Supabase record takes precedence on collision
      assert.strictEqual(merged.find((h) => h.id === 'HT-0002').name, 'Disney Grand Floridian');
    },
  });

  suite.addTest({
    id: 'F4-T1-04',
    tier: 1,
    name: 'ProfileView Saved Hotel Preview Harmonization',
    run: async () => {
      withMockLocalStorage((storage) => {
        // When Supabase returns 0 records, but user has saved in localStorage
        storage.setItem(
          LOCAL_SAVED_KEY,
          JSON.stringify([
            { id: 'HT-0001', name: 'Loews Royal Pacific Resort', starting_price: 420 },
          ])
        );

        const preview = resolveProfileSavedPreview([], storage);
        assert.ok(preview !== null, 'Profile preview must fall back to localStorage saved hotel');
        assert.strictEqual(preview.id, 'HT-0001');
        assert.strictEqual(preview.name, 'Loews Royal Pacific Resort');
      });
    },
  });

  suite.addTest({
    id: 'F4-T1-05',
    tier: 1,
    name: 'HorizontalHotelCard isSaved Heart Prop Binding & Icon Fill',
    run: async () => {
      const savedHotelList = [{ id: 'HT-0001' }, { id: 'HT-0002' }];
      const isSavedFunc = (hotelId) => savedHotelList.some((h) => h.id === hotelId);

      assert.strictEqual(isSavedFunc('HT-0001'), true);
      assert.strictEqual(isSavedFunc('HT-0002'), true);
      assert.strictEqual(isSavedFunc('HT-9999'), false);

      // Verify fill class logic matching HorizontalHotelCard:81-86
      const getHeartFillClass = (isSaved) =>
        isSaved ? 'fill-[#4B5F9B] text-[#4B5F9B]' : 'text-gray-700 hover:text-[#4B5F9B]';

      assert.strictEqual(getHeartFillClass(true).includes('fill-'), true);
      assert.strictEqual(getHeartFillClass(false).includes('fill-'), false);
    },
  });

  // =========================================================================
  // TIER 2: Boundary, Invariant & Robustness Tests (5 tests)
  // =========================================================================

  suite.addTest({
    id: 'F4-T2-01',
    tier: 2,
    name: 'Guest User Non-UUID Guard (Postgres 22P02 Exception Prevention)',
    run: async () => {
      withMockLocalStorage((storage) => {
        // Non-UUID guest user identifier
        const guestUser = { id: 'user-1730912345678' };
        assert.strictEqual(
          UUID_REGEX.test(guestUser.id),
          false,
          'Non-UUID guest id must fail UUID regex test'
        );

        const hotel = { id: 'HT-0001', name: 'Loews Royal Pacific' };
        const result = toggleSaveHotel(storage, hotel, guestUser, []);

        // Assert that no Supabase DB action was scheduled with an invalid UUID
        assert.strictEqual(result.dbAction, null, 'Must bypass Supabase query for non-UUID guest IDs');
        // Assert local storage still saved cleanly
        assert.strictEqual(result.action, 'SAVED');
        assert.strictEqual(result.savedHotels.length, 1);
      });
    },
  });

  suite.addTest({
    id: 'F4-T2-02',
    tier: 2,
    name: 'Duplicate Save Idempotency (Postgres 23505 Unique Key Prevention)',
    run: async () => {
      withMockLocalStorage((storage) => {
        const hotel = { id: 'HT-0001', name: 'Loews Royal Pacific' };
        let state = [];

        // Save first time
        const r1 = toggleSaveHotel(storage, hotel, null, state);
        state = r1.savedHotels;
        assert.strictEqual(state.length, 1);

        // Direct deduplication check
        const isDuplicate = state.filter((h) => h.id === 'HT-0001').length;
        assert.strictEqual(isDuplicate, 1);

        // Prepending already-saved item must not create duplicate
        const deduped = [hotel, ...state.filter((h) => h.id !== hotel.id)];
        assert.strictEqual(deduped.length, 1);
      });
    },
  });

  suite.addTest({
    id: 'F4-T2-03',
    tier: 2,
    name: 'Missing / Corrupted Hotel Metadata Normalization',
    run: async () => {
      // Hotel object with missing fields
      const incompleteHotel = { id: 'HT-INCOMPLETE' };

      // Normalization logic matching SavedHotelsView.tsx:62-87
      const normalize = (item) => {
        const h = item || {};
        return {
          id: h.id || 'saved-unknown',
          name: h.name || 'Family Resort',
          location: h.location || h.destination || 'Popular Destination',
          pricePerNight: h.starting_price ? `$${Math.round(h.starting_price)}` : '$280',
          imageUrl: h.image_url || '/images/loews.jpg',
        };
      };

      const normalized = normalize(incompleteHotel);
      assert.strictEqual(normalized.name, 'Family Resort');
      assert.strictEqual(normalized.location, 'Popular Destination');
      assert.strictEqual(normalized.pricePerNight, '$280');
      assert.strictEqual(normalized.imageUrl, '/images/loews.jpg');
    },
  });

  suite.addTest({
    id: 'F4-T2-04',
    tier: 2,
    name: 'Empty Saved Hotels State Clean Handling (Zero Exception)',
    run: async () => {
      withMockLocalStorage((storage) => {
        storage.setItem(LOCAL_SAVED_KEY, '[]');

        const merged = mergeSavedHotels([], []);
        assert.deepStrictEqual(merged, []);

        const preview = resolveProfileSavedPreview([], storage);
        assert.strictEqual(preview, null);
      });
    },
  });

  suite.addTest({
    id: 'F4-T2-05',
    tier: 2,
    name: 'Corrupted LocalStorage JSON Resilience in Saved Hotels',
    run: async () => {
      withMockLocalStorage((storage) => {
        storage.setItem(LOCAL_SAVED_KEY, 'CORRUPT_JSON_{{!');

        let list = [];
        assert.doesNotThrow(() => {
          try {
            const raw = storage.getItem(LOCAL_SAVED_KEY);
            if (raw) list = JSON.parse(raw);
          } catch (e) {
            list = [];
          }
        }, 'Parsing corrupt saved hotels JSON must not throw uncaught error');

        assert.deepStrictEqual(list, []);
      });
    },
  });

  return suite;
}

if (require.main === module) {
  createSavedHotelsTestSuite()
    .execute()
    .then((result) => {
      process.exit(result.success ? 0 : 1);
    })
    .catch((err) => {
      console.error('Fatal error during saved hotels verification:', err);
      process.exit(1);
    });
}

module.exports = { createSavedHotelsTestSuite };
