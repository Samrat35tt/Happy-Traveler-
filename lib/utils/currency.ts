/**
 * Shared ISO-4217 currency recognition and formatting.
 * Currency is never inferred from destination or server locale.
 */

const SYMBOL_CODES: Array<[RegExp, string]> = [
  [/\b(?:US\s*dollars?|USD)\b|US\$/i, 'USD'],
  [/\b(?:Australian\s*dollars?|AUD)\b|A\$/i, 'AUD'],
  [/\b(?:Canadian\s*dollars?|CAD)\b|C\$/i, 'CAD'],
  [/\b(?:New\s*Zealand\s*dollars?|NZD)\b|NZ\$/i, 'NZD'],
  [/\b(?:Singapore\s*dollars?|SGD)\b|S\$/i, 'SGD'],
  [/\b(?:Hong\s*Kong\s*dollars?|HKD)\b|HK\$/i, 'HKD'],
  [/₹|\bINR\b|\b(?:Indian\s*)?rupees?\b|\bRs\.?\b|রুপি|টাকা/i, 'INR'],
  [/€|\bEUR\b|\beuros?\b/i, 'EUR'],
  [/£|\bGBP\b|\bpounds?\b|\bsterling\b/i, 'GBP'],
  [/د\.إ|\bAED\b|\bdirhams?\b/i, 'AED'],
  [/¥|\bJPY\b|\byen\b/i, 'JPY'],
  [/\bCNY\b|\bRMB\b|\byuan\b|\brenminbi\b/i, 'CNY'],
  [/\bCHF\b|\bswiss\s*francs?\b/i, 'CHF'],
  [/\b(?:Mexican\s*)?pesos?\b|\bMXN\b/i, 'MXN'],
  [/\bBRL\b|\breais\b/i, 'BRL'],
  [/\bZAR\b|\brand\b/i, 'ZAR'],
  [/\bTHB\b|฿|\bbaht\b/i, 'THB'],
  [/\bKRW\b|₩|\bwon\b/i, 'KRW'],
  [/\bTRY\b|₺|\bTurkish\s*lira\b/i, 'TRY'],
  [/\bIDR\b|\brupiah\b/i, 'IDR'],
  [/\bMYR\b|\bringgit\b/i, 'MYR'],
  [/\bPHP\b|₱|\bPhilippine\s*pesos?\b/i, 'PHP'],
  [/\bVND\b|₫|\bdong\b/i, 'VND'],
  [/\bSAR\b|\briyal\b|\briyal\b/i, 'SAR'],
  [/\bQAR\b/i, 'QAR'],
  [/\bKWD\b/i, 'KWD'],
  [/\bBHD\b/i, 'BHD'],
  [/\bOMR\b/i, 'OMR'],
];

function isValidCurrencyCode(code: string): boolean {
  if (!/^[A-Z]{3}$/.test(code)) return false;
  try {
    new Intl.NumberFormat('en', { style: 'currency', currency: code });
    return true;
  } catch {
    return false;
  }
}

/** Returns null when the traveler did not specify a recognizable currency. */
export function resolveCurrencyCode(input: string): string | null {
  const text = String(input || '');
  // Explicit ISO codes are the least ambiguous form and cover all ISO-4217 currencies.
  const codeWithAmount = text.match(/\b([A-Z]{3})\s*(?=[0-9])|([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*([A-Z]{3})\b/);
  const explicitCode = codeWithAmount?.[1] || codeWithAmount?.[3];
  if (explicitCode) {
    const code = explicitCode.toUpperCase();
    if (isValidCurrencyCode(code)) return code;
  }

  for (const [pattern, code] of SYMBOL_CODES) {
    if (pattern.test(text)) return code;
  }

  // Bare dollar and yen symbols are ambiguous; only use conservative defaults.
  if (/US\$|\$\s*[0-9]/i.test(text)) return 'USD';
  if (/¥\s*[0-9]/.test(text)) return /china|chinese|yuan|rmb/i.test(text) ? 'CNY' : 'JPY';
  return null;
}

export function parseMoneyAmount(input: string): { amount: number; currency: string | null } | null {
  const text = String(input || '');
  const amountPattern = '[0-9][0-9,]*(?:\\.[0-9]{1,2})?';
  const prefixCode = new RegExp('\\b[A-Z]{3}\\s*(' + amountPattern + ')');
  const prefixSymbol = new RegExp('(?:₹\\s*|€\\s*|£\\s*|¥\\s*|₩\\s*|₱\\s*|฿\\s*|\\$\\s*|د\\.إ\\s*)(' + amountPattern + ')');
  const suffixCode = new RegExp('(' + amountPattern + ')\\s*([A-Z]{3})\\b');
  const suffixName = new RegExp('(' + amountPattern + ')\\s*(?:rupees?|dollars?|euros?|pounds?|yen|yuan|dirhams?|রুপি|টাকা)', 'i');
  const match = text.match(prefixCode) || text.match(prefixSymbol) || text.match(suffixCode) || text.match(suffixName);
  if (!match) return null;
  const amountText = match[1];
  const amount = Number.parseFloat(amountText.replace(/,/g, ''));
  const currency = resolveCurrencyCode(text);
  if (!Number.isFinite(amount) || !currency) return null;
  return { amount, currency };
}

export function formatMoney(amount: number, currency: string, locale = 'en'): string {
  if (!isValidCurrencyCode(currency)) return amount.toLocaleString(locale);
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    currencyDisplay: 'symbol',
    minimumFractionDigits: 0,
  }).format(amount);
}
