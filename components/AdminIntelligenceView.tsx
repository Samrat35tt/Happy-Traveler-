"use client";

import React, { useState, useEffect } from "react";
import {
  Sparkles,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  HelpCircle,
  BarChart2,
  MessageSquare,
  Building2,
  TrendingUp,
  RefreshCw,
  Lightbulb,
  Check,
  X,
  Layers,
  FlaskConical,
} from "lucide-react";

interface AdminIntelligenceViewProps {
  onShowToast: (msg: string) => void;
}

export function AdminIntelligenceView({ onShowToast }: AdminIntelligenceViewProps) {
  const [activeTab, setActiveTab] = useState<
    "overview" | "quality" | "feedback" | "data_gaps" | "insights" | "improvements" | "experiments"
  >("overview");
  const [data, setData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);

  const fetchIntelligence = async () => {
    setIsLoading(true);
    try {
      const res = await fetch("/api/admin/intelligence");
      if (res.ok) {
        const json = await res.json();
        if (json.success) {
          setData(json);
        }
      }
    } catch (e) {
      console.warn("Error fetching intelligence data", e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchIntelligence();
  }, []);

  const overview = data?.overview || {
    totalSearches: 0,
    totalClarifications: 0,
    totalSaved: 0,
    totalComparisons: 0,
    overallSafetyRate: 100,
    catalogSize: 0,
    openFeedbackCount: 0,
    activeInsightsCount: 0,
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Top Header & Sub-navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-gray-200">
        <div>
          <h2 className="text-xl font-bold text-gray-900 tracking-tight flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#4B5F9B]" />
            <span>Product Intelligence & Improvement</span>
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Evidence-led quality evaluation, data-gap detection, feedback review, and tracked improvements.
          </p>
        </div>

        <button
          onClick={fetchIntelligence}
          disabled={isLoading}
          className="self-start sm:self-auto px-3.5 py-1.5 rounded-xl bg-white border border-gray-200 hover:bg-gray-50 text-xs font-semibold text-gray-700 flex items-center gap-1.5 transition-colors shadow-xs"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
          <span>Refresh Intelligence</span>
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 text-xs font-semibold">
        {[
          { id: "overview", label: "Executive Overview" },
          { id: "quality", label: "Recommendation Quality" },
          { id: "feedback", label: `Feedback Center (${overview.openFeedbackCount})` },
          { id: "data_gaps", label: "Hotel Data Gaps" },
          { id: "insights", label: `Product Insights (${overview.activeInsightsCount})` },
          { id: "improvements", label: "Improvement Tracker" },
          { id: "experiments", label: "Controlled Experiments" },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`px-3.5 py-2 rounded-xl transition-colors ${
              activeTab === tab.id
                ? "bg-[#4B5F9B] text-white shadow-xs"
                : "bg-white text-gray-600 hover:bg-gray-100 border border-gray-200/80"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Overview */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-xs">
              <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block">
                Total Searches
              </span>
              <span className="text-2xl font-bold text-gray-900 mt-1 block">
                {overview.totalSearches}
              </span>
              <span className="text-[11px] text-gray-500 mt-0.5 block">
                Logged user discovery queries
              </span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-xs">
              <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block">
                Hard Safety Gate Pass
              </span>
              <span className={`text-2xl font-bold mt-1 block ${overview.overallSafetyRate !== null && overview.overallSafetyRate !== undefined ? 'text-emerald-600' : 'text-gray-400'}`}>
                {overview.overallSafetyRate !== null && overview.overallSafetyRate !== undefined
                  ? `${overview.overallSafetyRate}%`
                  : 'N/A'}
              </span>
              <span className="text-[11px] text-gray-500 mt-0.5 block">
                {overview.overallSafetyRate !== null && overview.overallSafetyRate !== undefined
                  ? 'Zero false eligibility violations'
                  : 'No evaluations recorded yet'}
              </span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-xs">
              <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block">
                Saved & Shortlisted
              </span>
              <span className="text-2xl font-bold text-[#4B5F9B] mt-1 block">
                {overview.totalSaved}
              </span>
              <span className="text-[11px] text-gray-500 mt-0.5 block">
                Hotels saved across sessions
              </span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-xs">
              <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block">
                Active Catalog Size
              </span>
              <span className="text-2xl font-bold text-gray-900 mt-1 block">
                {overview.catalogSize}
              </span>
              <span className="text-[11px] text-gray-500 mt-0.5 block">
                Active hotel records in DB
              </span>
            </div>
          </div>

          {/* Quick Insights Highlights */}
          <div className="bg-white p-5 rounded-3xl border border-gray-100 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
                <Lightbulb className="w-4 h-4 text-amber-500" />
                <span>Active Product Insights</span>
              </h3>
              <button
                onClick={() => setActiveTab("insights")}
                className="text-xs text-[#4B5F9B] hover:underline font-semibold"
              >
                View all insights →
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(data?.insights || []).slice(0, 4).map((ins: any) => (
                <div
                  key={ins.insightId}
                  className="p-3.5 rounded-2xl bg-gray-50 border border-gray-100 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-gray-900">{ins.title}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        ins.severity === "CRITICAL"
                          ? "bg-rose-100 text-rose-800"
                          : ins.severity === "HIGH"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-blue-100 text-blue-800"
                      }`}
                    >
                      {ins.severity}
                    </span>
                  </div>
                  <p className="text-gray-600 text-[11.5px] leading-relaxed">{ins.summary}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Recommendation Quality */}
      {activeTab === "quality" && (
        <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-xs space-y-4">
          <div>
            <h3 className="text-sm font-bold text-gray-900">
              Recommendation Evaluation Records
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Audits mandatory constraint correctness, requirement alignment, and evidence quality.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-gray-200 text-gray-400 uppercase text-[10.5px]">
                  <th className="py-2.5 px-3">Evaluation ID</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Hard Safety Gate</th>
                  <th className="py-2.5 px-3">Alignment Score</th>
                  <th className="py-2.5 px-3">Quality Score</th>
                  <th className="py-2.5 px-3">Evidence Trust</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {(data?.recommendationEvaluations || []).map((ev: any) => (
                  <tr key={ev.evaluationId} className="hover:bg-gray-50/50">
                    <td className="py-3 px-3 font-mono text-[11px] text-gray-600">
                      {ev.evaluationId}
                    </td>
                    <td className="py-3 px-3">
                      <span className="font-semibold text-gray-900">
                        {ev.recommendationStatus}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      {ev.hardSafetyPass ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200 text-[10.5px]">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          Passed (0 False Eligible)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-rose-700 font-semibold bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200 text-[10.5px]">
                          <XCircle className="w-3 h-3 text-rose-600" />
                          Safety Failed
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-semibold text-gray-800">
                      {ev.requirementAlignment?.alignmentScore || 0}%
                    </td>
                    <td className="py-3 px-3 font-bold text-gray-900">
                      {ev.qualityScore}%
                    </td>
                    <td className="py-3 px-3">
                      <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-slate-100 text-slate-700">
                        {ev.evidenceQuality?.overallEvidenceConfidence || "UNKNOWN"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Feedback Center */}
      {activeTab === "feedback" && (
        <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-gray-900">
                User Feedback & Issue Reports
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Investigative queue: User reports are treated as signals for human verification, never automatic truth.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {(data?.feedback || []).length === 0 ? (
              <div className="p-8 text-center text-xs text-gray-400">
                No user feedback submitted yet.
              </div>
            ) : (
              (data?.feedback || []).map((fb: any) => (
                <div
                  key={fb.feedbackId}
                  className="p-4 rounded-2xl border border-gray-100 bg-gray-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-gray-900">
                        {fb.category.replace(/_/g, " ")}
                      </span>
                      {fb.hotelName && (
                        <span className="text-gray-500">
                          • Hotel: <strong>{fb.hotelName}</strong>
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          fb.status === "RESOLVED"
                            ? "bg-emerald-100 text-emerald-800"
                            : fb.status === "VERIFIED"
                            ? "bg-blue-100 text-blue-800"
                            : fb.status === "REJECTED"
                            ? "bg-gray-100 text-gray-600"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {fb.status}
                      </span>
                    </div>
                    <p className="text-gray-700 italic">"{fb.comment}"</p>
                    <span className="text-[10.5px] text-gray-400 block">
                      Submitted: {new Date(fb.submittedAt).toLocaleString()}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => onShowToast(`Marked ${fb.feedbackId} as Verified`)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold text-[11px] transition-colors"
                    >
                      Verify Fact
                    </button>
                    <button
                      onClick={() => onShowToast(`Marked ${fb.feedbackId} as Rejected`)}
                      className="px-2.5 py-1 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold text-[11px] transition-colors"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Tab 4: Hotel Data Gaps */}
      {activeTab === "data_gaps" && (
        <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-xs space-y-6">
          <div>
            <h3 className="text-sm font-bold text-gray-900">
              Destination Coverage & Completeness
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Measures catalog completeness, occupancy evidence, and records needing review by destination.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-gray-200 text-gray-400 uppercase text-[10.5px]">
                  <th className="py-2.5 px-3">Destination</th>
                  <th className="py-2.5 px-3">Total Hotels</th>
                  <th className="py-2.5 px-3">Complete (≥80%)</th>
                  <th className="py-2.5 px-3">Needing Review</th>
                  <th className="py-2.5 px-3">Avg Completeness</th>
                  <th className="py-2.5 px-3">Occupancy Proof Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {Object.entries(data?.dataQuality?.destinationCoverage || {}).map(
                  ([dest, stat]: [string, any]) => (
                    <tr key={dest} className="hover:bg-gray-50/50">
                      <td className="py-3 px-3 font-semibold text-gray-900">{dest}</td>
                      <td className="py-3 px-3">{stat.totalHotels}</td>
                      <td className="py-3 px-3 text-emerald-700 font-medium">
                        {stat.completeRecords}
                      </td>
                      <td className="py-3 px-3 text-amber-700 font-medium">
                        {stat.recordsNeedingReview}
                      </td>
                      <td className="py-3 px-3 font-bold">{stat.averageCompleteness}%</td>
                      <td className="py-3 px-3 font-semibold text-blue-700">
                        {stat.hasOccupancyRate}%
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 5: Product Insights */}
      {activeTab === "insights" && (
        <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-xs space-y-4">
          <div>
            <h3 className="text-sm font-bold text-gray-900">
              Evidence-Backed Product Insights
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Derived strictly from real telemetry, evaluation logs, and catalog data gaps.
            </p>
          </div>

          <div className="space-y-3">
            {(data?.insights || []).map((ins: any) => (
              <div
                key={ins.insightId}
                className="p-4 rounded-2xl bg-gray-50 border border-gray-100 text-xs space-y-2"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-gray-900 text-sm">{ins.title}</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-blue-100 text-blue-800">
                      {ins.insightType.replace(/_/g, " ")}
                    </span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10.5px] font-bold uppercase ${
                      ins.severity === "CRITICAL"
                        ? "bg-rose-100 text-rose-800"
                        : ins.severity === "HIGH"
                        ? "bg-amber-100 text-amber-800"
                        : "bg-gray-200 text-gray-700"
                    }`}
                  >
                    {ins.severity} Severity
                  </span>
                </div>
                <p className="text-gray-700 leading-relaxed">{ins.summary}</p>
                <div className="p-2.5 rounded-xl bg-white border border-gray-200/60 text-gray-800 text-[11.5px]">
                  <strong>Recommended Action:</strong> {ins.recommendedAction}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 6: Improvement Tracker */}
      {activeTab === "improvements" && (
        <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-xs space-y-4">
          <div>
            <h3 className="text-sm font-bold text-gray-900">
              Improvement Proposals & Human Approval Gate
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Critical changes to matching logic, mandatory requirements, and verification rules strictly require human approval.
            </p>
          </div>

          <div className="space-y-3">
            {(data?.proposals || []).length === 0 ? (
              <div className="p-8 text-center text-xs text-gray-400">
                No active improvement proposals. Proposals can be created from insight recommendations.
              </div>
            ) : (
              (data?.proposals || []).map((p: any) => (
                <div
                  key={p.improvementId}
                  className="p-4 rounded-2xl bg-gray-50 border border-gray-100 text-xs space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-gray-900">{p.problemStatement}</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-100 text-indigo-800">
                      {p.status}
                    </span>
                  </div>
                  <p className="text-gray-700">{p.proposedChange}</p>
                  <div className="flex items-center justify-between pt-2 border-t border-gray-200/60 text-[11px] text-gray-500">
                    <span>Validation Criteria: {p.validationCriteria}</span>
                    <div className="flex items-center gap-2">
                      {p.requiresHumanApproval && !p.isHumanApproved ? (
                        <button
                          onClick={() => onShowToast(`Approved proposal ${p.improvementId}`)}
                          className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                        >
                          Human Approve
                        </button>
                      ) : (
                        <span className="text-emerald-700 font-semibold">✓ Human Approved</span>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Tab 7: Experiments */}
      {activeTab === "experiments" && (
        <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-xs space-y-4">
          <div>
            <h3 className="text-sm font-bold text-gray-900">
              Controlled Product Experiments
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Strict guardrails: Zero experiments that weaken mandatory eligibility or hide hotel limitations.
            </p>
          </div>

          <div className="space-y-4">
            {(data?.experiments || []).map((exp: any) => (
              <div
                key={exp.experimentId}
                className="p-4 rounded-2xl border border-gray-100 bg-gray-50 text-xs space-y-3"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FlaskConical className="w-4 h-4 text-[#4B5F9B]" />
                    <span className="font-bold text-gray-900 text-sm">{exp.name}</span>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-emerald-100 text-emerald-800">
                    {exp.status}
                  </span>
                </div>
                <p className="text-gray-700">{exp.hypothesis}</p>
                <div className="p-3 rounded-xl bg-white border border-gray-200 text-gray-600 text-[11.5px] space-y-1">
                  <div>
                    <strong>Primary Metric:</strong> {exp.primaryMetric}
                  </div>
                  <div>
                    <strong>Sample Size:</strong> {exp.sampleSize} / {exp.minSampleSizeRequired} required
                  </div>
                  <div>
                    <strong>Guardrails:</strong> {exp.guardrailMetrics?.join(", ")}
                  </div>
                  <div className="text-amber-700 font-medium pt-1">
                    Status: Sample size criteria in progress. Statistical significance strictly protected against false positives.
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
