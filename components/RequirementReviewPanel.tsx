"use client";

import React, { useState } from "react";
import {
  X,
  MapPin,
  Calendar,
  Users,
  Home,
  Utensils,
  Shirt,
  DollarSign,
  Heart,
  Accessibility,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  Edit2,
  Sparkles,
  ArrowRight,
  ShieldAlert,
  Waves,
  Baby,
  Smile,
  Bus,
  Coffee,
  Car,
  Palmtree,
  Dumbbell,
  Dog,
  Bed,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import { StructuredTravelRequirementOutput } from "@/lib/engine/types";

interface RequirementReviewPanelProps {
  phase6Output?: StructuredTravelRequirementOutput | null;
  canonicalState?: any | null;
  parsedIntent?: any | null;
  isOpen: boolean;
  onClose: () => void;
  onSubmitCorrection?: (correctionText: string) => void;
}

export function RequirementReviewPanel({
  phase6Output,
  canonicalState,
  parsedIntent,
  isOpen,
  onClose,
  onSubmitCorrection,
}: RequirementReviewPanelProps) {
  const [editingField, setEditingField] = useState<string | null>(null);
  const [correctionInput, setCorrectionInput] = useState("");

  if (!isOpen) return null;

  const travelIntent = phase6Output?.travelIntent;
  const searchAuth = phase6Output?.searchAuthorization;
  const missingInfo = phase6Output?.missingInformation;
  const conflicts = Object.values(phase6Output?.requirementsRegistry || {}).filter(
    (r) => r.certainty === "CONFLICT"
  );

  // Helper functions to inspect authoritative canonical conversation state
  const getReq = (fieldName: string) => {
    if (!canonicalState?.active_requirements) return undefined;
    return Object.values(canonicalState.active_requirements).find(
      (r: any) => r.field === fieldName && (r.status === 'ACTIVE' || r.status === 'DETECTED' || r.status === 'PENDING_CONFIRMATION' || r.status === 'CONFLICTED')
    ) as any;
  };

  // A canonical tombstone is an explicit user decision, not missing data.
  // Do not resurrect a removed requirement from stale Phase 6 or parsed-intent fallbacks.
  const wasRemoved = (fieldName: string) => {
    if (getReq(fieldName)) return false;
    return Object.values(canonicalState?.removed_requirements || {}).some(
      (r: any) => r.field === fieldName && r.status === 'REMOVED'
    );
  };

  const canonDest = getReq('destination');
  const canonAdults = getReq('adults_count');
  const canonChildren = getReq('children_count');
  const canonKidsAges = getReq('kids_ages');
  const canonBudget = getReq('budget');
  const canonConnecting = getReq('connecting_rooms');
  const canonKitchen = getReq('kitchen');
  const canonLaundry = getReq('laundry');
  const canonPool = getReq('pool');
  const canonDates = getReq('dates');
  const canonKidsClub = getReq('kids_club');
  const canonInfantCare = getReq('infant_care');
  const canonShuttle = getReq('shuttle');
  const canonBreakfast = getReq('breakfast');
  const canonParking = getReq('parking');
  const canonBeachfront = getReq('beachfront');
  const canonRoomType = getReq('room_type');
  const canonAccessibility = getReq('accessibility');
  const canonPetFriendly = getReq('pet_friendly');
  const canonFitness = getReq('fitness');
  const canonSpa = getReq('spa');

  // Robust values prioritized by canonicalState (authoritative) -> travelIntent -> parsedIntent
  const effDestination = canonDest?.value
    || travelIntent?.destination?.resolvedDestination
    || travelIntent?.destination?.rawMention
    || canonicalState?.destination?.value
    || parsedIntent?.destination;

  const effAdults = (typeof canonAdults?.value === 'number' ? canonAdults.value : null)
    ?? travelIntent?.familyComposition?.adultsCount
    ?? canonicalState?.party_size?.adults
    ?? parsedIntent?.adultsCount
    ?? parsedIntent?.adults
    ?? 2;

  const effChildren = (typeof canonChildren?.value === 'number' ? canonChildren.value : null)
    ?? travelIntent?.familyComposition?.childrenCount
    ?? canonicalState?.party_size?.children
    ?? parsedIntent?.childrenCount
    ?? parsedIntent?.children
    ?? 0;

  const effKidsAges: number[] = (Array.isArray(canonKidsAges?.value) && canonKidsAges.value.length > 0)
    ? canonKidsAges.value
    : (Array.isArray(travelIntent?.familyComposition?.kidsAges) && travelIntent.familyComposition.kidsAges.length > 0)
    ? travelIntent.familyComposition.kidsAges
    : (Array.isArray(canonicalState?.party_size?.kids_ages) && canonicalState.party_size.kids_ages.length > 0)
    ? canonicalState.party_size.kids_ages
    : (Array.isArray(parsedIntent?.kidsAges) && parsedIntent.kidsAges.length > 0)
    ? parsedIntent.kidsAges
    : (Array.isArray(parsedIntent?.ages) && parsedIntent.ages.length > 0)
    ? parsedIntent.ages
    : [];

  const effTotalGuests = (typeof canonAdults?.value === 'number' || typeof canonChildren?.value === 'number')
    ? (effAdults + effChildren)
    : (travelIntent?.familyComposition?.totalGuests ?? (effAdults + effChildren));

  const canonBudgetMeta = (canonBudget as any)?.budget_metadata;
  const canonicalBudgetValue = canonBudget?.value;
  const effBudgetAmount = wasRemoved('budget') ? null : (
    (typeof canonicalBudgetValue === 'number' ? canonicalBudgetValue : canonicalBudgetValue?.amount)
    ?? canonBudget?.budget_metadata?.amount
    ?? parsedIntent?.budgetAmount
    ?? travelIntent?.budget?.totalTripBudget
    ?? travelIntent?.budget?.maxBudget
    ?? null
  );
  const rawBudgetScope = canonicalBudgetValue?.scope
    ?? canonBudget?.budget_metadata?.scope
    ?? parsedIntent?.budgetScope
    ?? 'UNSPECIFIED';
  const effBudgetScope = String(rawBudgetScope || 'UNSPECIFIED').toUpperCase();
  const effMaxBudget = effBudgetScope === 'PER_NIGHT' ? effBudgetAmount : null;
  const effTotalStayBudget = effBudgetScope === 'TOTAL_STAY' ? effBudgetAmount : null;
  const durationReq = getReq('stay_duration');
  const effStayNights = (typeof durationReq?.value?.nights === 'number' ? durationReq.value.nights : null)
    ?? parsedIntent?.stayDurationNights
    ?? null;
  const effStayDays = (typeof durationReq?.value?.days === 'number' ? durationReq.value.days : null)
    ?? parsedIntent?.stayDurationDays
    ?? null;
  const effAverageNightlyBudget = effTotalStayBudget !== null
    ? (canonicalState?.nightly_budget?.is_derived && typeof canonicalState.nightly_budget.amount === 'number'
      ? canonicalState.nightly_budget.amount
      : parsedIntent?.averageNightlyBudget ?? null)
    : null;

  const effCalculatedNightly = canonBudgetMeta?.calculated_per_night ?? (typeof canonBudget?.value === 'object' ? canonBudget?.value?.calculated_per_night : undefined);
  const effDurationNights = (travelIntent?.dates as any)?.durationNights ?? (canonicalState?.dates as any)?.duration_nights;

  const effIsBudgetMandatory = canonBudget
    ? canonBudget.priority === 'MUST_HAVE'
    : (travelIntent?.budget?.maxBudget
      ? !travelIntent.budget.isFlexible
      : Boolean(canonicalState?.budget?.is_mandatory ?? parsedIntent?.hasMandatoryBudget ?? true));

  const effConnectingRequested = canonConnecting
    ? Boolean(canonConnecting.value)
    : (travelIntent?.accommodation?.connectingRooms?.requested
      ?? canonicalState?.connecting_rooms?.required
      ?? parsedIntent?.requiresConnectingRooms
      ?? false);

  const effConnectingGuaranteed = canonConnecting
    ? canonConnecting.priority === "MUST_HAVE"
    : (travelIntent?.accommodation?.connectingRooms?.guaranteedRequired
      ?? (canonicalState?.connecting_rooms?.priority
        ? canonicalState.connecting_rooms.priority === "MUST_HAVE"
        : Boolean(parsedIntent?.requiresGuaranteedConnectingRooms)));

  const effConnectingPriority = travelIntent?.accommodation?.connectingRooms?.priority
    ?? (effConnectingGuaranteed ? "MANDATORY" : (effConnectingRequested ? "PREFERRED" : undefined));

  const effKitchen = wasRemoved('kitchen') ? null : (
    canonKitchen && canonKitchen.value
      ? (typeof canonKitchen.value === 'string' ? canonKitchen.value : "FULL_KITCHEN")
      : (travelIntent?.kitchen?.type && travelIntent.kitchen.type !== "NONE"
        ? travelIntent.kitchen.type
        : (canonicalState?.amenities?.kitchen || parsedIntent?.requiresKitchen ? "FULL_KITCHEN" : null))
  );

  const effLaundry = wasRemoved('laundry') ? null : (
    canonLaundry && canonLaundry.value
      ? (typeof canonLaundry.value === 'string' ? canonLaundry.value : "IN_SUITE_WASHER_DRYER")
      : (travelIntent?.laundry?.type && travelIntent.laundry.type !== "NONE"
        ? travelIntent.laundry.type
        : (canonicalState?.amenities?.laundry || parsedIntent?.requiresLaundry ? "IN_SUITE_WASHER_DRYER" : null))
  );

  const effPool = wasRemoved('pool') ? false : Boolean(canonPool?.value || parsedIntent?.requiresPool);

  // Kids Club
  const effKidsClub = wasRemoved('kids_club') ? false : Boolean(
    canonKidsClub?.value ||
    travelIntent?.kidsFacilities?.kidsClub?.requested ||
    parsedIntent?.requiresKidsClub ||
    parsedIntent?.keyAmenities?.includes('Kids Club')
  );
  const effKidsClubPriority = canonKidsClub
    ? (canonKidsClub.priority === 'MUST_HAVE' ? 'MANDATORY' : 'PREFERRED')
    : (travelIntent?.kidsFacilities?.kidsClub?.priority === 'MANDATORY' ? 'MANDATORY' : 'PREFERRED');

  // Infant Care & Baby Gear
  const effInfantCare = wasRemoved('infant_care') ? false : Boolean(
    canonInfantCare?.value ||
    travelIntent?.infantCare?.cribOrCot?.requested ||
    travelIntent?.infantCare?.infantCare?.requested ||
    travelIntent?.infantCare?.babysitting?.requested ||
    parsedIntent?.requiresCrib ||
    parsedIntent?.requiresInfantCare ||
    parsedIntent?.requiresBabysitting ||
    parsedIntent?.keyAmenities?.includes('Baby Gear')
  );
  const effInfantCareLabel = travelIntent?.infantCare?.cribOrCot?.requested || parsedIntent?.requiresCrib || getReq('crib')?.value
    ? "Baby Crib & Nursery Gear"
    : travelIntent?.infantCare?.babysitting?.requested || parsedIntent?.requiresBabysitting
    ? "Babysitting Services"
    : "Supervised Infant Care";
  const effInfantCarePriority = canonInfantCare
    ? (canonInfantCare.priority === 'MUST_HAVE' ? 'MANDATORY' : 'PREFERRED')
    : (travelIntent?.infantCare?.infantCare?.priority === 'MANDATORY' ? 'MANDATORY' : 'PREFERRED');

  // Room Setup & Family Suites
  const effRoomType = Boolean(
    canonRoomType?.value ||
    (travelIntent?.accommodation as any)?.roomType ||
    travelIntent?.accommodation?.bedConfiguration ||
    travelIntent?.accommodation?.numberOfBedrooms ||
    parsedIntent?.preferredCategory === 'Villa' ||
    (parsedIntent?.minRoomCapacity && parsedIntent.minRoomCapacity > 4) ||
    parsedIntent?.keyAmenities?.includes('Family Suite')
  );
  const effRoomTypeLabel = typeof canonRoomType?.value === 'string'
    ? canonRoomType.value
    : ((travelIntent?.accommodation as any)?.roomType || travelIntent?.accommodation?.bedConfiguration || (travelIntent?.accommodation?.numberOfBedrooms ? `${travelIntent.accommodation.numberOfBedrooms}-Bedroom Suite` : null) || (parsedIntent?.preferredCategory === 'Villa' ? "Private Villa" : (parsedIntent?.minRoomCapacity && parsedIntent.minRoomCapacity > 4 ? "Multi-Bedroom Family Suite" : "Family Suite")));
  const effRoomTypePriority = canonRoomType?.priority === 'MUST_HAVE' ? 'MANDATORY' : 'PREFERRED';

  // Shuttle Transportation
  const effShuttle = Boolean(
    canonShuttle?.value ||
    travelIntent?.transportation?.shuttleRequired ||
    travelIntent?.transportation?.airportTransfer ||
    parsedIntent?.requiresShuttle ||
    parsedIntent?.keyAmenities?.includes('Shuttle')
  );
  const effShuttleLabel = travelIntent?.transportation?.airportTransfer
    ? "Complimentary Airport Shuttle"
    : "Area / Theme Park Shuttle";
  const effShuttlePriority = canonShuttle?.priority === 'MUST_HAVE' ? 'MANDATORY' : 'PREFERRED';

  // Breakfast & Dining
  const effBreakfast = wasRemoved('breakfast') ? false : Boolean(
    canonBreakfast?.value ||
    travelIntent?.dining?.childFriendlyDining ||
    parsedIntent?.keyAmenities?.includes('Breakfast')
  );
  const effBreakfastPriority = canonBreakfast?.priority === 'MUST_HAVE' ? 'MANDATORY' : 'PREFERRED';

  // Parking
  const effParking = Boolean(
    canonParking?.value ||
    parsedIntent?.keyAmenities?.includes('Parking')
  );
  const effParkingPriority = canonParking?.priority === 'MUST_HAVE' ? 'MANDATORY' : 'PREFERRED';

  // Beachfront
  const effBeachfront = Boolean(
    canonBeachfront?.value ||
    parsedIntent?.keyAmenities?.includes('Beach') ||
    parsedIntent?.keyAmenities?.includes('Beachfront')
  );
  const effBeachfrontPriority = canonBeachfront?.priority === 'MUST_HAVE' ? 'MANDATORY' : 'PREFERRED';

  // Accessibility
  const effAccessibility = Boolean(
    canonAccessibility?.value ||
    travelIntent?.accessibility?.accessibleRoom ||
    travelIntent?.accessibility?.accessibleBathroom ||
    travelIntent?.accessibility?.elevatorRequired ||
    parsedIntent?.requiresAccessibleRoom ||
    parsedIntent?.requiresElevator
  );
  const effAccessibilityLabel = [
    (travelIntent?.accessibility?.accessibleRoom || parsedIntent?.requiresAccessibleRoom) && "Accessible room",
    travelIntent?.accessibility?.accessibleBathroom && "Roll-in shower",
    (travelIntent?.accessibility?.elevatorRequired || parsedIntent?.requiresElevator) && "Elevator access",
  ].filter(Boolean).join(", ") || "Step-free / Wheelchair access";
  const effAccessibilityPriority = canonAccessibility?.priority === 'MUST_HAVE' || travelIntent?.accessibility?.priority === 'MANDATORY' ? 'MANDATORY' : 'PREFERRED';

  // Pet Friendly
  const effPetFriendly = Boolean(
    canonPetFriendly?.value ||
    parsedIntent?.keyAmenities?.includes('Pet Friendly')
  );
  const effPetFriendlyPriority = canonPetFriendly?.priority === 'MUST_HAVE' ? 'MANDATORY' : 'PREFERRED';

  // Fitness & Spa
  const effFitnessSpa = Boolean(
    canonFitness?.value ||
    canonSpa?.value ||
    parsedIntent?.keyAmenities?.includes('Fitness Center') ||
    parsedIntent?.keyAmenities?.includes('Spa')
  );
  const effFitnessSpaLabel = (canonSpa?.value || parsedIntent?.keyAmenities?.includes('Spa'))
    ? "Spa & Wellness Services"
    : "Fitness Center & Gym";
  const effFitnessSpaPriority = canonFitness?.priority === 'MUST_HAVE' ? 'MANDATORY' : 'PREFERRED';

  const rawEffDates = canonDates?.value
    ? (typeof canonDates.value === 'string'
      ? canonDates.value
      : (canonDates.value.formatted || (canonDates.value.checkIn && canonDates.value.checkOut ? `${canonDates.value.checkIn} to ${canonDates.value.checkOut}` : null)))
    : (travelIntent?.dates?.checkInDate && travelIntent?.dates?.checkOutDate
      ? `${travelIntent.dates.checkInDate} to ${travelIntent.dates.checkOutDate}`
      : (parsedIntent?.dates || (parsedIntent?.checkInDate && parsedIntent?.checkOutDate ? `${parsedIntent.checkInDate} to ${parsedIntent.checkOutDate}` : null)));
  const effDates = rawEffDates && !/unspecified/i.test(rawEffDates) ? rawEffDates : null;

  // Search permission is owned by the backend. The review panel must never
  // infer authorization from destination, budget, or default occupancy.
  const isSearchAuthorized = Boolean(searchAuth?.isSearchAuthorized);

  const handleSendCorrection = (field: string, customVal?: string) => {
    const textToSend = (customVal !== undefined ? customVal : correctionInput).trim();
    if (!textToSend || !onSubmitCorrection) return;
    onSubmitCorrection(`Update ${field}: ${textToSend}`);
    setCorrectionInput("");
    setEditingField(null);
  };

  const renderCertaintyBadge = (certainty?: string) => {
    switch (certainty) {
      case "CONFIRMED":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
            Confirmed
          </span>
        );
      case "INFERRED":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
            <Sparkles className="w-3 h-3 text-amber-600" />
            Inferred
          </span>
        );
      case "CONFLICT":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
            <AlertTriangle className="w-3 h-3 text-rose-600" />
            Conflict
          </span>
        );
      case "SUPERSEDED":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-gray-100 text-gray-500 border border-gray-200 line-through">
            Superseded
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
            <HelpCircle className="w-3 h-3 text-slate-400" />
            Unspecified
          </span>
        );
    }
  };

  const renderPriorityBadge = (priority?: string) => {
    if (priority === "MANDATORY") {
      return (
        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold tracking-wider uppercase bg-indigo-100 text-indigo-800 border border-indigo-200">
          Mandatory
        </span>
      );
    }
    if (priority === "PREFERRED") {
      return (
        <span className="px-2 py-0.5 rounded-md text-[10px] font-medium tracking-wide uppercase bg-sky-100 text-sky-800 border border-sky-200">
          Preferred
        </span>
      );
    }
    if (priority === "OPTIONAL") {
      return (
        <span className="px-2 py-0.5 rounded-md text-[10px] font-medium tracking-wide uppercase bg-slate-100 text-slate-700 border border-slate-200">
          Optional
        </span>
      );
    }
    return null;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="review-panel-title"
    >
      <div
        className="w-full max-w-lg bg-white h-full shadow-2xl flex flex-col border-l border-gray-200 overflow-hidden animate-in slide-in-from-right duration-300"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Panel Header */}
        <div className="px-6 py-5 border-b border-gray-100 flex items-center justify-between bg-gradient-to-r from-slate-50 to-white">
          <div>
            <h2 id="review-panel-title" className="text-lg font-bold text-gray-900 tracking-tight flex items-center gap-2">
              <span>Trip Requirement Summary</span>
              <span className="text-xs font-normal px-2 py-0.5 bg-[#4B5F9B]/10 text-[#4B5F9B] rounded-full">
                AI Verified
              </span>
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Review and correct what HappyTraveler understood before matching
            </p>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-gray-100 text-gray-500 flex items-center justify-center transition-colors"
            aria-label="Close review panel"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search Authorization Status Banner */}
        <div className="px-6 py-3 border-b border-gray-100 bg-[#F8FAFC]">
          {isSearchAuthorized ? (
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-emerald-800">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                Search Authorized
              </span>
              <span className="text-[11px] text-gray-500">Destination & core constraints verified</span>
            </div>
          ) : (
            <div className="flex flex-col gap-1 text-xs">
              <span className="flex items-center gap-1.5 font-bold text-amber-800">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                Search Pending Required Input
              </span>
              <p className="text-[11px] text-amber-700">
                {searchAuth?.searchBlockReason || "Please provide destination and travel requirements to unlock hotel recommendations."}
              </p>
            </div>
          )}
        </div>

        {/* Unresolved Conflicts Warning */}
        {conflicts.length > 0 && (
          <div className="mx-6 mt-4 p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-rose-800">
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
              <span>Unresolved Conflicts Detected</span>
            </div>
            {conflicts.map((c, i) => (
              <p key={i} className="text-[11.5px] text-rose-700">
                • {c.attributeKey}: Conflict detected ({c.sourceContext || 'Conflicting statements'})
              </p>
            ))}
          </div>
        )}

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* 1. Destination */}
          <div className="rounded-xl border border-gray-100 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                  <MapPin className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold uppercase tracking-wider text-gray-500">Destination</span>
              </div>
              <div className="flex items-center gap-2">
                {renderCertaintyBadge(travelIntent?.destination?.certainty || (effDestination ? "CONFIRMED" : undefined))}
                <button
                  onClick={() => setEditingField(editingField === "destination" ? null : "destination")}
                  className="text-gray-400 hover:text-gray-600"
                  aria-label="Edit destination"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <p className="text-sm font-semibold text-gray-900">
              {effDestination || (
                <span className="text-gray-400 italic">Not specified</span>
              )}
            </p>
            {travelIntent?.destination?.alternatives && travelIntent.destination.alternatives.length > 0 && (
              <p className="text-xs text-gray-500 mt-1">
                Alternatives: {travelIntent.destination.alternatives.join(", ")}
              </p>
            )}

            {editingField === "destination" && (
              <div className="mt-3 flex gap-2">
                <input
                  type="text"
                  placeholder="e.g., Orlando, FL or San Diego"
                  value={correctionInput}
                  onChange={(e) => setCorrectionInput(e.target.value)}
                  className="flex-1 text-xs px-3 py-1.5 border border-gray-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#4B5F9B]"
                />
                <button
                  onClick={() => handleSendCorrection("destination")}
                  className="px-3 py-1.5 bg-[#4B5F9B] text-white text-xs font-semibold rounded-lg hover:bg-[#3d4e80]"
                >
                  Save
                </button>
              </div>
            )}
          </div>

          {/* 2. Family Composition */}
          <div className="rounded-xl border border-gray-100 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <Users className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold uppercase tracking-wider text-gray-500">Family & Guests</span>
              </div>
              <button
                onClick={() => setEditingField(editingField === "travelers" ? null : "travelers")}
                className="text-gray-400 hover:text-gray-600"
                aria-label="Edit family composition"
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-gray-500">Adults:</span>{" "}
                <span className="font-semibold text-gray-900">{effAdults}</span>
              </div>
              <div>
                <span className="text-gray-500">Children:</span>{" "}
                <span className="font-semibold text-gray-900">{effChildren}</span>
              </div>
              <div>
                <span className="text-gray-500">Infants:</span>{" "}
                <span className="font-semibold text-gray-900">{travelIntent?.familyComposition?.infantsCount ?? 0}</span>
              </div>
              <div>
                <span className="text-gray-500">Total Party:</span>{" "}
                <span className="font-semibold text-gray-900">{effTotalGuests}</span>
              </div>
            </div>
            {effKidsAges.length > 0 && (
              <p className="text-xs text-gray-600 mt-2">
                Children Ages: <span className="font-semibold">{effKidsAges.join(", ")}</span>
              </p>
            )}

            {editingField === "travelers" && (
              <div className="mt-3 flex gap-2">
                <input
                  type="text"
                  placeholder="e.g., 2 adults, 2 kids ages 6 and 9"
                  value={correctionInput}
                  onChange={(e) => setCorrectionInput(e.target.value)}
                  className="flex-1 text-xs px-3 py-1.5 border border-gray-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#4B5F9B]"
                />
                <button
                  onClick={() => handleSendCorrection("travelers")}
                  className="px-3 py-1.5 bg-[#4B5F9B] text-white text-xs font-semibold rounded-lg hover:bg-[#3d4e80]"
                >
                  Save
                </button>
              </div>
            )}
          </div>

          {/* 3. Travel Dates */}
          <div className="rounded-xl border border-gray-100 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center">
                  <Calendar className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold uppercase tracking-wider text-gray-500">Travel Dates</span>
              </div>
              <div className="flex items-center gap-2">
                {renderCertaintyBadge(travelIntent?.dates?.certainty)}
                <button
                  onClick={() => setEditingField(editingField === "dates" ? null : "dates")}
                  className="text-gray-400 hover:text-gray-600"
                  aria-label="Edit travel dates"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <p className="text-xs text-gray-800">
              {effDates ? (
                <span className="font-semibold">{effDates}</span>
              ) : (
                <span className="text-gray-400 italic">Dates flexible or not set</span>
              )}
            </p>

            {editingField === "dates" && (
              <div className="mt-3 flex gap-2">
                <input
                  type="text"
                  placeholder="e.g., July 10 to July 17"
                  value={correctionInput}
                  onChange={(e) => setCorrectionInput(e.target.value)}
                  className="flex-1 text-xs px-3 py-1.5 border border-gray-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#4B5F9B]"
                />
                <button
                  onClick={() => handleSendCorrection("dates")}
                  className="px-3 py-1.5 bg-[#4B5F9B] text-white text-xs font-semibold rounded-lg hover:bg-[#3d4e80]"
                >
                  Save
                </button>
              </div>
            )}
          </div>

          {/* 4. Mandatory Facilities & Accommodation */}
          <div className="rounded-xl border border-gray-100 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <Home className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold uppercase tracking-wider text-gray-500">Accommodation & Facilities</span>
              </div>
            </div>

            <div className="space-y-2.5 text-xs">
              {/* 1. Kitchen */}
              <div className="pb-2 border-b border-gray-50">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Utensils className="w-3.5 h-3.5 text-gray-400" />
                    <span className="text-gray-600">Kitchen:</span>
                    <span className="font-semibold text-gray-900">
                      {effKitchen === "FULL_KITCHEN"
                        ? "Full Kitchen (Stove & Oven)"
                        : effKitchen === "KITCHENETTE"
                        ? "Kitchenette"
                        : effKitchen === "MINI_FRIDGE_ONLY"
                        ? "Mini-fridge only"
                        : "Not requested"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {effKitchen ? renderPriorityBadge(canonKitchen ? (canonKitchen.priority === 'MUST_HAVE' ? 'MANDATORY' : 'PREFERRED') : (travelIntent?.kitchen?.priority || "MANDATORY")) : null}
                    {renderCertaintyBadge(travelIntent?.kitchen?.certainty || (effKitchen ? "CONFIRMED" : undefined))}
                    <button
                      type="button"
                      onClick={() => setEditingField(editingField === "kitchen" ? null : "kitchen")}
                      className="p-1 text-gray-400 hover:text-gray-600 rounded"
                      aria-label="Edit Kitchen"
                    >
                      <Edit2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {editingField === "kitchen" && (
                  <div className="mt-2 p-2.5 bg-gray-50 rounded-lg space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: "Full Kitchen", val: "Full Kitchen with stove and oven required" },
                        { label: "Kitchenette", val: "Kitchenette required" },
                        { label: "Mini-fridge", val: "Mini-fridge only" },
                        { label: "Not Needed", val: "No kitchen needed" },
                      ].map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => handleSendCorrection("kitchen", opt.val)}
                          className="px-2 py-1 bg-white border border-gray-200 hover:border-[#4B5F9B] hover:text-[#4B5F9B] text-[11px] rounded font-medium transition-colors"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 2. Laundry */}
              <div className="pb-2 border-b border-gray-50">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Shirt className="w-3.5 h-3.5 text-gray-400" />
                    <span className="text-gray-600">Laundry:</span>
                    <span className="font-semibold text-gray-900">
                      {effLaundry === "IN_SUITE_WASHER_DRYER"
                        ? "In-suite Washer & Dryer"
                        : effLaundry === "SHARED_GUEST_LAUNDRY"
                        ? "Shared Guest Laundry"
                        : effLaundry === "LAUNDRY_SERVICE"
                        ? "Laundry / Valet Service"
                        : "Not requested"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {effLaundry ? renderPriorityBadge(canonLaundry ? (canonLaundry.priority === 'MUST_HAVE' ? 'MANDATORY' : 'PREFERRED') : (travelIntent?.laundry?.priority || "MANDATORY")) : null}
                    {renderCertaintyBadge(travelIntent?.laundry?.certainty || (effLaundry ? "CONFIRMED" : undefined))}
                    <button
                      type="button"
                      onClick={() => setEditingField(editingField === "laundry" ? null : "laundry")}
                      className="p-1 text-gray-400 hover:text-gray-600 rounded"
                      aria-label="Edit Laundry"
                    >
                      <Edit2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {editingField === "laundry" && (
                  <div className="mt-2 p-2.5 bg-gray-50 rounded-lg space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: "In-Suite Washer/Dryer", val: "In-suite washer and dryer required" },
                        { label: "Shared Laundry", val: "Shared guest laundry is fine" },
                        { label: "Valet / Service", val: "Hotel laundry service" },
                        { label: "Not Needed", val: "No laundry needed" },
                      ].map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => handleSendCorrection("laundry", opt.val)}
                          className="px-2 py-1 bg-white border border-gray-200 hover:border-[#4B5F9B] hover:text-[#4B5F9B] text-[11px] rounded font-medium transition-colors"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 3. Connecting Rooms */}
              <div className="pb-2 border-b border-gray-50">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Home className="w-3.5 h-3.5 text-gray-400" />
                    <span className="text-gray-600">Connecting Rooms:</span>
                    <span className="font-semibold text-gray-900">
                      {effConnectingRequested
                        ? effConnectingGuaranteed
                          ? "Guaranteed Connecting Doors"
                          : "Requested (Subject to availability)"
                        : "Not requested"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {effConnectingRequested && renderPriorityBadge(effConnectingPriority)}
                    {renderCertaintyBadge(effConnectingRequested ? "CONFIRMED" : undefined)}
                    <button
                      type="button"
                      onClick={() => setEditingField(editingField === "connecting_rooms" ? null : "connecting_rooms")}
                      className="p-1 text-gray-400 hover:text-gray-600 rounded"
                      aria-label="Edit Connecting Rooms"
                    >
                      <Edit2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {editingField === "connecting_rooms" && (
                  <div className="mt-2 p-2.5 bg-gray-50 rounded-lg space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: "Guaranteed Connecting", val: "Guaranteed connecting rooms strictly required" },
                        { label: "Preferred Connecting", val: "Connecting rooms preferred if available" },
                        { label: "Not Needed", val: "No connecting rooms needed" },
                      ].map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => handleSendCorrection("connecting_rooms", opt.val)}
                          className="px-2 py-1 bg-white border border-gray-200 hover:border-[#4B5F9B] hover:text-[#4B5F9B] text-[11px] rounded font-medium transition-colors"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 4. Swimming Pool & Water Amenities */}
              <div className="pb-2 border-b border-gray-50">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Waves className="w-3.5 h-3.5 text-gray-400" />
                    <span className="text-gray-600">Swimming Pool:</span>
                    <span className="font-semibold text-gray-900">
                      {effPool ? "Swimming Pool Required" : "Not requested"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {effPool && renderPriorityBadge(canonPool?.priority === "MUST_HAVE" ? "MANDATORY" : "PREFERRED")}
                    {renderCertaintyBadge(effPool ? "CONFIRMED" : undefined)}
                    <button
                      type="button"
                      onClick={() => setEditingField(editingField === "pool" ? null : "pool")}
                      className="p-1 text-gray-400 hover:text-gray-600 rounded"
                      aria-label="Edit Pool"
                    >
                      <Edit2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {editingField === "pool" && (
                  <div className="mt-2 p-2.5 bg-gray-50 rounded-lg space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: "Heated Pool / Splash Pad", val: "Must have heated pool or splash pad" },
                        { label: "Pool Required", val: "Swimming pool required" },
                        { label: "Not Needed", val: "No pool needed" },
                      ].map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => handleSendCorrection("pool", opt.val)}
                          className="px-2 py-1 bg-white border border-gray-200 hover:border-[#4B5F9B] hover:text-[#4B5F9B] text-[11px] rounded font-medium transition-colors"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 5. Kids Club & Supervised Activities */}
              <div className="pb-2 border-b border-gray-50">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Smile className="w-3.5 h-3.5 text-gray-400" />
                    <span className="text-gray-600">Kids Club:</span>
                    <span className="font-semibold text-gray-900">
                      {effKidsClub ? "Supervised Kids Club & Activities" : "Not requested"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {effKidsClub && renderPriorityBadge(effKidsClubPriority)}
                    {renderCertaintyBadge(effKidsClub ? "CONFIRMED" : undefined)}
                    <button
                      type="button"
                      onClick={() => setEditingField(editingField === "kids_club" ? null : "kids_club")}
                      className="p-1 text-gray-400 hover:text-gray-600 rounded"
                      aria-label="Edit Kids Club"
                    >
                      <Edit2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {editingField === "kids_club" && (
                  <div className="mt-2 p-2.5 bg-gray-50 rounded-lg space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: "Kids Club (Mandatory)", val: "Must have supervised kids club" },
                        { label: "Kids Club (Preferred)", val: "Prefer hotel with kids club or activities" },
                        { label: "Not Needed", val: "No kids club needed" },
                      ].map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => handleSendCorrection("kids_club", opt.val)}
                          className="px-2 py-1 bg-white border border-gray-200 hover:border-[#4B5F9B] hover:text-[#4B5F9B] text-[11px] rounded font-medium transition-colors"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 6. Infant Care & Baby Gear */}
              <div className="pb-2 border-b border-gray-50">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Baby className="w-3.5 h-3.5 text-gray-400" />
                    <span className="text-gray-600">Infant Care & Gear:</span>
                    <span className="font-semibold text-gray-900">
                      {effInfantCare ? effInfantCareLabel : "Not requested"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {effInfantCare && renderPriorityBadge(effInfantCarePriority)}
                    {renderCertaintyBadge(effInfantCare ? "CONFIRMED" : undefined)}
                    <button
                      type="button"
                      onClick={() => setEditingField(editingField === "infant_care" ? null : "infant_care")}
                      className="p-1 text-gray-400 hover:text-gray-600 rounded"
                      aria-label="Edit Infant Care"
                    >
                      <Edit2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {editingField === "infant_care" && (
                  <div className="mt-2 p-2.5 bg-gray-50 rounded-lg space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: "Baby Crib Required", val: "Need baby crib in room" },
                        { label: "Supervised Nursery", val: "Supervised infant care required" },
                        { label: "Babysitting Services", val: "Babysitting services needed" },
                        { label: "Not Needed", val: "No infant care needed" },
                      ].map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => handleSendCorrection("infant_care", opt.val)}
                          className="px-2 py-1 bg-white border border-gray-200 hover:border-[#4B5F9B] hover:text-[#4B5F9B] text-[11px] rounded font-medium transition-colors"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 7. Room Setup & Family Suites */}
              <div className="pb-2 border-b border-gray-50">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Bed className="w-3.5 h-3.5 text-gray-400" />
                    <span className="text-gray-600">Room Setup:</span>
                    <span className="font-semibold text-gray-900">
                      {effRoomType ? effRoomTypeLabel : "Standard family setup"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {effRoomType && renderPriorityBadge(effRoomTypePriority)}
                    {renderCertaintyBadge(effRoomType ? "CONFIRMED" : undefined)}
                    <button
                      type="button"
                      onClick={() => setEditingField(editingField === "room_type" ? null : "room_type")}
                      className="p-1 text-gray-400 hover:text-gray-600 rounded"
                      aria-label="Edit Room Setup"
                    >
                      <Edit2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {editingField === "room_type" && (
                  <div className="mt-2 p-2.5 bg-gray-50 rounded-lg space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: "Family Suite", val: "Family suite required" },
                        { label: "2-Bedroom Suite", val: "2-bedroom suite required" },
                        { label: "Private Villa", val: "Private villa preferred" },
                        { label: "Standard Setup", val: "Standard room is fine" },
                      ].map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => handleSendCorrection("room_type", opt.val)}
                          className="px-2 py-1 bg-white border border-gray-200 hover:border-[#4B5F9B] hover:text-[#4B5F9B] text-[11px] rounded font-medium transition-colors"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 8. Shuttle Transportation */}
              <div className="pb-2 border-b border-gray-50">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Bus className="w-3.5 h-3.5 text-gray-400" />
                    <span className="text-gray-600">Shuttle Service:</span>
                    <span className="font-semibold text-gray-900">
                      {effShuttle ? effShuttleLabel : "Not requested"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {effShuttle && renderPriorityBadge(effShuttlePriority)}
                    {renderCertaintyBadge(effShuttle ? "CONFIRMED" : undefined)}
                    <button
                      type="button"
                      onClick={() => setEditingField(editingField === "shuttle" ? null : "shuttle")}
                      className="p-1 text-gray-400 hover:text-gray-600 rounded"
                      aria-label="Edit Shuttle"
                    >
                      <Edit2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {editingField === "shuttle" && (
                  <div className="mt-2 p-2.5 bg-gray-50 rounded-lg space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: "Airport Shuttle", val: "Complimentary airport shuttle required" },
                        { label: "Theme Park Shuttle", val: "Theme park shuttle needed" },
                        { label: "Not Needed", val: "No shuttle needed" },
                      ].map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => handleSendCorrection("shuttle", opt.val)}
                          className="px-2 py-1 bg-white border border-gray-200 hover:border-[#4B5F9B] hover:text-[#4B5F9B] text-[11px] rounded font-medium transition-colors"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 9. Complimentary Breakfast & Dining */}
              <div className="pb-2 border-b border-gray-50">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Coffee className="w-3.5 h-3.5 text-gray-400" />
                    <span className="text-gray-600">Breakfast & Dining:</span>
                    <span className="font-semibold text-gray-900">
                      {effBreakfast ? "Complimentary Breakfast Included" : "Not requested"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {effBreakfast && renderPriorityBadge(effBreakfastPriority)}
                    {renderCertaintyBadge(effBreakfast ? "CONFIRMED" : undefined)}
                    <button
                      type="button"
                      onClick={() => setEditingField(editingField === "breakfast" ? null : "breakfast")}
                      className="p-1 text-gray-400 hover:text-gray-600 rounded"
                      aria-label="Edit Breakfast"
                    >
                      <Edit2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {editingField === "breakfast" && (
                  <div className="mt-2 p-2.5 bg-gray-50 rounded-lg space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: "Free Breakfast Required", val: "Complimentary breakfast required" },
                        { label: "Kid-Friendly Dining", val: "Kid-friendly on-site dining" },
                        { label: "Not Needed", val: "No breakfast requirement" },
                      ].map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => handleSendCorrection("breakfast", opt.val)}
                          className="px-2 py-1 bg-white border border-gray-200 hover:border-[#4B5F9B] hover:text-[#4B5F9B] text-[11px] rounded font-medium transition-colors"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 10. Parking Facilities */}
              <div className="pb-2 border-b border-gray-50">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Car className="w-3.5 h-3.5 text-gray-400" />
                    <span className="text-gray-600">Parking:</span>
                    <span className="font-semibold text-gray-900">
                      {effParking ? "Free On-Site Parking Required" : "Not requested"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {effParking && renderPriorityBadge(effParkingPriority)}
                    {renderCertaintyBadge(effParking ? "CONFIRMED" : undefined)}
                    <button
                      type="button"
                      onClick={() => setEditingField(editingField === "parking" ? null : "parking")}
                      className="p-1 text-gray-400 hover:text-gray-600 rounded"
                      aria-label="Edit Parking"
                    >
                      <Edit2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {editingField === "parking" && (
                  <div className="mt-2 p-2.5 bg-gray-50 rounded-lg space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: "Free Parking Required", val: "Free on-site parking required" },
                        { label: "Valet Parking", val: "Valet parking preferred" },
                        { label: "Not Needed", val: "No parking needed" },
                      ].map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => handleSendCorrection("parking", opt.val)}
                          className="px-2 py-1 bg-white border border-gray-200 hover:border-[#4B5F9B] hover:text-[#4B5F9B] text-[11px] rounded font-medium transition-colors"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 11. Beachfront & Coastal Access */}
              <div className="pb-2 border-b border-gray-50">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Palmtree className="w-3.5 h-3.5 text-gray-400" />
                    <span className="text-gray-600">Beachfront:</span>
                    <span className="font-semibold text-gray-900">
                      {effBeachfront ? "Direct Beachfront Access" : "Not requested"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {effBeachfront && renderPriorityBadge(effBeachfrontPriority)}
                    {renderCertaintyBadge(effBeachfront ? "CONFIRMED" : undefined)}
                    <button
                      type="button"
                      onClick={() => setEditingField(editingField === "beachfront" ? null : "beachfront")}
                      className="p-1 text-gray-400 hover:text-gray-600 rounded"
                      aria-label="Edit Beachfront"
                    >
                      <Edit2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {editingField === "beachfront" && (
                  <div className="mt-2 p-2.5 bg-gray-50 rounded-lg space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: "Beachfront Required", val: "Direct beachfront access required" },
                        { label: "Walking Distance", val: "Walking distance to beach" },
                        { label: "Not Needed", val: "No beach requirement" },
                      ].map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => handleSendCorrection("beachfront", opt.val)}
                          className="px-2 py-1 bg-white border border-gray-200 hover:border-[#4B5F9B] hover:text-[#4B5F9B] text-[11px] rounded font-medium transition-colors"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 12. Accessibility & Mobility */}
              <div className="pb-2 border-b border-gray-50">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Accessibility className="w-3.5 h-3.5 text-gray-400" />
                    <span className="text-gray-600">Accessibility:</span>
                    <span className="font-semibold text-gray-900">
                      {effAccessibility ? effAccessibilityLabel : "Not requested"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {effAccessibility && renderPriorityBadge(effAccessibilityPriority)}
                    {renderCertaintyBadge(effAccessibility ? "CONFIRMED" : undefined)}
                    <button
                      type="button"
                      onClick={() => setEditingField(editingField === "accessibility" ? null : "accessibility")}
                      className="p-1 text-gray-400 hover:text-gray-600 rounded"
                      aria-label="Edit Accessibility"
                    >
                      <Edit2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {editingField === "accessibility" && (
                  <div className="mt-2 p-2.5 bg-gray-50 rounded-lg space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: "Accessible Room", val: "Wheelchair accessible room required" },
                        { label: "Roll-in Shower", val: "Roll-in shower required" },
                        { label: "Elevator Access", val: "Elevator access required" },
                        { label: "Not Needed", val: "No accessibility requirement" },
                      ].map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => handleSendCorrection("accessibility", opt.val)}
                          className="px-2 py-1 bg-white border border-gray-200 hover:border-[#4B5F9B] hover:text-[#4B5F9B] text-[11px] rounded font-medium transition-colors"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 13. Fitness & Spa */}
              <div className="pb-2 border-b border-gray-50">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Dumbbell className="w-3.5 h-3.5 text-gray-400" />
                    <span className="text-gray-600">Fitness & Spa:</span>
                    <span className="font-semibold text-gray-900">
                      {effFitnessSpa ? effFitnessSpaLabel : "Not requested"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {effFitnessSpa && renderPriorityBadge(effFitnessSpaPriority)}
                    {renderCertaintyBadge(effFitnessSpa ? "CONFIRMED" : undefined)}
                    <button
                      type="button"
                      onClick={() => setEditingField(editingField === "fitness" ? null : "fitness")}
                      className="p-1 text-gray-400 hover:text-gray-600 rounded"
                      aria-label="Edit Fitness / Spa"
                    >
                      <Edit2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {editingField === "fitness" && (
                  <div className="mt-2 p-2.5 bg-gray-50 rounded-lg space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: "Fitness Center", val: "Fitness center and gym required" },
                        { label: "Spa Services", val: "Spa and wellness services required" },
                        { label: "Not Needed", val: "No fitness or spa needed" },
                      ].map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => handleSendCorrection("fitness", opt.val)}
                          className="px-2 py-1 bg-white border border-gray-200 hover:border-[#4B5F9B] hover:text-[#4B5F9B] text-[11px] rounded font-medium transition-colors"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 14. Pet-Friendly */}
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Dog className="w-3.5 h-3.5 text-gray-400" />
                    <span className="text-gray-600">Pet-Friendly:</span>
                    <span className="font-semibold text-gray-900">
                      {effPetFriendly ? "Pet-Friendly Accommodations" : "Not requested"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {effPetFriendly && renderPriorityBadge(effPetFriendlyPriority)}
                    {renderCertaintyBadge(effPetFriendly ? "CONFIRMED" : undefined)}
                    <button
                      type="button"
                      onClick={() => setEditingField(editingField === "pet_friendly" ? null : "pet_friendly")}
                      className="p-1 text-gray-400 hover:text-gray-600 rounded"
                      aria-label="Edit Pet Friendly"
                    >
                      <Edit2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {editingField === "pet_friendly" && (
                  <div className="mt-2 p-2.5 bg-gray-50 rounded-lg space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: "Pet-Friendly Required", val: "Pet-friendly hotel required" },
                        { label: "Not Needed", val: "No pets traveling" },
                      ].map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => handleSendCorrection("pet_friendly", opt.val)}
                          className="px-2 py-1 bg-white border border-gray-200 hover:border-[#4B5F9B] hover:text-[#4B5F9B] text-[11px] rounded font-medium transition-colors"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 5. Budget & Stay Duration */}
          <div className="rounded-xl border border-gray-100 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
                  <DollarSign className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold uppercase tracking-wider text-gray-500">Accommodation Budget</span>
              </div>
              <div className="flex items-center gap-2">
                {effBudgetAmount !== null && renderPriorityBadge(effIsBudgetMandatory ? "MANDATORY" : "PREFERRED")}
                <button
                  onClick={() => setEditingField(editingField === "budget" ? null : "budget")}
                  className="text-gray-400 hover:text-gray-600"
                  aria-label="Edit budget"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="space-y-1 text-xs text-gray-800">
              <p>
                <span className="text-gray-600">Accommodation budget: </span>
                <span className="font-semibold">
                  {effBudgetAmount !== null
                    ? `$${effBudgetAmount.toLocaleString()} USD ${effBudgetScope === 'TOTAL_STAY' ? 'total stay' : effBudgetScope === 'PER_NIGHT' ? 'per night' : '(scope not specified)'}`
                    : 'Not specified'}
                </span>
              </p>
              <p>
                <span className="text-gray-600">Stay duration: </span>
                <span className="font-semibold">
                  {effStayNights !== null ? `${effStayNights} ${effStayNights === 1 ? 'night' : 'nights'}`
                    : effStayDays !== null ? `${effStayDays} ${effStayDays === 1 ? 'day' : 'days'}`
                    : 'Not specified'}
                </span>
              </p>
              <p>
                <span className="text-gray-600">Average nightly budget: </span>
                <span className="font-semibold">
                  {effAverageNightlyBudget !== null
                    ? `~$${effAverageNightlyBudget.toLocaleString('en-US', { maximumFractionDigits: 2 })}/night (calculated average)`
                    : 'Not calculated'}
                </span>
              </p>
              {effMaxBudget !== null && (
                <p className="text-gray-500">Explicit nightly limit: ${effMaxBudget.toLocaleString()} USD/night</p>
              )}
            </div>

            {editingField === "budget" && (
              <div className="mt-3 flex gap-2">
                <input
                  type="text"
                  placeholder="e.g., $350 per night or $2,000 total stay"
                  value={correctionInput}
                  onChange={(e) => setCorrectionInput(e.target.value)}
                  className="flex-1 text-xs px-3 py-1.5 border border-gray-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#4B5F9B]"
                />
                <button
                  onClick={() => handleSendCorrection("budget")}
                  className="px-3 py-1.5 bg-[#4B5F9B] text-white text-xs font-semibold rounded-lg hover:bg-[#3d4e80]"
                >
                  Save
                </button>
              </div>
            )}
          </div>

          {/* 6. Soft Preferences */}
          {travelIntent?.additionalConstraints && travelIntent.additionalConstraints.length > 0 && (
            <div className="rounded-xl border border-gray-100 bg-white p-4 shadow-xs">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-7 h-7 rounded-lg bg-pink-50 text-pink-600 flex items-center justify-center">
                  <Heart className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold uppercase tracking-wider text-gray-500">Preferences (Soft Ranking)</span>
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {travelIntent.additionalConstraints.map((pref, i) => (
                  <span key={i} className="px-2.5 py-1 rounded-full text-[11px] bg-slate-100 text-slate-700 font-medium">
                    {pref}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Missing Information Prompt */}
          {missingInfo && missingInfo.hasCriticalMissing && missingInfo.items && missingInfo.items.length > 0 && (
            <div className="p-4 rounded-xl bg-blue-50/60 border border-blue-100 text-xs space-y-2">
              <span className="font-bold text-blue-900 block">Information needed to refine your search:</span>
              <ul className="space-y-1 text-blue-800 list-disc list-inside">
                {missingInfo.items.map((m, i) => (
                  <li key={i}>{m.suggestedPrompt || m.reason}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Panel Footer */}
        <div className="p-4 border-t border-gray-100 bg-gray-50 flex items-center justify-between">
          <span className="text-[11px] text-gray-500">
            Corrections update your recommendations automatically.
          </span>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-[#4B5F9B] text-white rounded-xl text-xs font-semibold hover:bg-[#3d4e80] focus:outline-none focus:ring-2 focus:ring-[#4B5F9B] focus:ring-offset-2 transition-colors shadow-xs"
          >
            Done Reviewing
          </button>
        </div>
      </div>
    </div>
  );
}
