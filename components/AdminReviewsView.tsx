"use client";

import React, { useState, useEffect, useCallback } from "react";
import { ShieldCheck, CheckCircle2, XCircle, Flag, RefreshCw, MessageSquare } from "lucide-react";

interface AdminReviewsViewProps {
  onShowToast?: (msg: string) => void;
}

export function AdminReviewsView({ onShowToast }: AdminReviewsViewProps) {
  const [reviews, setReviews] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [selected, setSelected] = useState<any | null>(null);
  const [rationale, setRationale] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/reviews?status=${encodeURIComponent(statusFilter)}`);
      const data = await res.json();
      if (res.ok && data.success) {
        setReviews(data.reviews || []);
        if (selected) {
          const updated = (data.reviews || []).find((r: any) => r.id === selected.id);
          if (updated) setSelected(updated);
        }
      }
    } catch {}
    setLoading(false);
  }, [statusFilter, selected]);

  useEffect(() => {
    loadQueue();
  }, [statusFilter]);

  const moderate = async (
    action: "PUBLISH" | "APPROVE" | "REJECT" | "FLAG" | "REQUEST_EVIDENCE" | "RETRY_SYNC",
    extra?: { observationDecisions?: any[]; mediaDecisions?: any[]; syncVerifiedObservations?: boolean }
  ) => {
    if (!selected) return;
    if (!rationale.trim()) {
      onShowToast?.("Please provide a moderation rationale.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/reviews/${selected.id}/moderate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          rationale: rationale.trim(),
          ...extra,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        onShowToast?.(`Review updated (${data.status}).`);
        setRationale("");
        await loadQueue();
      } else {
        onShowToast?.(data.error || "Moderation action failed.");
      }
    } finally {
      setSaving(false);
    }
  };

  const verifyObservation = async (obsId: string, status: "verified" | "disputed" | "rejected") => {
    await moderate("PUBLISH", {
      observationDecisions: [{ observationId: obsId, status }],
      syncVerifiedObservations: status === "verified",
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-gray-900">Reviews & Field-Level Verification</h2>
          <p className="text-xs text-gray-500">
            Moderate traveler reviews, inspect private media via signed URLs, and promote only verified observations to hotel evidence.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white"
          >
            {["ALL", "pending_review", "approved", "published", "flagged", "rejected", "draft"].map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={loadQueue}
            className="p-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-50"
            aria-label="Refresh reviews queue"
          >
            <RefreshCw className="w-4 h-4 text-gray-600" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white rounded-3xl border border-gray-100 p-4 space-y-2 max-h-[700px] overflow-y-auto">
          {loading ? (
            <div className="text-xs text-gray-500 py-8 text-center">Loading moderation queue...</div>
          ) : reviews.length === 0 ? (
            <div className="text-xs text-gray-500 py-8 text-center">No reviews match this filter.</div>
          ) : (
            reviews.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelected(r)}
                className={`w-full text-left p-3.5 rounded-2xl border transition-colors ${
                  selected?.id === r.id ? "border-[#4B5F9B] bg-[#eef2ff]" : "border-gray-100 hover:bg-gray-50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-gray-900 truncate">{r.hotelName || "Suggested Hotel"}</span>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-700">{r.status}</span>
                </div>
                <div className="text-xs text-gray-500 mt-1">
                  {r.reviewerName} · {r.overallRating}/5 · {r.observations?.length || 0} observations
                </div>
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-2 bg-white rounded-3xl border border-gray-100 p-6 space-y-5">
          {!selected ? (
            <div className="text-sm text-gray-500 py-16 text-center">Select a review from the queue to inspect observations, media, and moderation history.</div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-100 pb-4">
                <div>
                  <h3 className="text-lg font-bold text-gray-900">{selected.hotelName}</h3>
                  <p className="text-xs text-gray-500">
                    Reviewer: {selected.reviewerName} · Stay: {selected.checkInDate} → {selected.checkOutDate} · Sync: {selected.syncStatus}
                  </p>
                </div>
                <span className="px-3 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-800">{selected.status}</span>
              </div>

              <div className="text-sm text-gray-700 space-y-1 bg-gray-50 p-4 rounded-2xl">
                <p><strong>Liked:</strong> {selected.likedText}</p>
                {selected.improvementText && <p><strong>Improvement:</strong> {selected.improvementText}</p>}
              </div>

              {/* Side-by-side Observation Verification vs Existing Hotel Snapshot */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500">Field-Level Observations vs. Existing Hotel Record</h4>
                {(selected.observations || []).map((o: any) => (
                  <div key={o.id} className="p-3 rounded-2xl border border-gray-200 flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs">
                      <div className="font-semibold text-gray-900">{o.attributeKey} ({o.domain}): <span className="text-[#4B5F9B]">{o.answer}</span></div>
                      {o.comment && <div className="text-gray-500">{o.comment}</div>}
                      <div className="text-gray-400">Status: {o.verificationStatus}</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => verifyObservation(o.id, "verified")}
                        className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-semibold hover:bg-emerald-100"
                      >
                        Verify & Sync
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => verifyObservation(o.id, "disputed")}
                        className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-xs font-semibold hover:bg-amber-100"
                      >
                        Dispute
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => verifyObservation(o.id, "rejected")}
                        className="px-2.5 py-1 rounded-lg bg-red-50 text-red-700 border border-red-200 text-xs font-semibold hover:bg-red-100"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Signed Media Viewer */}
              {(selected.media || []).length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500">Submitted Media (Private Signed URLs)</h4>
                  <div className="flex flex-wrap gap-3">
                    {selected.media.map((m: any) => (
                      <div key={m.id} className="p-2 rounded-xl border border-gray-200 w-36 space-y-1">
                        {m.signedUrl && m.mimeType.startsWith("image/") ? (
                          <img src={m.signedUrl} alt={m.originalFilename} className="w-full h-24 object-cover rounded-lg" />
                        ) : (
                          <div className="h-24 bg-gray-100 rounded-lg flex items-center justify-center text-xs text-gray-500">{m.category}</div>
                        )}
                        <div className="text-[11px] truncate text-gray-600">{m.moderationStatus}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Moderation Rationale & Actions */}
              <div className="space-y-3 pt-2 border-t border-gray-100">
                <input
                  type="text"
                  value={rationale}
                  onChange={(e) => setRationale(e.target.value)}
                  placeholder="Required moderation rationale (e.g., Verified stay & bathroom photos)..."
                  className="w-full px-3.5 py-2 text-sm border border-gray-200 rounded-xl"
                />
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={saving} onClick={() => moderate("PUBLISH", { syncVerifiedObservations: true })} className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700">
                    <ShieldCheck className="w-3.5 h-3.5" /> Publish Review
                  </button>
                  <button type="button" disabled={saving} onClick={() => moderate("APPROVE")} className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-[#4B5F9B] text-white text-xs font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                  </button>
                  <button type="button" disabled={saving} onClick={() => moderate("FLAG")} className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-amber-500 text-white text-xs font-semibold">
                    <Flag className="w-3.5 h-3.5" /> Flag
                  </button>
                  <button type="button" disabled={saving} onClick={() => moderate("REQUEST_EVIDENCE")} className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl border border-gray-200 text-gray-700 text-xs font-semibold">
                    <MessageSquare className="w-3.5 h-3.5" /> Request Evidence
                  </button>
                  <button type="button" disabled={saving} onClick={() => moderate("REJECT")} className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold">
                    <XCircle className="w-3.5 h-3.5" /> Reject
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
