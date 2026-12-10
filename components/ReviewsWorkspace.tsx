"use client";

import React, { useState } from "react";
import { Star, PenSquare, History, Compass } from "lucide-react";
import { ReviewExploreView } from "./ReviewExploreView";
import { MyReviewsView } from "./MyReviewsView";
import { ReviewWizardModal } from "./ReviewWizardModal";
import type { HotelReviewRecord } from "@/lib/reviews/types";

export function ReviewsWorkspace() {
  const [subTab, setSubTab] = useState<"explore" | "write" | "mine">("explore");
  const [preselectedHotelId, setPreselectedHotelId] = useState<string | null>(null);
  const [draftToResume, setDraftToResume] = useState<HotelReviewRecord | null>(null);

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
              <Star className="w-6 h-6 text-amber-500 fill-amber-400" /> Traveler Reviews
            </h1>
            <p className="text-sm text-gray-500 mt-0.5">
              Verified stay experiences, accessibility observations, and family facility reports.
            </p>
          </div>
          <div className="flex items-center gap-1.5 bg-gray-100 p-1 rounded-2xl">
            <button
              type="button"
              onClick={() => setSubTab("explore")}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all ${
                subTab === "explore" ? "bg-white text-gray-900 shadow-xs" : "text-gray-600 hover:text-gray-900"
              }`}
            >
              <Compass className="w-3.5 h-3.5" /> Explore Reviews
            </button>
            <button
              type="button"
              onClick={() => {
                setDraftToResume(null);
                setSubTab("write");
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all ${
                subTab === "write" ? "bg-white text-gray-900 shadow-xs" : "text-gray-600 hover:text-gray-900"
              }`}
            >
              <PenSquare className="w-3.5 h-3.5" /> Write a Review
            </button>
            <button
              type="button"
              onClick={() => setSubTab("mine")}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all ${
                subTab === "mine" ? "bg-white text-gray-900 shadow-xs" : "text-gray-600 hover:text-gray-900"
              }`}
            >
              <History className="w-3.5 h-3.5" /> My Reviews
            </button>
          </div>
        </div>

        {subTab === "explore" && (
          <ReviewExploreView
            onStartWriteReview={(hotelId) => {
              setPreselectedHotelId(hotelId || null);
              setDraftToResume(null);
              setSubTab("write");
            }}
          />
        )}

        {subTab === "write" && (
          <ReviewWizardModal
            initialHotelId={preselectedHotelId}
            initialDraft={draftToResume}
            onCompleted={() => {
              setDraftToResume(null);
              setSubTab("mine");
            }}
            onCancel={() => setSubTab("explore")}
          />
        )}

        {subTab === "mine" && (
          <MyReviewsView
            onResumeDraft={(draft) => {
              setDraftToResume(draft);
              setSubTab("write");
            }}
            onStartNewReview={() => {
              setDraftToResume(null);
              setSubTab("write");
            }}
          />
        )}
      </div>
    </div>
  );
}
