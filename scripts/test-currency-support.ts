import assert from 'node:assert/strict';
import { parseMoneyAmount, resolveCurrencyCode, formatMoney } from '../lib/utils/currency';
import { extractTripEntities } from '../lib/conversation-intelligence/extraction/entity-extractor';
import { fallbackRuleBasedParser } from '../lib/engine/openai';

const cases: Array<[string, number, string]> = [
  ['₹30,000 INR', 30000, 'INR'],
  ['INR 30,000', 30000, 'INR'],
  ['30,000 INR', 30000, 'INR'],
  ['30,000 rupees', 30000, 'INR'],
  ['$1,250 USD', 1250, 'USD'],
  ['USD 1,250', 1250, 'USD'],
  ['A$1,250 AUD', 1250, 'AUD'],
  ['C$1,250 CAD', 1250, 'CAD'],
  ['€1,250 EUR', 1250, 'EUR'],
  ['£1,250 GBP', 1250, 'GBP'],
  ['AED 2,500', 2500, 'AED'],
  ['¥12,000 JPY', 12000, 'JPY'],
  ['CNY 12,000', 12000, 'CNY'],
  ['CHF 950', 950, 'CHF'],
  ['SGD 800', 800, 'SGD'],
];

for (const [input, expectedAmount, expectedCurrency] of cases) {
  const parsed = parseMoneyAmount(input);
  assert.ok(parsed, `Expected to parse ${input}`);
  assert.equal(parsed.amount, expectedAmount, `Amount mismatch for ${input}`);
  assert.equal(resolveCurrencyCode(input), expectedCurrency, `Currency mismatch for ${input}`);
}

assert.equal(resolveCurrencyCode('Budget is 30000 for the entire stay'), null,
  'Unspecified currency must not silently become USD');
assert.equal(parseMoneyAmount('Budget is 30000 for the entire stay'), null,
  'An amount without currency marker should not be treated as currency-aware money');
const fullTripText = parseMoneyAmount('I am planning a 5-night trip. Total accommodation budget: ₹30,000 INR.');
assert.deepEqual(fullTripText, { amount: 30000, currency: 'INR' },
  'A trip duration must not be mistaken for a budget amount');

const goaPrompt = `I am planning a 5-night trip to Goa, India.
Total accommodation budget: ₹30,000 INR for the entire 5-night stay.
Average nightly budget: ₹6,000 INR.`;
const extracted = extractTripEntities(goaPrompt);
assert.equal(extracted.budget?.value.amount, 30000);
assert.equal(extracted.budget?.value.currency, 'INR');
assert.equal(extracted.budget?.value.scope, 'total_stay');

const fallbackGoa = fallbackRuleBasedParser(
  'Goa trip for 5 nights. Total accommodation budget ₹30,000 INR for the entire stay.',
  []
);
assert.equal(fallbackGoa.budgetAmount, 30000);
assert.equal(fallbackGoa.budgetCurrency, 'INR');
assert.equal(fallbackGoa.budgetScope, 'TOTAL_STAY');

assert.match(formatMoney(30000, 'INR', 'en-IN'), /₹/);
assert.match(formatMoney(1250, 'EUR', 'en-IE'), /€/);

console.log(`Currency regression checks passed: ${cases.length} formats + Goa extraction + unknown-currency safety.`);
