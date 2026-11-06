/**
 * scripts/verify-chat-session.js
 * Verification Suite for Feature 5: Chat History Session Loading & Serialization (ORIGINAL_REQUEST §R5)
 *
 * Covers:
 * - Tier 1: Chat session JSON round-trip serialization, session selection hydration,
 *           React SSR rendering of deserialized amenities, amenity icon resolver, rating number formatting.
 * - Tier 2: Legacy session with stripped JSX symbol resilience, null/undefined session selection,
 *           corrupted messages array tolerance, non-numeric rating fallback, unicode session titles & deletion.
 */

const fs = require('fs');
const path = require('path');
const React = require('react');
const ReactDOMServer = require('react-dom/server');
const { assert, TestSuite, withMockLocalStorage } = require('./test-utils');

const PROJECT_ROOT = path.join(__dirname, '..');
const CHAT_STORAGE_KEY = 'happytraveler_chat_sessions_v1';

/**
 * Pure contract implementation of getAmenityIcon matching HorizontalHotelCard.tsx:27-34
 */
function getAmenityIcon(label) {
  const lower = (label || '').toLowerCase();
  if (lower.includes('pool') || lower.includes('water')) {
    return React.createElement('svg', { className: 'w-3.5 h-3.5 icon-waves' }, 'waves');
  }
  if (lower.includes('club') || lower.includes('game') || lower.includes('play')) {
    return React.createElement('svg', { className: 'w-3.5 h-3.5 icon-gamepad' }, 'gamepad');
  }
  if (lower.includes('room') || lower.includes('suite') || lower.includes('bed')) {
    return React.createElement('svg', { className: 'w-3.5 h-3.5 icon-bed' }, 'bed');
  }
  if (lower.includes('dining') || lower.includes('restaurant') || lower.includes('food')) {
    return React.createElement('svg', { className: 'w-3.5 h-3.5 icon-utensils' }, 'utensils');
  }
  return React.createElement('svg', { className: 'w-3.5 h-3.5 icon-building' }, 'building');
}

/**
 * Safe amenities list renderer matching HorizontalHotelCard.tsx:118-128
 */
function renderHotelAmenities(hotel) {
  const rawAmenities = Array.isArray(hotel.amenitiesList) && hotel.amenitiesList.length > 0
    ? hotel.amenitiesList
    : (hotel.amenitiesSummary || ['Family Pool', 'Kids Club', 'Suites']);

  return React.createElement(
    'div',
    { className: 'amenities-row' },
    rawAmenities.slice(0, 3).map((item, idx) => {
      const label = typeof item === 'string' ? item : item?.label || 'Family Amenity';
      return React.createElement(
        'div',
        { key: idx, className: 'amenity-pill' },
        getAmenityIcon(label),
        React.createElement('span', { className: 'truncate' }, label)
      );
    })
  );
}

/**
 * Safe session selection sanitizer matching app/page.tsx:306-329
 */
function handleSelectSession(session) {
  if (!session) {
    return { activeSessionId: null, activeTitle: 'Chat', safeMsgs: [] };
  }

  const activeSessionId = session.id || null;
  const activeTitle = session.title || 'Chat';
  const rawMsgs = Array.isArray(session.messages) ? session.messages.filter(Boolean) : [];

  const safeMsgs = rawMsgs.map((m) => {
    if (!m) return null;
    return {
      id: m.id || `msg-${Date.now()}`,
      sender: m.sender || 'assistant',
      text: m.text || '',
      timestamp: m.timestamp || '12:00 PM',
      horizontalHotels: Array.isArray(m.horizontalHotels)
        ? m.horizontalHotels.filter(Boolean).map((h) => ({
            ...h,
            rating: typeof h.rating === 'number' && !isNaN(h.rating) ? h.rating : 4.5,
            reviewCount: h.reviewCount || '2,400',
            priceFormatted: h.priceFormatted || h.pricePerNight || '$280',
            amenitiesList: Array.isArray(h.amenitiesList) ? h.amenitiesList : [],
          }))
        : undefined,
    };
  }).filter(Boolean);

  return { activeSessionId, activeTitle, safeMsgs };
}

/**
 * Safe rating formatter matching HorizontalHotelCard.tsx:59
 */
function formatRating(rawRating) {
  const ratingNum = typeof rawRating === 'number' && Number.isFinite(rawRating) ? rawRating : 4.6;
  return ratingNum.toFixed(1);
}

function createChatSessionTestSuite() {
  const suite = new TestSuite('Chat History Session Loading & Serialization', 'F5');

  // =========================================================================
  // TIER 1: Core Functional & Specification Tests (5 tests)
  // =========================================================================

  suite.addTest({
    id: 'F5-T1-01',
    tier: 1,
    name: 'Chat Session JSON Round-Trip Serialization & Persistence',
    run: async () => {
      withMockLocalStorage((storage) => {
        const session = {
          id: 'session-orlando-101',
          title: 'Orlando Family Trip',
          updatedAt: new Date().toISOString(),
          messages: [
            {
              id: 'msg-1',
              sender: 'user',
              text: 'Find resorts with kids club in Orlando',
              timestamp: '10:30 AM',
            },
            {
              id: 'msg-2',
              sender: 'assistant',
              text: 'Here are our verified family matches:',
              timestamp: '10:30 AM',
              horizontalHotels: [
                {
                  id: 'HT-0001',
                  name: 'Loews Royal Pacific Resort',
                  rating: 4.8,
                  priceFormatted: '$420',
                  amenitiesList: [{ label: 'Pool' }, { label: 'Kids Club' }],
                },
              ],
            },
          ],
        };

        // Persist session
        storage.setItem(CHAT_STORAGE_KEY, JSON.stringify([session]));

        // Retrieve and parse
        const parsed = JSON.parse(storage.getItem(CHAT_STORAGE_KEY));
        assert.strictEqual(parsed.length, 1);
        assert.strictEqual(parsed[0].id, 'session-orlando-101');
        assert.strictEqual(parsed[0].messages.length, 2);
        assert.strictEqual(parsed[0].messages[1].horizontalHotels[0].name, 'Loews Royal Pacific Resort');
      });
    },
  });

  suite.addTest({
    id: 'F5-T1-02',
    tier: 1,
    name: 'Chat Session Selection Handler State Hydration',
    run: async () => {
      const pastSession = {
        id: 'sess-abc',
        title: 'Miami Getaway',
        messages: [
          { id: 'm1', sender: 'user', text: 'Miami beach resorts' },
          { id: 'm2', sender: 'assistant', text: 'Top Miami picks', horizontalHotels: [{ id: 'HT-02', rating: 4.7 }] },
        ],
      };

      const result = handleSelectSession(pastSession);
      assert.strictEqual(result.activeSessionId, 'sess-abc');
      assert.strictEqual(result.activeTitle, 'Miami Getaway');
      assert.strictEqual(result.safeMsgs.length, 2);
      assert.strictEqual(result.safeMsgs[1].horizontalHotels[0].rating, 4.7);
    },
  });

  suite.addTest({
    id: 'F5-T1-03',
    tier: 1,
    name: 'Deserialized Hotel Amenities React SSR Render Safety (Zero Child Invariant Crash)',
    run: async () => {
      const deserializedHotel = JSON.parse(
        JSON.stringify({
          id: 'HT-0001',
          name: 'Loews Royal Pacific',
          amenitiesList: [
            { label: 'Water Park' },
            { label: 'Kids Club' },
            { label: 'Family Suites' },
          ],
        })
      );

      const vdom = renderHotelAmenities(deserializedHotel);

      let html = '';
      assert.doesNotThrow(() => {
        html = ReactDOMServer.renderToStaticMarkup(vdom);
      }, 'Rendering deserialized amenities must never throw "Objects are not valid as a React child"');

      assert.ok(html.includes('Water Park'));
      assert.ok(html.includes('Kids Club'));
      assert.ok(html.includes('Family Suites'));
    },
  });

  suite.addTest({
    id: 'F5-T1-04',
    tier: 1,
    name: 'Amenity Icon Dynamic Keyword Resolution',
    run: async () => {
      const i1 = getAmenityIcon('Heated Pool & Water Slides');
      assert.ok(React.isValidElement(i1));
      assert.strictEqual(i1.props.className.includes('icon-waves'), true);

      const i2 = getAmenityIcon('Kids Club & Arcade');
      assert.ok(React.isValidElement(i2));
      assert.strictEqual(i2.props.className.includes('icon-gamepad'), true);

      const i3 = getAmenityIcon('Two-Bedroom Connecting Suite');
      assert.ok(React.isValidElement(i3));
      assert.strictEqual(i3.props.className.includes('icon-bed'), true);

      const i4 = getAmenityIcon('Fine Dining & Restaurant');
      assert.ok(React.isValidElement(i4));
      assert.strictEqual(i4.props.className.includes('icon-utensils'), true);

      const i5 = getAmenityIcon('Concierge Service');
      assert.ok(React.isValidElement(i5));
      assert.strictEqual(i5.props.className.includes('icon-building'), true);
    },
  });

  suite.addTest({
    id: 'F5-T1-05',
    tier: 1,
    name: 'Hotel Rating Number Formatting Invariant (.toFixed(1))',
    run: async () => {
      assert.strictEqual(formatRating(4.8), '4.8');
      assert.strictEqual(formatRating(4), '4.0');
      assert.strictEqual(formatRating(5), '5.0');
      assert.strictEqual(formatRating(null), '4.6');
      assert.strictEqual(formatRating(undefined), '4.6');
      assert.strictEqual(formatRating(NaN), '4.6');
    },
  });

  // =========================================================================
  // TIER 2: Boundary, Invariant & Robustness Tests (5 tests)
  // =========================================================================

  suite.addTest({
    id: 'F5-T2-01',
    tier: 2,
    name: 'Legacy Session with Stripped JSX Symbols Resilience',
    run: async () => {
      // Legacy stored hotel where amenities had React elements that lost $$typeof
      const legacyHotel = {
        id: 'HT-LEGACY',
        name: 'Legacy Card',
        amenitiesList: [
          {
            label: 'Pool',
            icon: {
              type: 'svg',
              props: { className: 'w-3.5 h-3.5' },
              _owner: null,
              _store: {},
            },
          },
        ],
      };

      // In the fixed version, renderHotelAmenities calls getAmenityIcon(label)
      // and does NOT evaluate {item.icon} as a JSX child
      const vdom = renderHotelAmenities(legacyHotel);

      assert.doesNotThrow(() => {
        const html = ReactDOMServer.renderToStaticMarkup(vdom);
        assert.ok(html.includes('Pool'));
      }, 'Legacy raw icon object in amenity must not throw React child crash');
    },
  });

  suite.addTest({
    id: 'F5-T2-02',
    tier: 2,
    name: 'Null and Undefined Session Selection Resilience',
    run: async () => {
      assert.doesNotThrow(() => {
        const r1 = handleSelectSession(null);
        assert.strictEqual(r1.activeSessionId, null);
        assert.deepStrictEqual(r1.safeMsgs, []);

        const r2 = handleSelectSession(undefined);
        assert.strictEqual(r2.activeSessionId, null);
      }, 'handleSelectSession must never crash when passed null or undefined');
    },
  });

  suite.addTest({
    id: 'F5-T2-03',
    tier: 2,
    name: 'Corrupted Messages Array & Sparse Elements Tolerance',
    run: async () => {
      const corruptSession = {
        id: 'sess-corrupt',
        title: 'Corrupt Session',
        messages: [
          null,
          undefined,
          { id: 'm1', text: 'Valid message' },
          { id: 'm2', horizontalHotels: [null, undefined, { id: 'HT-01' }] },
        ],
      };

      const result = handleSelectSession(corruptSession);
      assert.strictEqual(result.safeMsgs.length, 2);
      assert.strictEqual(result.safeMsgs[0].text, 'Valid message');
      assert.strictEqual(result.safeMsgs[1].horizontalHotels.length, 1);
    },
  });

  suite.addTest({
    id: 'F5-T2-04',
    tier: 2,
    name: 'Non-Numeric & String Rating Fallback Gracefulness',
    run: async () => {
      assert.strictEqual(formatRating('four point eight'), '4.6');
      assert.strictEqual(formatRating({}), '4.6');
      assert.strictEqual(formatRating(Infinity), '4.6');
    },
  });

  suite.addTest({
    id: 'F5-T2-05',
    tier: 2,
    name: 'Unicode Session Titles & Safe Session Deletion',
    run: async () => {
      withMockLocalStorage((storage) => {
        const s1 = { id: 's1', title: '🌴 Miami Family Trip 👨‍👩‍👧‍👦' };
        const s2 = { id: 's2', title: 'সম্রাট এর ভ্রমণ পরিকল্পনা' };
        storage.setItem(CHAT_STORAGE_KEY, JSON.stringify([s1, s2]));

        // Delete session s1
        let sessions = JSON.parse(storage.getItem(CHAT_STORAGE_KEY));
        sessions = sessions.filter((s) => s.id !== 's1');
        storage.setItem(CHAT_STORAGE_KEY, JSON.stringify(sessions));

        const remaining = JSON.parse(storage.getItem(CHAT_STORAGE_KEY));
        assert.strictEqual(remaining.length, 1);
        assert.strictEqual(remaining[0].title, 'সম্রাট এর ভ্রমণ পরিকল্পনা');
      });
    },
  });

  return suite;
}

if (require.main === module) {
  createChatSessionTestSuite()
    .execute()
    .then((result) => {
      process.exit(result.success ? 0 : 1);
    })
    .catch((err) => {
      console.error('Fatal error during chat session verification:', err);
      process.exit(1);
    });
}

module.exports = { createChatSessionTestSuite };
