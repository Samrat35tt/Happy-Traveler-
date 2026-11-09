/**
 * HappyTraveler — Phase 9: Event Schema Validation & Privacy Protection
 */

import { EventCategory, EventName, ProductEvent } from './types';

export const VALID_EVENT_NAMES: Record<EventName, EventCategory> = {
  // Acquisition and entry
  APP_VISITED: 'ACQUISITION_ENTRY',
  SIGNUP_COMPLETED: 'ACQUISITION_ENTRY',
  LOGIN_COMPLETED: 'ACQUISITION_ENTRY',
  TRAVEL_SEARCH_STARTED: 'ACQUISITION_ENTRY',

  // Requirement collection
  REQUIREMENT_SUBMITTED: 'REQUIREMENT_COLLECTION',
  REQUIREMENT_CORRECTED: 'REQUIREMENT_COLLECTION',
  REQUIREMENT_REMOVED: 'REQUIREMENT_COLLECTION',
  CLARIFICATION_REQUESTED: 'REQUIREMENT_COLLECTION',
  CLARIFICATION_ANSWERED: 'REQUIREMENT_COLLECTION',

  // Recommendation journey
  RECOMMENDATION_REQUESTED: 'RECOMMENDATION_JOURNEY',
  RECOMMENDATION_RESULTS_RETURNED: 'RECOMMENDATION_JOURNEY',
  RECOMMENDATION_RESULTS_EMPTY: 'RECOMMENDATION_JOURNEY',
  HOTEL_CARD_VIEWED: 'RECOMMENDATION_JOURNEY',
  HOTEL_DETAILS_OPENED: 'RECOMMENDATION_JOURNEY',
  HOTEL_SAVED: 'RECOMMENDATION_JOURNEY',
  HOTEL_REMOVED_FROM_SHORTLIST: 'RECOMMENDATION_JOURNEY',
  HOTEL_COMPARISON_STARTED: 'RECOMMENDATION_JOURNEY',
  HOTEL_COMPARISON_COMPLETED: 'RECOMMENDATION_JOURNEY',

  // Feedback
  FEEDBACK_SUBMITTED: 'FEEDBACK',
  RECOMMENDATION_REPORTED: 'FEEDBACK',
  HOTEL_INFORMATION_REPORTED: 'FEEDBACK',
  SEARCH_EXPERIENCE_RATED: 'FEEDBACK',

  // Reliability
  API_REQUEST_FAILED: 'RELIABILITY',
  RECOMMENDATION_REQUEST_FAILED: 'RELIABILITY',
  HOTEL_DETAIL_LOAD_FAILED: 'RELIABILITY',
  SHORTLIST_OPERATION_FAILED: 'RELIABILITY',
};

// Patterns that must NEVER appear in analytics payloads
const FORBIDDEN_PRIVACY_KEYS = new Set([
  'childname',
  'childrennames',
  'birthdate',
  'dob',
  'passport',
  'ssn',
  'creditcard',
  'cardnumber',
  'cvv',
  'password',
  'secret',
  'token',
  'authheader',
  'fulltranscript',
  'rawconversation',
  'privatemessage',
]);

const CREDIT_CARD_REGEX = /\b(?:\d{4}[ -]?){3}\d{4}\b/;
const BEARER_TOKEN_REGEX = /bearer\s+[a-zA-Z0-9_\-\.]+/i;

export interface ValidationOutcome {
  isValid: boolean;
  errors: string[];
  warnings?: string[];
  sanitizedEvent?: ProductEvent;
}

/**
 * Validates an event against the Phase 9 schema and strips / rejects any sensitive personal information.
 */
export function validateAndSanitizeEvent(raw: any): ValidationOutcome {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!raw || typeof raw !== 'object') {
    return { isValid: false, errors: ['Event payload must be a non-null object'] };
  }

  // 1. Event Name & Category Validation
  const eventName = raw.eventName as EventName;
  if (!eventName || !VALID_EVENT_NAMES[eventName]) {
    errors.push(`Invalid or unsupported eventName: ${String(eventName)}`);
  }

  const expectedCategory = eventName ? VALID_EVENT_NAMES[eventName] : null;
  const eventCategory = (raw.eventCategory || expectedCategory) as EventCategory;
  if (expectedCategory && eventCategory !== expectedCategory) {
    errors.push(`Event category mismatch for ${eventName}: expected ${expectedCategory}, got ${eventCategory}`);
  }

  // 2. Event Version
  if (raw.eventVersion && raw.eventVersion !== '1.0.0') {
    errors.push(`Unsupported eventVersion: ${raw.eventVersion}. Supported: 1.0.0`);
  }

  // 3. Timestamps & Time Window Validation (Phase 10 Hardening)
  const occurredAt = raw.occurredAt || new Date().toISOString();
  const parsedTime = Date.parse(occurredAt);
  if (isNaN(parsedTime)) {
    errors.push(`Invalid timestamp format in occurredAt: ${raw.occurredAt}`);
  } else {
    const now = Date.now();
    const twentyFourHoursAgo = now - 24 * 60 * 60 * 1000;
    const fiveMinutesFuture = now + 5 * 60 * 1000;
    if (parsedTime < twentyFourHoursAgo) {
      errors.push(`Event timestamp cannot be older than 24 hours: ${occurredAt}`);
    } else if (parsedTime > fiveMinutesFuture) {
      errors.push(`Event timestamp cannot be more than 5 minutes in the future: ${occurredAt}`);
    }
  }

  // 4. Privacy & Sensitive Data Inspection + Metadata Limits (Phase 10 Hardening)
  const sanitizedProperties: Record<string, any> = {};
  const rawProps = raw.properties || {};

  if (typeof rawProps === 'object' && rawProps !== null) {
    const propKeys = Object.keys(rawProps);
    if (propKeys.length > 50) {
      errors.push(`Metadata property count exceeds maximum limit of 50 keys (found ${propKeys.length})`);
    }

    try {
      const serializedProps = JSON.stringify(rawProps);
      if (serializedProps.length > 10 * 1024) {
        errors.push(`Metadata property size exceeds maximum limit of 10KB (${serializedProps.length} bytes)`);
      }
    } catch {
      errors.push('Metadata properties cannot be safely serialized');
    }

    for (const [key, val] of Object.entries(rawProps)) {
      const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');

      // Check forbidden key names: strip safely
      if (FORBIDDEN_PRIVACY_KEYS.has(normalizedKey)) {
        warnings.push(`Forbidden sensitive privacy property key detected: '${key}'. Stripped.`);
        continue;
      }

      // Check string value for credit cards or auth tokens: hard error
      if (typeof val === 'string') {
        if (CREDIT_CARD_REGEX.test(val)) {
          errors.push(`Forbidden credit card pattern detected in property '${key}'.`);
          continue;
        }
        if (BEARER_TOKEN_REGEX.test(val)) {
          errors.push(`Forbidden authorization token pattern detected in property '${key}'.`);
          continue;
        }
      }

      // Safe property preserved
      sanitizedProperties[key] = val;
    }
  }

  if (errors.length > 0) {
    return { isValid: false, errors, warnings };
  }

  const sanitizedEvent: ProductEvent = {
    eventId: raw.eventId || `evt_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
    eventName,
    eventCategory,
    eventVersion: '1.0.0',
    occurredAt,
    receivedAt: new Date().toISOString(),
    anonymousSessionId: raw.anonymousSessionId ? String(raw.anonymousSessionId).slice(0, 100) : null,
    userId: raw.userId && /^[0-9a-f-]{36}$/i.test(raw.userId) ? raw.userId : null,
    tripId: raw.tripId && /^[0-9a-f-]{36}$/i.test(raw.tripId) ? raw.tripId : null,
    correlationId: raw.correlationId ? String(raw.correlationId).slice(0, 100) : undefined,
    appVersion: raw.appVersion ? String(raw.appVersion).slice(0, 20) : '1.0.0',
    platform: ['web', 'mobile_web'].includes(raw.platform) ? raw.platform : 'web',
    properties: sanitizedProperties,
  };

  return {
    isValid: true,
    errors: [],
    warnings,
    sanitizedEvent,
  };
}
