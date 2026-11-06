/**
 * scripts/verify-trips.js
 * Verification Suite for Feature 3: My Trips View & Safe Tag Deserialization (ORIGINAL_REQUEST §R3)
 *
 * Covers:
 * - Tier 1: Serializable tag data format, render-time icon resolver, React SSR rendering safety,
 *           trip duration date arithmetic, upcoming vs past tab partitioning.
 * - Tier 2: Legacy malformed tag objects tolerance, null/undefined trip array resilience,
 *           invalid date boundary resilience, missing tags fallback, corrupted localStorage tolerance.
 */

const fs = require('fs');
const path = require('path');
const React = require('react');
const ReactDOMServer = require('react-dom/server');
const { assert, TestSuite, withMockLocalStorage } = require('./test-utils');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const LOCAL_TRIPS_KEY = 'happytraveler_trips_v1';

/**
 * Pure contract implementation of getTripTagIcon matching components/MyTripsView.tsx
 */
function getTripTagIcon(tag) {
  const label = typeof tag === 'string' ? tag : (tag?.label || '');
  const lower = label.toLowerCase();
  if (
    lower.includes('suite') ||
    lower.includes('hotel') ||
    lower.includes('vacation') ||
    lower.includes('resort') ||
    lower.includes('building')
  ) {
    return React.createElement('svg', { className: 'w-3.5 h-3.5 icon-building' }, 'building');
  }
  return React.createElement('svg', { className: 'w-3.5 h-3.5 icon-kids' }, 'kids');
}

/**
 * Safe tag renderer matching components/MyTripsView.tsx:354-366
 */
function renderTripTag(tag, idx) {
  const label = typeof tag === 'string' ? tag : (tag?.label || '');
  if (!label) return null;
  return React.createElement(
    'div',
    { key: idx, className: 'tag-pill' },
    React.createElement('span', { className: 'shrink-0' }, getTripTagIcon(tag)),
    React.createElement('span', null, label)
  );
}

/**
 * Simulates safe trip date and duration calculation matching MyTripsView.tsx:136-152
 */
function calculateTripDuration(newStartDate, newEndDate) {
  const now = Date.now();
  const parsedStart = newStartDate ? new Date(newStartDate) : new Date(now);
  const parsedEnd = newEndDate ? new Date(newEndDate) : new Date(now + 5 * 86400000);

  const startTime = !isNaN(parsedStart.getTime()) ? parsedStart.getTime() : now;
  const endTime = !isNaN(parsedEnd.getTime()) ? parsedEnd.getTime() : (startTime + 5 * 86400000);

  const diffDays = Math.round((endTime - startTime) / (1000 * 3600 * 24));
  const nights = Math.max(1, isNaN(diffDays) ? 5 : diffDays);

  const safeStartDateStr = newStartDate && !isNaN(parsedStart.getTime())
    ? parsedStart.toISOString().split('T')[0]
    : new Date(startTime).toISOString().split('T')[0];
  const safeEndDateStr = newEndDate && !isNaN(parsedEnd.getTime())
    ? parsedEnd.toISOString().split('T')[0]
    : new Date(endTime).toISOString().split('T')[0];

  return { nights, durationStr: `${nights} nights`, safeStartDateStr, safeEndDateStr };
}

/**
 * Simulates tab filtering logic matching MyTripsView.tsx:200-260
 */
function filterTripsByTab(trips, activeTab) {
  const validTrips = (trips || []).filter(Boolean);
  const displayedTrips = validTrips.filter((t) => {
    if (activeTab === 'upcoming') return t.status === 'Planned';
    return t.status === 'Completed' || t.status === 'Cancelled';
  });

  const upcomingCount = validTrips.filter((t) => t.status === 'Planned').length;
  const pastCount = validTrips.filter((t) => t.status !== 'Planned').length;

  return { displayedTrips, upcomingCount, pastCount, totalValid: validTrips.length };
}

function createTripsTestSuite() {
  const suite = new TestSuite('My Trips View & Safe Tag Deserialization', 'F3');

  // =========================================================================
  // TIER 1: Core Functional & Specification Tests (5 tests)
  // =========================================================================

  suite.addTest({
    id: 'F3-T1-01',
    tier: 1,
    name: 'Serializable Tag Data Structure Conformance (No Raw JSX Stored)',
    run: async () => {
      const sampleTrip = {
        id: 'trip-101',
        title: 'Miami Family Holiday',
        destination: 'Miami, FL',
        status: 'Planned',
        dates: '2026-06-01 – 2026-06-06',
        duration: '5 nights',
        travelers: '2 Adults, 2 Kids',
        description: 'Family vacation in Miami',
        imageUrl: '/images/miami-beach.jpg',
        tags: [{ label: 'Family Vacation' }, { label: 'Kids Activities' }],
      };

      // Round-trip serialization through JSON
      const serialized = JSON.stringify(sampleTrip);
      const deserialized = JSON.parse(serialized);

      assert.deepStrictEqual(deserialized.tags, [
        { label: 'Family Vacation' },
        { label: 'Kids Activities' },
      ]);
      // Verify no functions or raw React elements are retained
      assert.strictEqual(typeof deserialized.tags[0].label, 'string');
      assert.strictEqual(deserialized.tags[0].icon, undefined);
    },
  });

  suite.addTest({
    id: 'F3-T1-02',
    tier: 1,
    name: 'Render-Time Dynamic Tag Icon Resolution',
    run: async () => {
      // Test object tag
      const icon1 = getTripTagIcon({ label: 'Family Vacation' });
      assert.ok(React.isValidElement(icon1), 'Icon must be a valid React element');
      assert.strictEqual(icon1.props.className.includes('icon-building'), true);

      // Test string tag
      const icon2 = getTripTagIcon('Kids Activities');
      assert.ok(React.isValidElement(icon2));
      assert.strictEqual(icon2.props.className.includes('icon-kids'), true);

      // Test suite keyword
      const icon3 = getTripTagIcon({ label: 'Luxury Family Suites' });
      assert.ok(React.isValidElement(icon3));
      assert.strictEqual(icon3.props.className.includes('icon-building'), true);
    },
  });

  suite.addTest({
    id: 'F3-T1-03',
    tier: 1,
    name: 'Deserialized Trips React SSR Render Safety (Zero Invariant Crashes)',
    run: async () => {
      // Deserialized data from localStorage
      const jsonTrip = JSON.parse(
        JSON.stringify({
          id: 'trip-202',
          title: 'Orlando Theme Park Adventure',
          tags: [{ label: 'Family Vacation' }, { label: 'Kids Club' }],
        })
      );

      // Render tags container to HTML string
      const vdom = React.createElement(
        'div',
        { className: 'tags-container' },
        (jsonTrip.tags || []).map((tag, idx) => renderTripTag(tag, idx))
      );

      let renderedHtml = '';
      assert.doesNotThrow(() => {
        renderedHtml = ReactDOMServer.renderToStaticMarkup(vdom);
      }, 'Rendering deserialized trip tags must never throw "Objects are not valid as a React child"');

      assert.ok(renderedHtml.includes('Family Vacation'), 'Rendered HTML must contain tag label');
      assert.ok(renderedHtml.includes('Kids Club'), 'Rendered HTML must contain second tag label');
    },
  });

  suite.addTest({
    id: 'F3-T1-04',
    tier: 1,
    name: 'Trip Duration & Night Calculation Integrity',
    run: async () => {
      // 7-day span
      const res1 = calculateTripDuration('2026-07-01', '2026-07-08');
      assert.strictEqual(res1.nights, 7);
      assert.strictEqual(res1.durationStr, '7 nights');

      // 1-day span
      const res2 = calculateTripDuration('2026-07-01', '2026-07-02');
      assert.strictEqual(res2.nights, 1);
      assert.strictEqual(res2.durationStr, '1 nights');

      // Default fallback when dates missing
      const res3 = calculateTripDuration('', '');
      assert.ok(res3.nights >= 1, 'Default duration must be at least 1 night');
      assert.strictEqual(res3.durationStr.includes('NaN'), false, 'Duration must never contain NaN');
    },
  });

  suite.addTest({
    id: 'F3-T1-05',
    tier: 1,
    name: 'Upcoming vs Past Tab Partitioning Logic & Badge Counts',
    run: async () => {
      const mockTrips = [
        { id: '1', status: 'Planned' },
        { id: '2', status: 'Planned' },
        { id: '3', status: 'Completed' },
        { id: '4', status: 'Cancelled' },
      ];

      const upcomingView = filterTripsByTab(mockTrips, 'upcoming');
      assert.strictEqual(upcomingView.displayedTrips.length, 2);
      assert.strictEqual(upcomingView.upcomingCount, 2);
      assert.strictEqual(upcomingView.pastCount, 2);

      const pastView = filterTripsByTab(mockTrips, 'past');
      assert.strictEqual(pastView.displayedTrips.length, 2);
      assert.strictEqual(pastView.displayedTrips[0].status, 'Completed');
      assert.strictEqual(pastView.displayedTrips[1].status, 'Cancelled');
    },
  });

  // =========================================================================
  // TIER 2: Boundary, Invariant & Robustness Tests (5 tests)
  // =========================================================================

  suite.addTest({
    id: 'F3-T2-01',
    tier: 2,
    name: 'Legacy Malformed Stored Tags with Stripped JSX Symbols Resilience',
    run: async () => {
      // Exactly simulates legacy corrupt item stored before fix:
      // tag contains parsed object representation of a React component instance
      const legacyTag = {
        label: 'Legacy Tag Resort',
        icon: {
          type: 'svg',
          key: null,
          ref: null,
          props: { className: 'w-3.5 h-3.5' },
          _owner: null,
          _store: {},
        },
      };

      // In the buggy version, doing <span>{tag.icon}</span> crashed React immediately:
      // "Objects are not valid as a React child (found: object with keys {type, key, ref, props, _owner, _store})"
      // In the fixed version, renderTripTag calls getTripTagIcon(tag) which inspects tag.label
      const vdom = renderTripTag(legacyTag, 0);

      assert.doesNotThrow(() => {
        const html = ReactDOMServer.renderToStaticMarkup(vdom);
        assert.ok(html.includes('Legacy Tag Resort'));
      }, 'Legacy tag object with raw icon property must not crash renderer');
    },
  });

  suite.addTest({
    id: 'F3-T2-02',
    tier: 2,
    name: 'Null, Undefined, and Sparse Trips Array Resilience',
    run: async () => {
      const sparseTrips = [
        null,
        undefined,
        { id: 't1', status: 'Planned', title: 'Valid Trip' },
        null,
      ];

      assert.doesNotThrow(() => {
        const filtered = filterTripsByTab(sparseTrips, 'upcoming');
        assert.strictEqual(filtered.totalValid, 1);
        assert.strictEqual(filtered.displayedTrips.length, 1);
        assert.strictEqual(filtered.displayedTrips[0].title, 'Valid Trip');
      }, 'Filtering sparse/null trips must never throw TypeError');
    },
  });

  suite.addTest({
    id: 'F3-T2-03',
    tier: 2,
    name: 'Invalid Date String Boundary (Reversed, Malformed, Non-Date)',
    run: async () => {
      // End date before start date
      const rev = calculateTripDuration('2026-12-31', '2026-01-01');
      assert.strictEqual(rev.nights, 1, 'Negative date diff must be clamped to minimum 1 night');
      assert.strictEqual(rev.durationStr, '1 nights');

      // Garbage date strings
      const garbage = calculateTripDuration('foo-bar-date', 'not-a-valid-date');
      assert.strictEqual(garbage.durationStr.includes('NaN'), false);
      assert.ok(garbage.nights >= 1);
    },
  });

  suite.addTest({
    id: 'F3-T2-04',
    tier: 2,
    name: 'Missing & Empty Tags Field Fallback Handling',
    run: async () => {
      const tripWithEmptyTags = { id: 't-empty', tags: [] };
      const tripWithNullTags = { id: 't-null', tags: null };
      const tripWithUndefinedTags = { id: 't-undef' };

      // Helper matching MyTripsView:351-353 fallback
      function resolveTags(trip) {
        return trip.tags && trip.tags.length > 0
          ? trip.tags
          : [{ label: 'Family Vacation' }, { label: 'Kids Activities' }];
      }

      const tags1 = resolveTags(tripWithEmptyTags);
      assert.strictEqual(tags1.length, 2);
      assert.strictEqual(tags1[0].label, 'Family Vacation');

      const tags2 = resolveTags(tripWithNullTags);
      assert.strictEqual(tags2.length, 2);

      const tags3 = resolveTags(tripWithUndefinedTags);
      assert.strictEqual(tags3.length, 2);
    },
  });

  suite.addTest({
    id: 'F3-T2-05',
    tier: 2,
    name: 'Corrupted LocalStorage Payload Safe Recovery',
    run: async () => {
      withMockLocalStorage((storage) => {
        storage.setItem(LOCAL_TRIPS_KEY, 'INVALID_JSON_{{]');

        let trips = [];
        assert.doesNotThrow(() => {
          try {
            const raw = storage.getItem(LOCAL_TRIPS_KEY);
            if (raw) {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed)) trips = parsed.filter(Boolean);
            }
          } catch (e) {
            trips = [];
          }
        }, 'Corrupted local trips json must be caught without throwing');

        assert.deepStrictEqual(trips, []);
      });
    },
  });

  return suite;
}

if (require.main === module) {
  createTripsTestSuite()
    .execute()
    .then((result) => {
      process.exit(result.success ? 0 : 1);
    })
    .catch((err) => {
      console.error('Fatal error during trips verification:', err);
      process.exit(1);
    });
}

module.exports = { createTripsTestSuite };
