"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Clock, CheckCircle2, AlertTriangle, Edit3, Trash2, Star } from "lucide-react";
import type { HotelReviewRecord } from "@/lib/reviews/types";

interface MyReviewsViewProps {
  onResumeDraft: (review: HotelReviewRecord) => void;
  onStartNewReview: () => void;
}

const STATUS_BADGES: Record<string, string> = {
  draft: "bg-gray-100 text-gray-700 border-gray-200",
  submitted: "bg-blue-50 text-blue-700 border-blue-200",
  pending_review: "bg-amber-50 text-amber-800 border-amber-200",
  approved: "bg-teal-50 text-teal-800 border-teal-200",
  published: "bg-emerald-50 text-emerald-800 border-emerald-200",
  rejected: "bg-red-50 text-red-700 border-red-200",
  flagged: "bg-orange-50 text-orange-800 border-orange-200",
  withdrawn: "bg-gray-100 text-gray-500 border-gray-200",
};

export function MyReviewsView({ onResumeDraft, onStartNewReview }: MyReviewsViewProps) {
  const [reviews, setReviews] = useState<HotelReviewRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMine = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/reviews?scope=mine");
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || "Unable to load your review history.");
      } else {
        setReviews(data.reviews || []);
      }
    } catch {
      setError("Network error loading your reviews.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMine();
  }, [loadMine]);

  const handleWithdraw = async (reviewId: string) => {
    try {
      const res = await fetch(`/api/reviews/${reviewId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "withdraw" }),
      });
      if (res.ok) {
        await loadMine();
      }
    } catch {}
  };

  if (loading) {
    return <div className="py-12 text-center text-sm text-gray-500">Loading your review history...</div>;
  }

  if (error) {
    return <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>;
  }

  if (reviews.length === 0) {
    return (
      <div className="bg-white rounded-3xl border border-gray-100 p-10 text-center space-y-3">
        <Clock className="w-10 h-10 text-[#4B5F9B] mx-auto" />
        <h3 className="text-base font-bold text-gray-900">You haven&apos;t submitted any reviews yet</h3>
        <p className="text-sm text-gray-500 max-w-md mx-auto">
          Help fellow families and accessible-travel guests by documenting your real stay experiences.
        </p>
        <button
          type="button"
          onClick={onStartNewReview}
          className="px-5 py-2.5 bg-[#4B5F9B] text-white text-sm font-semibold rounded-xl hover:bg-[#3c4d7f]"
        >
          Write Your First Review
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {reviews.map((rev) => (
        <div key={rev.id} className="bg-white rounded-3xl border border-gray-100 p-5 shadow-xs space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-base font-bold text-gray-900">{rev.hotelName || rev.suggestedHotelName || "Draft Hotel"}</h4>
                <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${STATUS_BADGES[rev.status] || STATUS_BADGES.draft}`}>
                  {rev.status.replace(/_/g, " ")}
                </span>
              </div>
              <p className="text-xs text-gray-500 mt-1">
                Stay: {rev.checkInDate} to {rev.checkOutDate} · {rev.travelType}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" /> {rev.overallRating}/5
              </span>
              {rev.status === "draft" && (
                <button
                  type="button"
                  onClick={() => onResumeDraft(rev)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#4B5F9B] text-white text-xs font-semibold hover:bg-[#3c4d7f]"
                >
                  <Edit3 className="w-3.5 h-3.5" /> Resume Draft
                </button>
              )}
              {rev.status !== "withdrawn" && rev.status !== "rejected" && (
                <button
                  type="button"
                  onClick={() => handleWithdraw(rev.id)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-gray-200 text-gray-600 text-xs font-semibold hover:bg-gray-50"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Withdraw
                </button>
              )}
            </div>
          </div>

          <p className="text-sm text-gray-700">{rev.likedText}</p>
          {rev.observations && rev.observations.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {rev.observations.map((o) => (
                <span
                  key={o.id}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border ${
                    o.verificationStatus === "verified"
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : "bg-gray-50 text-gray-600 border-gray-200"
                  }`}
                >
                  {o.verificationStatus === "verified" ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3 text-amber-500" />}
                  {o.attributeKey.replace(/_/g, " ")}: {o.answer} ({o.verificationStatus})
                </span>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
