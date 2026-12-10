"use client";

import React, { useState, useEffect } from "react";
import { Check, ChevronLeft, ChevronRight, Upload, ShieldCheck, AlertCircle, Save } from "lucide-react";
import {
  ACCESSIBILITY_OBSERVATION_FIELDS,
  FAMILY_AMENITY_OBSERVATION_FIELDS,
} from "@/lib/reviews/canonical-mapping";
import type {
  HotelReviewRecord,
  ObservationAnswer,
  ObservationDomain,
  ReviewMediaCategory,
  ReviewObservationDraft,
  TravelType,
} from "@/lib/reviews/types";

interface ReviewWizardModalProps {
  initialHotelId?: string | null;
  initialDraft?: HotelReviewRecord | null;
  onCompleted: () => void;
  onCancel: () => void;
}

const STEPS = [
  "Select Hotel",
  "Trip Info",
  "Overall Experience",
  "Accessibility",
  "Family Amenities",
  "Photos & Videos",
  "Review & Submit",
];

const ANSWER_OPTIONS: { value: ObservationAnswer; label: string }[] = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
  { value: "not_sure", label: "Not sure" },
  { value: "not_applicable", label: "N/A" },
  { value: "not_personally_checked", label: "Not checked" },
];

export function ReviewWizardModal({
  initialHotelId,
  initialDraft,
  onCompleted,
  onCancel,
}: ReviewWizardModalProps) {
  const [step, setStep] = useState(0);
  const [hotels, setHotels] = useState<Array<{ id: string; name: string; destination: string }>>([]);
  const [hotelSearch, setHotelSearch] = useState("");
  const [reviewId, setReviewId] = useState<string | undefined>(initialDraft?.id);

  const [hotelId, setHotelId] = useState<string>(initialDraft?.hotelId || initialHotelId || "");
  const [useSuggestion, setUseSuggestion] = useState(Boolean(initialDraft?.suggestedHotelName && !initialDraft?.hotelId));
  const [suggestedHotelName, setSuggestedHotelName] = useState(initialDraft?.suggestedHotelName || "");
  const [suggestedDestination, setSuggestedDestination] = useState(initialDraft?.suggestedDestination || "");

  const [travelType, setTravelType] = useState<TravelType>(initialDraft?.travelType || "Family");
  const [adultsCount, setAdultsCount] = useState<number>(initialDraft?.adultsCount || 2);
  const [childrenCount, setChildrenCount] = useState<number>(initialDraft?.childrenCount || 0);
  const [childrenAgeGroups, setChildrenAgeGroups] = useState<string>(
    (initialDraft?.childrenAgeGroups || []).join(", ")
  );
  const [checkInDate, setCheckInDate] = useState(initialDraft?.checkInDate || "");
  const [checkOutDate, setCheckOutDate] = useState(initialDraft?.checkOutDate || "");
  const [roomType, setRoomType] = useState(initialDraft?.roomType || "");
  const [bookingPlatform, setBookingPlatform] = useState(initialDraft?.bookingPlatform || "");

  const [overallRating, setOverallRating] = useState<number>(initialDraft?.overallRating || 5);
  const [cleanlinessRating, setCleanlinessRating] = useState<number | "">(initialDraft?.cleanlinessRating || "");
  const [comfortRating, setComfortRating] = useState<number | "">(initialDraft?.comfortRating || "");
  const [staffRating, setStaffRating] = useState<number | "">(initialDraft?.staffRating || "");
  const [valueRating, setValueRating] = useState<number | "">(initialDraft?.valueRating || "");
  const [locationRating, setLocationRating] = useState<number | "">(initialDraft?.locationRating || "");
  const [likedText, setLikedText] = useState(initialDraft?.likedText || "");
  const [improvementText, setImprovementText] = useState(initialDraft?.improvementText || "");
  const [wouldRecommend, setWouldRecommend] = useState<boolean>(initialDraft?.wouldRecommend ?? true);

  const [observations, setObservations] = useState<Record<string, ReviewObservationDraft>>(() => {
    const map: Record<string, ReviewObservationDraft> = {};
    for (const o of initialDraft?.observations || []) {
      map[`${o.domain}:${o.attributeKey}`] = {
        domain: o.domain,
        attributeKey: o.attributeKey,
        answer: o.answer,
        comment: o.comment || "",
      };
    }
    return map;
  });

  const [mediaCategory, setMediaCategory] = useState<ReviewMediaCategory>("hotel");
  const [uploadedMedia, setUploadedMedia] = useState<Array<{ id: string; originalFilename: string; category: string; signedUrl?: string | null }>>(
    initialDraft?.media || []
  );
  const [isUploading, setIsUploading] = useState(false);

  const [confirmedOwnExperience, setConfirmedOwnExperience] = useState(false);
  const [consentPublicReview, setConsentPublicReview] = useState(true);
  const [consentPublicMedia, setConsentPublicMedia] = useState(true);
  const [acceptedGuidelines, setAcceptedGuidelines] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autosaveStatus, setAutosaveStatus] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      const q = hotelSearch.trim();
      const url = q
        ? `/api/reviews/hotels?q=${encodeURIComponent(q)}&limit=100`
        : "/api/reviews/hotels?limit=100";
      fetch(url)
        .then((r) => r.json())
        .then((d) => {
          if (active && d?.success && Array.isArray(d.hotels)) {
            setHotels(d.hotels.map((h: any) => ({ id: h.id, name: h.name, destination: h.destination })));
          }
        })
        .catch(() => {});
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [hotelSearch]);

  // Local autosave recovery
  useEffect(() => {
    try {
      const snapshot = {
        hotelId,
        suggestedHotelName,
        travelType,
        adultsCount,
        childrenCount,
        checkInDate,
        checkOutDate,
        overallRating,
        likedText,
        improvementText,
      };
      localStorage.setItem("happytraveler_review_draft_autosave", JSON.stringify(snapshot));
    } catch {}
  }, [hotelId, suggestedHotelName, travelType, adultsCount, childrenCount, checkInDate, checkOutDate, overallRating, likedText, improvementText]);

  const setObs = (domain: ObservationDomain, attributeKey: string, answer: ObservationAnswer, comment?: string) => {
    const key = `${domain}:${attributeKey}`;
    setObservations((prev) => ({
      ...prev,
      [key]: {
        domain,
        attributeKey,
        answer,
        comment: comment !== undefined ? comment : (prev[key]?.comment || ""),
      },
    }));
  };

  const buildPayload = (submitMode: "draft" | "submit") => ({
    reviewId,
    hotelId: useSuggestion ? null : (hotelId || null),
    suggestedHotelName: useSuggestion ? suggestedHotelName : null,
    suggestedDestination: useSuggestion ? suggestedDestination : null,
    travelType,
    adultsCount,
    childrenCount,
    childrenAgeGroups: childrenAgeGroups.split(",").map((s) => s.trim()).filter(Boolean),
    checkInDate: checkInDate || new Date(Date.now() - 86400000 * 3).toISOString().slice(0, 10),
    checkOutDate: checkOutDate || new Date(Date.now() - 86400000).toISOString().slice(0, 10),
    roomType: roomType || null,
    bookingPlatform: bookingPlatform || null,
    overallRating,
    cleanlinessRating: cleanlinessRating === "" ? null : cleanlinessRating,
    comfortRating: comfortRating === "" ? null : comfortRating,
    staffRating: staffRating === "" ? null : staffRating,
    valueRating: valueRating === "" ? null : valueRating,
    locationRating: locationRating === "" ? null : locationRating,
    likedText: likedText || (submitMode === "draft" ? "Draft in progress" : ""),
    improvementText: improvementText || null,
    wouldRecommend,
    observations: Object.values(observations),
    consents: {
      confirmedOwnExperience,
      consentPublicReview,
      consentPublicMedia,
      acceptedGuidelines,
    },
    submitMode,
  });

  const handleSaveDraft = async (): Promise<string | null> => {
    setError(null);
    try {
      const res = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildPayload("draft")),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || "Could not save draft.");
        return null;
      }
      setReviewId(data.reviewId);
      setAutosaveStatus("Draft saved");
      return data.reviewId;
    } catch {
      setError("Network error saving draft.");
      return null;
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setIsUploading(true);
    try {
      const targetId = reviewId || (await handleSaveDraft());
      if (!targetId) {
        setIsUploading(false);
        return;
      }
      const fd = new FormData();
      fd.append("file", file);
      fd.append("reviewId", targetId);
      fd.append("category", mediaCategory);
      const res = await fetch("/api/reviews/media", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || "Upload rejected.");
      } else if (data.media) {
        setUploadedMedia((prev) => [...prev, data.media]);
      }
    } catch {
      setError("Upload failed. Please try again.");
    } finally {
      setIsUploading(false);
      e.target.value = "";
    }
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildPayload("submit")),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || "Review submission failed.");
        return;
      }
      try { localStorage.removeItem("happytraveler_review_draft_autosave"); } catch {}
      onCompleted();
    } catch {
      setError("Network error submitting review.");
    } finally {
      setSubmitting(false);
    }
  };

  const selectedHotelObj = hotels.find((h) => h.id === hotelId);
  const filteredHotels = hotels.filter((h) => {
    if (!hotelSearch.trim()) return true;
    const q = hotelSearch.toLowerCase();
    return h.name.toLowerCase().includes(q) || h.destination.toLowerCase().includes(q) || h.id.toLowerCase().includes(q);
  });

  return (
    <div className="bg-white rounded-3xl border border-gray-100 shadow-sm p-6 space-y-6">
      {/* Stepper Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-4">
        <div>
          <h2 className="text-lg font-bold text-gray-900">Write a Structured Hotel Review</h2>
          <p className="text-xs text-gray-500">Step {step + 1} of {STEPS.length}: {STEPS[step]}</p>
        </div>
        <div className="flex items-center gap-2">
          {autosaveStatus && <span className="text-xs text-emerald-700 font-medium">{autosaveStatus}</span>}
          <button
            type="button"
            onClick={handleSaveDraft}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50"
          >
            <Save className="w-3.5 h-3.5" /> Save Draft
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold text-gray-500 hover:bg-gray-100"
          >
            Cancel
          </button>
        </div>
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {STEPS.map((label, idx) => (
          <button
            key={label}
            type="button"
            onClick={() => setStep(idx)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
              idx === step
                ? "bg-[#4B5F9B] text-white"
                : idx < step
                  ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                  : "bg-gray-50 text-gray-500"
            }`}
          >
            {idx < step ? <Check className="w-3 h-3 inline mr-1" /> : null}
            {idx + 1}. {label}
          </button>
        ))}
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {/* Step 1: Select Hotel */}
      {step === 0 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <label className="text-sm font-semibold text-gray-800">Select an existing HappyTraveler hotel</label>
            <button
              type="button"
              onClick={() => setUseSuggestion((v) => !v)}
              className="text-xs font-semibold text-[#4B5F9B] hover:underline"
            >
              {useSuggestion ? "Select from existing catalog instead" : "Can't find your hotel? Suggest a property"}
            </button>
          </div>
          {!useSuggestion ? (
            <div className="space-y-3">
              <input
                type="text"
                value={hotelSearch}
                onChange={(e) => setHotelSearch(e.target.value)}
                placeholder="Search by hotel name, city, or Hotel ID..."
                className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl"
              />
              <div className="max-h-64 overflow-y-auto divide-y divide-gray-100 border border-gray-200 rounded-2xl">
                {filteredHotels.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => setHotelId(h.id)}
                    className={`w-full text-left px-4 py-3 flex items-center justify-between hover:bg-gray-50 ${
                      hotelId === h.id ? "bg-[#eef2ff]" : ""
                    }`}
                  >
                    <div>
                      <div className="text-sm font-semibold text-gray-900">{h.name}</div>
                      <div className="text-xs text-gray-500">{h.destination} · ID: {h.id}</div>
                    </div>
                    {hotelId === h.id && <Check className="w-4 h-4 text-[#4B5F9B]" />}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-2xl bg-amber-50/60 border border-amber-200">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Suggested Hotel Name *</label>
                <input
                  type="text"
                  value={suggestedHotelName}
                  onChange={(e) => setSuggestedHotelName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">City / Destination *</label>
                <input
                  type="text"
                  value={suggestedDestination}
                  onChange={(e) => setSuggestedDestination(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Step 2: Trip Information */}
      {step === 1 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Travel Type</label>
            <select value={travelType} onChange={(e) => setTravelType(e.target.value as TravelType)} className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl">
              {["Family", "Couple", "Solo", "Business", "Other"].map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Adults</label>
              <input type="number" min={1} max={20} value={adultsCount} onChange={(e) => setAdultsCount(Number(e.target.value))} className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Children</label>
              <input type="number" min={0} max={20} value={childrenCount} onChange={(e) => setChildrenCount(Number(e.target.value))} className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Check-in Date *</label>
            <input type="date" value={checkInDate} onChange={(e) => setCheckInDate(e.target.value)} className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Check-out Date *</label>
            <input type="date" value={checkOutDate} onChange={(e) => setCheckOutDate(e.target.value)} className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Children Age Groups (optional)</label>
            <input type="text" value={childrenAgeGroups} onChange={(e) => setChildrenAgeGroups(e.target.value)} placeholder="e.g. infant, 4-7" className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Room Type / Booking Platform (optional)</label>
            <div className="grid grid-cols-2 gap-2">
              <input type="text" value={roomType} onChange={(e) => setRoomType(e.target.value)} placeholder="Room type" className="px-3 py-2 text-sm border border-gray-200 rounded-xl" />
              <input type="text" value={bookingPlatform} onChange={(e) => setBookingPlatform(e.target.value)} placeholder="Platform" className="px-3 py-2 text-sm border border-gray-200 rounded-xl" />
            </div>
          </div>
        </div>
      )}

      {/* Step 3: Overall Experience */}
      {step === 2 && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {[
              { label: "Overall Rating *", val: overallRating, set: setOverallRating, req: true },
              { label: "Cleanliness", val: cleanlinessRating, set: setCleanlinessRating },
              { label: "Comfort", val: comfortRating, set: setComfortRating },
              { label: "Staff & Service", val: staffRating, set: setStaffRating },
              { label: "Value for Money", val: valueRating, set: setValueRating },
              { label: "Location", val: locationRating, set: setLocationRating },
            ].map((item) => (
              <div key={item.label}>
                <label className="block text-xs font-semibold text-gray-700 mb-1">{item.label}</label>
                <select
                  value={item.val}
                  onChange={(e) => (item.set as any)(e.target.value === "" ? "" : Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl"
                >
                  {!item.req && <option value="">Skip</option>}
                  {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} / 5</option>)}
                </select>
              </div>
            ))}
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">What did you like? *</label>
            <textarea rows={3} value={likedText} onChange={(e) => setLikedText(e.target.value)} placeholder="Share specific details about your room, service, accessibility, or family experience..." className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">What could be improved?</label>
            <textarea rows={2} value={improvementText} onChange={(e) => setImprovementText(e.target.value)} placeholder="Optional constructive feedback..." className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl" />
          </div>
          <label className="inline-flex items-center gap-2 text-sm text-gray-800">
            <input type="checkbox" checked={wouldRecommend} onChange={(e) => setWouldRecommend(e.target.checked)} className="rounded" />
            I would recommend this hotel to similar travelers
          </label>
        </div>
      )}

      {/* Step 4: Accessibility Experience */}
      {step === 3 && (
        <div className="space-y-3">
          <p className="text-xs text-gray-500">
            Each accessibility feature is evaluated independently—never inferred from another feature.
          </p>
          {ACCESSIBILITY_OBSERVATION_FIELDS.map((field) => {
            const cur = observations[`accessibility:${field.attributeKey}`];
            return (
              <div key={field.attributeKey} className="p-3.5 rounded-2xl border border-gray-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-gray-900">{field.label}</div>
                    <div className="text-xs text-gray-500">{field.description}</div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {ANSWER_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setObs("accessibility", field.attributeKey, opt.value)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                          cur?.answer === opt.value
                            ? "bg-[#4B5F9B] text-white border-[#4B5F9B]"
                            : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                {cur && (
                  <input
                    type="text"
                    value={cur.comment || ""}
                    onChange={(e) => setObs("accessibility", field.attributeKey, cur.answer, e.target.value)}
                    placeholder="Optional observation note or obstacles encountered..."
                    className="w-full px-3 py-1.5 text-xs border border-gray-200 rounded-lg"
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Step 5: Family Facilities & Amenities */}
      {step === 4 && (
        <div className="space-y-3">
          {FAMILY_AMENITY_OBSERVATION_FIELDS.map((field) => {
            const cur = observations[`family_amenity:${field.attributeKey}`];
            return (
              <div key={field.attributeKey} className="p-3.5 rounded-2xl border border-gray-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-gray-900">{field.label}</div>
                    <div className="text-xs text-gray-500">{field.description}</div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {ANSWER_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setObs("family_amenity", field.attributeKey, opt.value)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                          cur?.answer === opt.value
                            ? "bg-[#4B5F9B] text-white border-[#4B5F9B]"
                            : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                {cur && (
                  <input
                    type="text"
                    value={cur.comment || ""}
                    onChange={(e) => setObs("family_amenity", field.attributeKey, cur.answer, e.target.value)}
                    placeholder="Optional details (e.g. full kitchen vs kitchenette, kids club ages)..."
                    className="w-full px-3 py-1.5 text-xs border border-gray-200 rounded-lg"
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Step 6: Photos & Videos */}
      {step === 5 && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl border border-dashed border-gray-300 bg-gray-50/70 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={mediaCategory}
                onChange={(e) => setMediaCategory(e.target.value as ReviewMediaCategory)}
                className="px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white"
              >
                <option value="hotel">Hotel Photos</option>
                <option value="room">Room Photos</option>
                <option value="bathroom">Bathroom Photos</option>
                <option value="accessibility">Accessibility Photos</option>
                <option value="facility">Facility Photos</option>
                <option value="video">Short Video (MP4/MOV)</option>
              </select>
              <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#4B5F9B] text-white text-sm font-semibold cursor-pointer hover:bg-[#3c4d7f]">
                <Upload className="w-4 h-4" />
                {isUploading ? "Uploading..." : "Upload Photo / Video"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime"
                  onChange={handleFileUpload}
                  disabled={isUploading}
                  className="hidden"
                />
              </label>
            </div>
            <p className="text-xs text-gray-500">
              JPEG, PNG, WebP (up to 10 MB) or MP4/MOV (up to 50 MB). Stored securely in private storage until approved by moderation.
            </p>
          </div>
          {uploadedMedia.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {uploadedMedia.map((m) => (
                <div key={m.id} className="p-2 rounded-xl border border-gray-200 bg-white space-y-1">
                  {m.signedUrl ? (
                    <img src={m.signedUrl} alt={m.originalFilename} className="w-full h-24 object-cover rounded-lg" />
                  ) : (
                    <div className="w-full h-24 rounded-lg bg-gray-100 flex items-center justify-center text-xs text-gray-500">{m.category}</div>
                  )}
                  <div className="text-[11px] font-medium text-gray-700 truncate">{m.originalFilename}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Step 7: Review & Submit */}
      {step === 6 && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200 space-y-2 text-sm">
            <div><span className="font-semibold">Hotel:</span> {selectedHotelObj ? `${selectedHotelObj.name} (${selectedHotelObj.destination})` : suggestedHotelName || "Not selected"}</div>
            <div><span className="font-semibold">Stay:</span> {travelType} · {adultsCount} adults, {childrenCount} children ({checkInDate || "dates unset"} → {checkOutDate || "unset"})</div>
            <div><span className="font-semibold">Rating:</span> {overallRating}/5 · Would recommend: {wouldRecommend ? "Yes" : "No"}</div>
            <div><span className="font-semibold">Observations logged:</span> {Object.keys(observations).length} canonical items · Media uploaded: {uploadedMedia.length}</div>
          </div>

          <div className="space-y-2.5 p-4 rounded-2xl border border-gray-200">
            <label className="flex items-start gap-2 text-xs text-gray-800">
              <input type="checkbox" checked={confirmedOwnExperience} onChange={(e) => setConfirmedOwnExperience(e.target.checked)} className="mt-0.5" />
              <span>I confirm this review reflects my own genuine firsthand stay experience. *</span>
            </label>
            <label className="flex items-start gap-2 text-xs text-gray-800">
              <input type="checkbox" checked={consentPublicReview} onChange={(e) => setConsentPublicReview(e.target.checked)} className="mt-0.5" />
              <span>I consent to publishing my review text and trip context publicly after moderation.</span>
            </label>
            <label className="flex items-start gap-2 text-xs text-gray-800">
              <input type="checkbox" checked={consentPublicMedia} onChange={(e) => setConsentPublicMedia(e.target.checked)} className="mt-0.5" />
              <span>I separately consent to publishing my uploaded photos/videos after moderation approval.</span>
            </label>
            <label className="flex items-start gap-2 text-xs text-gray-800">
              <input type="checkbox" checked={acceptedGuidelines} onChange={(e) => setAcceptedGuidelines(e.target.checked)} className="mt-0.5" />
              <span>I accept the HappyTraveler Review Guidelines and privacy policy. *</span>
            </label>
          </div>
        </div>
      )}

      {/* Footer Navigation */}
      <div className="flex items-center justify-between pt-4 border-t border-gray-100">
        <button
          type="button"
          onClick={() => setStep((s) => Math.max(0, s - 1))}
          disabled={step === 0}
          className="inline-flex items-center gap-1 px-4 py-2 rounded-xl border border-gray-200 text-sm font-semibold text-gray-700 disabled:opacity-40"
        >
          <ChevronLeft className="w-4 h-4" /> Back
        </button>
        {step < STEPS.length - 1 ? (
          <button
            type="button"
            onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
            className="inline-flex items-center gap-1 px-5 py-2 rounded-xl bg-[#4B5F9B] text-white text-sm font-semibold hover:bg-[#3c4d7f]"
          >
            Next <ChevronRight className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            disabled={submitting}
            onClick={handleSubmit}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50"
          >
            <ShieldCheck className="w-4 h-4" />
            {submitting ? "Submitting..." : "Submit Review"}
          </button>
        )}
      </div>
    </div>
  );
}
