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

  const effMaxBudget = (typeof canonBudget?.value === 'number' ? canonBudget.value : null)
    ?? travelIntent?.budget?.maxBudget
    ?? canonicalState?.budget?.max_budget_per_night
    ?? parsedIntent?.maxBudgetPerNight;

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

  const effKitchen = canonKitchen && canonKitchen.value
    ? (typeof canonKitchen.value === 'string' ? canonKitchen.value : "FULL_KITCHEN")
    : (travelIntent?.kitchen?.type && travelIntent.kitchen.type !== "NONE"
      ? travelIntent.kitchen.type
      : (canonicalState?.amenities?.kitchen || parsedIntent?.requiresKitchen ? "FULL_KITCHEN" : null));

  const effLaundry = canonLaundry && canonLaundry.value
    ? (typeof canonLaundry.value === 'string' ? canonLaundry.value : "IN_SUITE_WASHER_DRYER")
    : (travelIntent?.laundry?.type && travelIntent.laundry.type !== "NONE"
      ? travelIntent.laundry.type
      : (canonicalState?.amenities?.laundry || parsedIntent?.requiresLaundry ? "IN_SUITE_WASHER_DRYER" : null));

  const effPool = canonPool && canonPool.value
    ? true
    : Boolean(parsedIntent?.requiresPool);

  const effDates = canonDates?.value
    ? (typeof canonDates.value === 'string'
      ? canonDates.value
      : (canonDates.value.formatted || (canonDates.value.checkIn && canonDates.value.checkOut ? `${canonDates.value.checkIn} to ${canonDates.value.checkOut}` : null)))
    : (travelIntent?.dates?.checkInDate && travelIntent?.dates?.checkOutDate
      ? `${travelIntent.dates.checkInDate} to ${travelIntent.dates.checkOutDate}`
      : (parsedIntent?.dates || (parsedIntent?.checkInDate && parsedIntent?.checkOutDate ? `${parsedIntent.checkInDate} to ${parsedIntent.checkOutDate}` : null)));

  const isSearchAuthorized = Boolean(
    searchAuth?.isSearchAuthorized ||
    (effDestination && (effMaxBudget || effConnectingRequested || effAdults > 0))
  );

  const handleSendCorrection = (field: string) => {
    if (!correctionInput.trim() || !onSubmitCorrection) return;
    onSubmitCorrection(`Update ${field}: ${correctionInput.trim()}`);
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
              {/* Kitchen */}
              <div className="flex items-center justify-between pb-2 border-b border-gray-50">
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
                  {effKitchen && renderPriorityBadge(travelIntent?.kitchen?.priority || "MANDATORY")}
                  {renderCertaintyBadge(travelIntent?.kitchen?.certainty || (effKitchen ? "CONFIRMED" : undefined))}
                </div>
              </div>

              {/* Laundry */}
              <div className="flex items-center justify-between pb-2 border-b border-gray-50">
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
                  {effLaundry && renderPriorityBadge(travelIntent?.laundry?.priority || "MANDATORY")}
                  {renderCertaintyBadge(travelIntent?.laundry?.certainty || (effLaundry ? "CONFIRMED" : undefined))}
                </div>
              </div>

              {/* Connecting Rooms */}
              <div className="flex items-center justify-between pb-2 border-b border-gray-50">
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
                  {effConnectingRequested && renderCertaintyBadge("CONFIRMED")}
                </div>
              </div>

              {/* Pool */}
              {effPool && (
                <div className="flex items-center justify-between pb-2 border-b border-gray-50">
                  <div className="flex items-center gap-2">
                    <Waves className="w-3.5 h-3.5 text-gray-400" />
                    <span className="text-gray-600">Pool:</span>
                    <span className="font-semibold text-gray-900">
                      Swimming Pool Required
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {renderPriorityBadge(canonPool?.priority === "MUST_HAVE" ? "MANDATORY" : "PREFERRED")}
                    {renderCertaintyBadge("CONFIRMED")}
                  </div>
                </div>
              )}

              {/* Accessibility */}
              {travelIntent?.accessibility && (travelIntent.accessibility.accessibleRoom || travelIntent.accessibility.accessibleBathroom || travelIntent.accessibility.elevatorRequired) && (
                <div className="flex items-center justify-between pb-2 border-b border-gray-50">
                  <div className="flex items-center gap-2">
                    <Accessibility className="w-3.5 h-3.5 text-gray-400" />
                    <span className="text-gray-600">Accessibility:</span>
                    <span className="font-semibold text-gray-900">
                      {[
                        travelIntent.accessibility.accessibleRoom && "Accessible room",
                        travelIntent.accessibility.accessibleBathroom && "Roll-in shower",
                        travelIntent.accessibility.elevatorRequired && "Elevator access",
                      ]
                        .filter(Boolean)
                        .join(", ")}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {renderPriorityBadge(travelIntent.accessibility.priority)}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 5. Budget */}
          <div className="rounded-xl border border-gray-100 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
                  <DollarSign className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold uppercase tracking-wider text-gray-500">Budget Limit</span>
              </div>
              <div className="flex items-center gap-2">
                {effMaxBudget && renderPriorityBadge(effIsBudgetMandatory ? "MANDATORY" : "PREFERRED")}
                <button
                  onClick={() => setEditingField(editingField === "budget" ? null : "budget")}
                  className="text-gray-400 hover:text-gray-600"
                  aria-label="Edit budget"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <p className="text-xs text-gray-800">
              {effMaxBudget ? (
                <span className="font-semibold">
                  Max ${effMaxBudget} {travelIntent?.budget?.currency || "USD"} per night
                  <span className="text-gray-500 font-normal"> (Static rate; excludes taxes & resort fees)</span>
                </span>
              ) : (
                <span className="text-gray-400 italic">No budget limit set</span>
              )}
            </p>

            {editingField === "budget" && (
              <div className="mt-3 flex gap-2">
                <input
                  type="text"
                  placeholder="e.g., $350 per night"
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
