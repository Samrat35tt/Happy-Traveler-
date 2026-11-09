"use client";

import React, { useState } from "react";
import { X, MessageSquare, AlertCircle, CheckCircle2, ShieldCheck } from "lucide-react";
import { FeedbackCategory } from "@/lib/intelligence/types";

export interface FeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
  hotelId?: string | null;
  hotelName?: string | null;
  recommendationRequestId?: string | null;
  onSubmitted?: () => void;
}

const CATEGORY_LABELS: { value: FeedbackCategory; label: string }[] = [
  { value: "INCORRECT_HOTEL_INFORMATION", label: "Incorrect Hotel Fact / Feature" },
  { value: "OUTDATED_HOTEL_INFORMATION", label: "Outdated Information / Policy" },
  { value: "MISSING_AMENITY", label: "Missing Amenity (e.g. Kitchen, Cribs)" },
  { value: "INCORRECT_FAMILY_SUITABILITY", label: "Incorrect Family Suitability / Capacity" },
  { value: "PRICE_INFORMATION_ISSUE", label: "Price Discrepancy" },
  { value: "DESTINATION_MISMATCH", label: "Destination / Location Mismatch" },
  { value: "REQUIREMENT_MISUNDERSTOOD", label: "Travel Requirement Misunderstood" },
  { value: "IRRELEVANT_RECOMMENDATION", label: "Recommendation Not Relevant" },
  { value: "SEARCH_EXPERIENCE_ISSUE", label: "Search Interface / UX Issue" },
  { value: "OTHER", label: "Other Feedback" },
];

export function FeedbackModal({
  isOpen,
  onClose,
  hotelId,
  hotelName,
  recommendationRequestId,
  onSubmitted,
}: FeedbackModalProps) {
  const [category, setCategory] = useState<FeedbackCategory>("INCORRECT_HOTEL_INFORMATION");
  const [comment, setComment] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!comment.trim()) {
      setErrorMessage("Please enter a short explanation of the issue.");
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          comment: comment.trim(),
          hotelId,
          hotelName,
          recommendationRequestId,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMessage(data.error || "Failed to submit feedback.");
      } else {
        setSuccessMessage("Thank you! Your report has been submitted to our team for investigation.");
        setTimeout(() => {
          setSuccessMessage(null);
          setComment("");
          onClose();
          if (onSubmitted) onSubmitted();
        }, 2000);
      }
    } catch (err: any) {
      setErrorMessage("Network error submitting feedback. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in duration-200"
    >
      <div
        className="bg-white rounded-3xl max-w-lg w-full shadow-2xl border border-gray-100 overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-5 border-b border-gray-100 flex items-center justify-between bg-gray-50/70">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <MessageSquare className="w-4 h-4" />
            </div>
            <div>
              <h3 id="feedback-dialog-title" className="text-sm font-bold text-gray-900">
                Report Issue or Provide Feedback
              </h3>
              {hotelName && (
                <p className="text-[11px] text-gray-500 line-clamp-1">
                  Regarding: <strong>{hotelName}</strong>
                </p>
              )}
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close feedback modal"
            className="w-8 h-8 rounded-full bg-white border border-gray-200 hover:bg-gray-100 flex items-center justify-center text-gray-500 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content / Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {successMessage ? (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>{successMessage}</span>
            </div>
          ) : (
            <>
              {errorMessage && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {/* Feedback Category */}
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                  Issue Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as FeedbackCategory)}
                  className="w-full text-xs rounded-xl border border-gray-200 p-2.5 bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#4B5F9B]/40"
                >
                  {CATEGORY_LABELS.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Description */}
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                  Details & Supporting Context
                </label>
                <textarea
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  rows={4}
                  required
                  aria-required="true"
                  placeholder="Describe the discrepancy or experience issue with specific details..."
                  className="w-full text-xs rounded-xl border border-gray-200 p-3 bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#4B5F9B]/40 resize-none"
                />
              </div>

              {/* Data Integrity Notice */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-[11px] text-slate-600 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                <span>
                  <strong>Editorial Investigation Policy:</strong> User reports are tracked as investigative evidence. Hotel records and eligibility rules are verified through primary sources and never modified automatically.
                </span>
              </div>

              {/* Action Buttons */}
              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 rounded-xl bg-[#4B5F9B] hover:bg-[#3d4e80] text-xs font-semibold text-white transition-colors shadow-xs disabled:opacity-50"
                >
                  {isSubmitting ? "Submitting..." : "Submit Report"}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
