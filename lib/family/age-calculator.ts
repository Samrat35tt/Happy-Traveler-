/**
 * lib/family/age-calculator.ts
 *
 * Date-Aware Age & Age-Band Calculation Engine
 *
 * Implements §5 of Phase 5:
 * - Distinguishes Current Age vs. Age at Planned Travel Date vs. Eligibility Age Band.
 * - Uses privacy-preserving Year-Month ("YYYY-MM") or creation timestamps without requiring exact birth dates.
 * - If required age information is unavailable or unverified, strictly returns UNKNOWN instead of guessing.
 */

import { AgeBand, TravelerRecord } from './types';

export interface CalculatedAgeResult {
  currentAge: number | null;
  ageAtTravel: number | null;
  ageBand: AgeBand;
  isDateAdjusted: boolean;
  isEstimated: boolean;
  isUnknown: boolean;
  explanation: string;
}

/**
 * Maps an exact numeric age (in whole years) to the corresponding standard AgeBand.
 */
export function mapAgeToAgeBand(age: number | null | undefined): AgeBand {
  if (age === null || age === undefined || isNaN(age) || age < 0) {
    return 'unknown';
  }
  if (age < 2) return 'infant_0_2';
  if (age < 4) return 'toddler_2_4';
  if (age <= 12) return 'child_4_12';
  if (age <= 17) return 'teen_13_17';
  if (age < 65) return 'adult_18_64';
  return 'senior_65_plus';
}

/**
 * Calculates a traveler's age at a specific planned travel date.
 *
 * Rules:
 * 1. If travelStartDate is absent, returns currentAge and current ageBand.
 * 2. If birthYearMonth ("YYYY-MM") is present:
 *    Computes difference between travelStartDate and the birth month accurately.
 * 3. If only currentAge and createdAt timestamp are available:
 *    Calculates elapsed months from creation to travelStartDate and adjusts age accordingly.
 * 4. If neither birthYearMonth nor currentAge is available, returns ageAtTravel: null, ageBand: 'unknown'.
 *    NEVER guess or assume ages!
 */
export function calculateAgeAtTravel(
  traveler: Pick<TravelerRecord, 'currentAge' | 'birthYearMonth' | 'ageBand' | 'createdAt'>,
  travelStartDate?: string | Date | null
): CalculatedAgeResult {
  const currentAge = typeof traveler.currentAge === 'number' && traveler.currentAge >= 0
    ? traveler.currentAge
    : null;

  // Case 1: No travel date provided -> Use current age information
  if (!travelStartDate) {
    if (currentAge !== null) {
      const band = mapAgeToAgeBand(currentAge);
      return {
        currentAge,
        ageAtTravel: currentAge,
        ageBand: band,
        isDateAdjusted: false,
        isEstimated: false,
        isUnknown: false,
        explanation: `Using current recorded age (${currentAge} years old, band: ${band}).`,
      };
    }

    // Has explicit age band but no numeric age
    if (traveler.ageBand && traveler.ageBand !== 'unknown') {
      return {
        currentAge: null,
        ageAtTravel: null,
        ageBand: traveler.ageBand,
        isDateAdjusted: false,
        isEstimated: false,
        isUnknown: false,
        explanation: `Using recorded age band (${traveler.ageBand}) without specific numeric age.`,
      };
    }

    return {
      currentAge: null,
      ageAtTravel: null,
      ageBand: 'unknown',
      isDateAdjusted: false,
      isEstimated: false,
      isUnknown: true,
      explanation: 'Traveler age is unstated in profile records (UNKNOWN).',
    };
  }

  // Parse travel start date safely
  const travelDate = typeof travelStartDate === 'string'
    ? new Date(travelStartDate + (travelStartDate.length === 10 ? 'T00:00:00Z' : ''))
    : new Date(travelStartDate);

  if (isNaN(travelDate.getTime())) {
    // Malformed travel date -> fallback to current age
    return {
      currentAge,
      ageAtTravel: currentAge,
      ageBand: currentAge !== null ? mapAgeToAgeBand(currentAge) : (traveler.ageBand || 'unknown'),
      isDateAdjusted: false,
      isEstimated: false,
      isUnknown: currentAge === null && (!traveler.ageBand || traveler.ageBand === 'unknown'),
      explanation: 'Invalid travel date provided; fell back to profile age.',
    };
  }

  // Case 2: Privacy-preserving birth Year-Month is available ("YYYY-MM")
  if (traveler.birthYearMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(traveler.birthYearMonth.trim())) {
    const [bYearStr, bMonthStr] = traveler.birthYearMonth.trim().split('-');
    const birthYear = parseInt(bYearStr, 10);
    const birthMonth = parseInt(bMonthStr, 10); // 1-12

    const travelYear = travelDate.getUTCFullYear();
    const travelMonth = travelDate.getUTCMonth() + 1; // 1-12

    let ageInYears = travelYear - birthYear;
    if (travelMonth < birthMonth) {
      ageInYears -= 1;
    }

    // Clamp non-negative
    const calculatedAge = Math.max(0, ageInYears);
    const calculatedBand = mapAgeToAgeBand(calculatedAge);

    return {
      currentAge,
      ageAtTravel: calculatedAge,
      ageBand: calculatedBand,
      isDateAdjusted: true,
      isEstimated: false,
      isUnknown: false,
      explanation: `Calculated exact age at travel date (${calculatedAge} years old in ${travelYear}-${String(travelMonth).padStart(2, '0')}, band: ${calculatedBand}) from birth month ${traveler.birthYearMonth}.`,
    };
  }

  // Case 3: currentAge and createdAt timestamp are available
  if (currentAge !== null && traveler.createdAt) {
    const createdDate = new Date(traveler.createdAt);
    if (!isNaN(createdDate.getTime())) {
      const elapsedMs = travelDate.getTime() - createdDate.getTime();
      const elapsedYears = elapsedMs / (365.25 * 24 * 60 * 60 * 1000);

      // Only adjust if positive time elapsed (future travel)
      const adjustedAge = elapsedYears > 0
        ? Math.floor(currentAge + elapsedYears)
        : currentAge;

      const band = mapAgeToAgeBand(adjustedAge);
      const isDateAdjusted = adjustedAge !== currentAge;

      return {
        currentAge,
        ageAtTravel: adjustedAge,
        ageBand: band,
        isDateAdjusted,
        isEstimated: true,
        isUnknown: false,
        explanation: isDateAdjusted
          ? `Estimated age at travel as ${adjustedAge} years old (aged ${adjustedAge - currentAge} year(s) between profile creation and travel date).`
          : `Travel date is within current year; age at travel remains ${adjustedAge} years old.`,
      };
    }
  }

  // Case 4: Only currentAge is available (no birthYearMonth, no valid createdAt)
  if (currentAge !== null) {
    const band = mapAgeToAgeBand(currentAge);
    return {
      currentAge,
      ageAtTravel: currentAge,
      ageBand: band,
      isDateAdjusted: false,
      isEstimated: false,
      isUnknown: false,
      explanation: `Using recorded current age (${currentAge} years old) as travel date projection baseline.`,
    };
  }

  // Case 5: Has ageBand without age number
  if (traveler.ageBand && traveler.ageBand !== 'unknown') {
    return {
      currentAge: null,
      ageAtTravel: null,
      ageBand: traveler.ageBand,
      isDateAdjusted: false,
      isEstimated: false,
      isUnknown: false,
      explanation: `Using recorded age band (${traveler.ageBand}) without specific date adjustment.`,
    };
  }

  // Case 6: Completely missing age information -> UNKNOWN
  return {
    currentAge: null,
    ageAtTravel: null,
    ageBand: 'unknown',
    isDateAdjusted: false,
    isEstimated: false,
    isUnknown: true,
    explanation: 'Age information unavailable for traveler (UNKNOWN).',
  };
}
