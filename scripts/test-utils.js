/**
 * Test Utilities and Assertion Helpers for Happy Traveler E2E Test Suite
 * Provides isolated mock environments, assertion helpers, and structured test runners.
 */

const assert = require('assert');

class MockLocalStorage {
  constructor() {
    this.store = new Map();
  }

  getItem(key) {
    return this.store.has(String(key)) ? this.store.get(String(key)) : null;
  }

  setItem(key, value) {
    this.store.set(String(key), String(value));
  }

  removeItem(key) {
    this.store.delete(String(key));
  }

  clear() {
    this.store.clear();
  }

  get length() {
    return this.store.size;
  }

  key(index) {
    const keys = Array.from(this.store.keys());
    return keys[index] || null;
  }
}

function withMockLocalStorage(fn) {
  const mockStorage = new MockLocalStorage();
  const originalLocalStorage = global.localStorage;
  const originalWindow = global.window;

  try {
    global.localStorage = mockStorage;
    if (!global.window) {
      global.window = { localStorage: mockStorage };
    } else {
      global.window.localStorage = mockStorage;
    }
    return fn(mockStorage);
  } finally {
    global.localStorage = originalLocalStorage;
    if (originalWindow) {
      global.window = originalWindow;
    } else {
      delete global.window;
    }
  }
}

async function withMockLocalStorageAsync(fn) {
  const mockStorage = new MockLocalStorage();
  const originalLocalStorage = global.localStorage;
  const originalWindow = global.window;

  try {
    global.localStorage = mockStorage;
    if (!global.window) {
      global.window = { localStorage: mockStorage };
    } else {
      global.window.localStorage = mockStorage;
    }
    return await fn(mockStorage);
  } finally {
    global.localStorage = originalLocalStorage;
    if (originalWindow) {
      global.window = originalWindow;
    } else {
      delete global.window;
    }
  }
}

class TestSuite {
  constructor(name, featureId) {
    this.name = name;
    this.featureId = featureId;
    this.tests = [];
  }

  addTest({ id, name, tier, feature, run }) {
    this.tests.push({
      id: id || `${this.featureId || 'T'}-${this.tests.length + 1}`,
      name,
      tier: tier || 1,
      feature: feature || this.name,
      run,
    });
  }

  async execute() {
    console.log(`\n======================================================`);
    console.log(`Running Suite: ${this.name} (${this.tests.length} tests)`);
    console.log(`======================================================`);

    const results = [];
    let passedCount = 0;
    let failedCount = 0;

    for (const test of this.tests) {
      const startTime = Date.now();
      try {
        await test.run();
        const duration = Date.now() - startTime;
        passedCount++;
        results.push({
          id: test.id,
          name: test.name,
          tier: test.tier,
          feature: test.feature,
          status: 'PASSED',
          duration,
        });
        console.log(`  ✓ [Tier ${test.tier}] ${test.id}: ${test.name} (${duration}ms)`);
      } catch (err) {
        const duration = Date.now() - startTime;
        failedCount++;
        results.push({
          id: test.id,
          name: test.name,
          tier: test.tier,
          feature: test.feature,
          status: 'FAILED',
          duration,
          error: err.message,
          stack: err.stack,
        });
        console.error(`  ✗ [Tier ${test.tier}] ${test.id}: ${test.name} (${duration}ms)`);
        console.error(`    Error: ${err.message}`);
      }
    }

    console.log(`\nSuite Summary: ${passedCount}/${this.tests.length} passed (${failedCount} failed)`);
    return {
      name: this.name,
      featureId: this.featureId,
      total: this.tests.length,
      passed: passedCount,
      failed: failedCount,
      success: failedCount === 0,
      results,
    };
  }
}

module.exports = {
  assert,
  MockLocalStorage,
  withMockLocalStorage,
  withMockLocalStorageAsync,
  TestSuite,
};
