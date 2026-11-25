"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

type Hotel = { id: string; name: string; destination?: string };
type ResearchRecord = Record<string, any>;

const STATUS_OPTIONS = ["OPEN", "IN_PROGRESS", "BLOCKED", "COMPLETED", "CANCELLED"];
const PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"];
const VERIFICATION_STATUSES = ["UNVERIFIED", "IN_RESEARCH", "PENDING_REVIEW", "VERIFIED", "CONFLICT", "EXPIRED", "REJECTED"];

function formatDate(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString();
}

function statusClass(status: string) {
  if (status === "VERIFIED" || status === "COMPLETED") return "bg-emerald-50 text-emerald-700";
  if (status === "CONFLICT" || status === "BLOCKED" || status === "EXPIRED") return "bg-amber-50 text-amber-700";
  if (status === "REJECTED" || status === "CANCELLED") return "bg-rose-50 text-rose-700";
  return "bg-slate-100 text-slate-700";
}

export function AdminResearchView({ onShowToast }: { onShowToast: (message: string) => void }) {
  const [tab, setTab] = useState<"tasks" | "evidence" | "verifications">("tasks");
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [tasks, setTasks] = useState<ResearchRecord[]>([]);
  const [evidence, setEvidence] = useState<ResearchRecord[]>([]);
  const [verifications, setVerifications] = useState<ResearchRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [taskHotelId, setTaskHotelId] = useState("");
  const [taskAttribute, setTaskAttribute] = useState("");
  const [taskReason, setTaskReason] = useState("");
  const [taskPriority, setTaskPriority] = useState("NORMAL");
  const [taskDueAt, setTaskDueAt] = useState("");

  const [evidenceHotelId, setEvidenceHotelId] = useState("");
  const [evidenceAttribute, setEvidenceAttribute] = useState("");
  const [claimValue, setClaimValue] = useState("");
  const [sourceType, setSourceType] = useState("OTHER");
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceName, setSourceName] = useState("");
  const [sourcePublishedAt, setSourcePublishedAt] = useState("");
  const [observation, setObservation] = useState("");
  const [evidenceStatus, setEvidenceStatus] = useState("INCONCLUSIVE");
  const [confidence, setConfidence] = useState("");

  const [decisionHotelId, setDecisionHotelId] = useState("");
  const [decisionAttribute, setDecisionAttribute] = useState("");
  const [decisionStatus, setDecisionStatus] = useState("PENDING_REVIEW");
  const [decisionRationale, setDecisionRationale] = useState("");
  const [decisionMethod, setDecisionMethod] = useState("MANUAL_REVIEW");
  const [nextReviewAt, setNextReviewAt] = useState("");
  const [selectedEvidenceIds, setSelectedEvidenceIds] = useState<string[]>([]);

  const hotelName = useCallback((id: string) => {
    const hotel = hotels.find((item) => item.id === id);
    return hotel ? hotel.name : id;
  }, [hotels]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [taskRes, evidenceRes, verificationRes, hotelRes] = await Promise.all([
        fetch("/api/admin/research?resource=tasks&limit=100", { cache: "no-store" }),
        fetch("/api/admin/research?resource=evidence&limit=100", { cache: "no-store" }),
        fetch("/api/admin/research?resource=verifications&limit=100", { cache: "no-store" }),
        fetch("/api/admin/data?no-cache=1", { cache: "no-store" }),
      ]);
      const [taskJson, evidenceJson, verificationJson, hotelJson] = await Promise.all([
        taskRes.json(), evidenceRes.json(), verificationRes.json(), hotelRes.json(),
      ]);
      if (!taskRes.ok || !taskJson.success) throw new Error(taskJson.error || "Unable to load research tasks.");
      if (!evidenceRes.ok || !evidenceJson.success) throw new Error(evidenceJson.error || "Unable to load evidence.");
      if (!verificationRes.ok || !verificationJson.success) throw new Error(verificationJson.error || "Unable to load verifications.");

      setTasks(taskJson.records || []);
      setEvidence(evidenceJson.records || []);
      setVerifications(verificationJson.records || []);
      setHotels(Array.isArray(hotelJson?.data?.hotels) ? hotelJson.data.hotels : []);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to load research workspace.";
      setError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const availableDecisionEvidence = useMemo(
    () => evidence.filter((item) =>
      item.hotel_id === decisionHotelId && item.attribute_key === decisionAttribute
    ),
    [evidence, decisionHotelId, decisionAttribute]
  );

  const submit = async (payload: Record<string, unknown>, successMessage: string) => {
    setSaving(true);
    try {
      const response = await fetch("/api/admin/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.error || "Request failed.");
      onShowToast(successMessage);
      await refresh();
      return true;
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : "Request failed.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const createTask = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!taskHotelId || !taskReason.trim()) return;
    const ok = await submit({
      action: "create_task",
      hotelId: taskHotelId,
      attributeKey: taskAttribute.trim() || null,
      reason: taskReason.trim(),
      priority: taskPriority,
      dueAt: taskDueAt ? new Date(taskDueAt).toISOString() : null,
    }, "Research task created.");
    if (ok) {
      setTaskReason("");
      setTaskAttribute("");
      setTaskDueAt("");
    }
  };

  const createEvidence = async (event: React.FormEvent) => {
    event.preventDefault();
    let parsedClaim: unknown;
    try { parsedClaim = JSON.parse(claimValue); } catch {
      onShowToast("Claim value must be valid JSON. Use \"true\", 25, or a JSON object.");
      return;
    }
    const ok = await submit({
      action: "create_evidence",
      evidence: {
        hotelId: evidenceHotelId,
        attributeKey: evidenceAttribute.trim(),
        claimValue: parsedClaim,
        sourceType,
        sourceUrl: sourceUrl.trim() || null,
        sourceName: sourceName.trim() || null,
        sourcePublishedAt: sourcePublishedAt ? new Date(sourcePublishedAt).toISOString() : null,
        excerptOrObservation: observation.trim(),
        evidenceStatus,
        confidenceScore: confidence === "" ? null : Number(confidence),
      },
    }, "Evidence record saved.");
    if (ok) {
      setObservation("");
      setSourceUrl("");
      setSourceName("");
    }
  };

  const updateTask = async (id: string, patch: Record<string, unknown>) => {
    await submit({ action: "update_task", id, ...patch }, "Research task updated.");
  };

  const recordDecision = async (event: React.FormEvent) => {
    event.preventDefault();
    const ok = await submit({
      action: "decide_verification",
      hotelId: decisionHotelId,
      attributeKey: decisionAttribute.trim(),
      status: decisionStatus,
      rationale: decisionRationale.trim(),
      method: decisionMethod,
      evidenceIds: selectedEvidenceIds,
      nextReviewAt: decisionStatus === "VERIFIED" && nextReviewAt
        ? new Date(nextReviewAt).toISOString()
        : null,
    }, "Verification decision recorded.");
    if (ok) {
      setDecisionRationale("");
      setSelectedEvidenceIds([]);
    }
  };

  const toggleEvidence = (id: string) => {
    setSelectedEvidenceIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    );
  };

  return (
    <div className="space-y-6 text-slate-900">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[#4B5F9B] text-xs font-bold uppercase tracking-[0.16em]">
            <ShieldCheck className="h-4 w-4" /> Phase 4 · Data quality operations
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight">Research & Verification</h1>
          <p className="mt-1 text-sm text-slate-500">Collect attribute-level evidence, assign research work, and record auditable verification decisions.</p>
        </div>
        <button onClick={() => void refresh()} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold shadow-sm hover:bg-slate-50 disabled:opacity-60">
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { label: "Open research tasks", value: tasks.filter((task) => ["OPEN", "IN_PROGRESS", "BLOCKED"].includes(task.status)).length },
          { label: "Evidence records", value: evidence.length },
          { label: "Verified attributes", value: verifications.filter((item) => item.status === "VERIFIED").length },
        ].map((item) => (
          <div key={item.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{item.label}</div>
            <div className="mt-2 text-2xl font-bold tabular-nums">{item.value}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200">
        {(["tasks", "evidence", "verifications"] as const).map((item) => (
          <button key={item} onClick={() => setTab(item)} className={`border-b-2 px-4 py-3 text-sm font-semibold capitalize transition-colors ${tab === item ? "border-[#4B5F9B] text-[#4B5F9B]" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
            {item}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-16 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading research workspace…
        </div>
      ) : (
        <>
          {tab === "tasks" && (
            <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.8fr)]">
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="font-bold">Research queue</h2>
                  <span className="text-xs text-slate-500">{tasks.length} records · newest first</span>
                </div>
                {tasks.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 py-12 text-center text-sm text-slate-500">No research tasks yet.</div>
                ) : (
                  <div className="space-y-3">
                    {tasks.map((task) => (
                      <article key={task.id} className="rounded-xl border border-slate-200 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-semibold">{hotelName(task.hotel_id)}</div>
                            <div className="mt-1 text-xs text-slate-500">{task.attribute_key || "Hotel-wide"} · Due {formatDate(task.due_at)}</div>
                            <p className="mt-2 text-sm text-slate-700">{task.reason}</p>
                          </div>
                          <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${statusClass(task.status)}`}>{task.status.replace("_", " ")}</span>
                        </div>
                        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                          <select value={task.status} onChange={(e) => void updateTask(task.id, { status: e.target.value })} className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs">
                            {STATUS_OPTIONS.map((status) => <option key={status}>{status}</option>)}
                          </select>
                          <select value={task.priority} onChange={(e) => void updateTask(task.id, { priority: e.target.value })} className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs">
                            {PRIORITIES.map((priority) => <option key={priority}>{priority}</option>)}
                          </select>
                          <span className="ml-auto text-[11px] text-slate-400">Created {formatDate(task.created_at)}</span>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <form onSubmit={createTask} className="h-fit space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="mb-1 flex items-center gap-2">
                  <Plus className="h-4 w-4 text-[#4B5F9B]" />
                  <h2 className="font-bold">Create research task</h2>
                </div>
                <label className="block text-xs font-semibold text-slate-600">Hotel</label>
                <select required value={taskHotelId} onChange={(e) => setTaskHotelId(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm">
                  <option value="">Select hotel</option>
                  {hotels.map((hotel) => <option key={hotel.id} value={hotel.id}>{hotel.name} · {hotel.id}</option>)}
                </select>
                <label className="block text-xs font-semibold text-slate-600">Attribute key (optional)</label>
                <input value={taskAttribute} onChange={(e) => setTaskAttribute(e.target.value)} placeholder="e.g. parking, kitchen, kids_club" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
                <label className="block text-xs font-semibold text-slate-600">Research objective</label>
                <textarea required value={taskReason} onChange={(e) => setTaskReason(e.target.value)} rows={3} placeholder="What needs to be researched or verified?" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">Priority</label>
                    <select value={taskPriority} onChange={(e) => setTaskPriority(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm">{PRIORITIES.map((item) => <option key={item}>{item}</option>)}</select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">Due date</label>
                    <input type="date" value={taskDueAt} onChange={(e) => setTaskDueAt(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
                  </div>
                </div>
                <button disabled={saving || !taskHotelId || !taskReason.trim()} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#4B5F9B] px-4 py-3 text-sm font-semibold text-white hover:bg-[#3d4e80] disabled:opacity-50">
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Create task
                </button>
              </form>
            </div>
          )}

          {tab === "evidence" && (
            <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(340px,0.9fr)]">
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="mb-4 font-bold">Evidence ledger</h2>
                {evidence.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 py-12 text-center text-sm text-slate-500">No evidence records yet.</div>
                ) : (
                  <div className="space-y-3">
                    {evidence.map((item) => (
                      <article key={item.id} className="rounded-xl border border-slate-200 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="font-semibold">{hotelName(item.hotel_id)} · {item.attribute_key}</div>
                          <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${statusClass(item.evidence_status)}`}>{item.evidence_status}</span>
                        </div>
                        <p className="mt-2 text-sm text-slate-700">{item.excerpt_or_observation}</p>
                        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
                          <span>{item.source_type}</span><span>Confidence: {item.confidence_score ?? "—"}</span><span>Retrieved: {formatDate(item.retrieved_at)}</span>
                        </div>
                        {item.source_url && <a href={item.source_url} target="_blank" rel="noreferrer" className="mt-2 inline-block max-w-full truncate text-xs font-semibold text-[#4B5F9B] hover:underline">{item.source_name || item.source_url}</a>}
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <form onSubmit={createEvidence} className="h-fit space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="font-bold">Add evidence</h2>
                <label className="block text-xs font-semibold text-slate-600">Hotel</label>
                <select required value={evidenceHotelId} onChange={(e) => setEvidenceHotelId(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm">
                  <option value="">Select hotel</option>
                  {hotels.map((hotel) => <option key={hotel.id} value={hotel.id}>{hotel.name} · {hotel.id}</option>)}
                </select>
                <label className="block text-xs font-semibold text-slate-600">Attribute key</label>
                <input required value={evidenceAttribute} onChange={(e) => setEvidenceAttribute(e.target.value)} placeholder="e.g. parking" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
                <label className="block text-xs font-semibold text-slate-600">Claim value (JSON)</label>
                <input required value={claimValue} onChange={(e) => setClaimValue(e.target.value)} placeholder="true, 25, or a JSON object" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-mono" />
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">Source type</label>
                    <select value={sourceType} onChange={(e) => setSourceType(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm">
                      {["OFFICIAL_PROPERTY", "OFFICIAL_BRAND", "BOOKING_PARTNER", "GOVERNMENT", "MANUAL", "OTHER"].map((item) => <option key={item}>{item}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">Evidence direction</label>
                    <select value={evidenceStatus} onChange={(e) => setEvidenceStatus(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm">
                      {["SUPPORTS", "CONTRADICTS", "INCONCLUSIVE"].map((item) => <option key={item}>{item}</option>)}
                    </select>
                  </div>
                </div>
                <input value={sourceName} onChange={(e) => setSourceName(e.target.value)} placeholder="Source name (optional)" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
                <input type="url" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} placeholder="https://source-url.com" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">Published date</label>
                    <input type="date" value={sourcePublishedAt} onChange={(e) => setSourcePublishedAt(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">Confidence (0–100, optional)</label>
                    <input type="number" min="0" max="100" value={confidence} onChange={(e) => setConfidence(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
                  </div>
                </div>
                <textarea required rows={3} value={observation} onChange={(e) => setObservation(e.target.value)} placeholder="Evidence excerpt or observation" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
                <button disabled={saving || !evidenceHotelId || !evidenceAttribute.trim() || !observation.trim()} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#4B5F9B] px-4 py-3 text-sm font-semibold text-white hover:bg-[#3d4e80] disabled:opacity-50">
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Save evidence
                </button>
              </form>
            </div>
          )}

          {tab === "verifications" && (
            <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(340px,0.9fr)]">
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="mb-4 font-bold">Attribute verification status</h2>
                {verifications.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 py-12 text-center text-sm text-slate-500">No verification decisions have been recorded.</div>
                ) : (
                  <div className="space-y-3">
                    {verifications.map((item) => (
                      <article key={`${item.hotel_id}:${item.attribute_key}`} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-4">
                        <div>
                          <div className="font-semibold">{hotelName(item.hotel_id)} · {item.attribute_key}</div>
                          <div className="mt-1 text-xs text-slate-500">Last verified {formatDate(item.last_verified_at)} · Review {formatDate(item.next_review_at)}</div>
                          <div className="mt-1 text-xs text-slate-500">{item.verified_by_email || "Reviewer pending"}</div>
                        </div>
                        <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${statusClass(item.status)}`}>{item.status.replace("_", " ")}</span>
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <form onSubmit={recordDecision} className="h-fit space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-center gap-2">
                  <ClipboardCheck className="h-4 w-4 text-[#4B5F9B]" />
                  <h2 className="font-bold">Record verification decision</h2>
                </div>
                <label className="block text-xs font-semibold text-slate-600">Hotel</label>
                <select required value={decisionHotelId} onChange={(e) => { setDecisionHotelId(e.target.value); setSelectedEvidenceIds([]); }} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm">
                  <option value="">Select hotel</option>
                  {hotels.map((hotel) => <option key={hotel.id} value={hotel.id}>{hotel.name} · {hotel.id}</option>)}
                </select>
                <label className="block text-xs font-semibold text-slate-600">Attribute key</label>
                <input required value={decisionAttribute} onChange={(e) => { setDecisionAttribute(e.target.value); setSelectedEvidenceIds([]); }} placeholder="e.g. parking" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
                <label className="block text-xs font-semibold text-slate-600">New status</label>
                <select value={decisionStatus} onChange={(e) => setDecisionStatus(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm">
                  {VERIFICATION_STATUSES.map((item) => <option key={item}>{item}</option>)}
                </select>
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="mb-2 text-xs font-semibold text-slate-600">Link evidence for this attribute</div>
                  {availableDecisionEvidence.length === 0 ? (
                    <p className="text-xs text-slate-400">No matching evidence records. Add evidence first.</p>
                  ) : (
                    <div className="max-h-44 space-y-2 overflow-y-auto">
                      {availableDecisionEvidence.map((item) => (
                        <label key={item.id} className="flex items-start gap-2 text-xs">
                          <input type="checkbox" checked={selectedEvidenceIds.includes(item.id)} onChange={() => toggleEvidence(item.id)} className="mt-0.5" />
                          <span><strong>{item.evidence_status}</strong> · {item.excerpt_or_observation}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
                <input value={decisionMethod} onChange={(e) => setDecisionMethod(e.target.value)} placeholder="Verification method" className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
                {decisionStatus === "VERIFIED" && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">Next review date (optional)</label>
                    <input type="date" value={nextReviewAt} onChange={(e) => setNextReviewAt(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
                  </div>
                )}
                <textarea required rows={3} value={decisionRationale} onChange={(e) => setDecisionRationale(e.target.value)} placeholder="Explain the decision and why the evidence is sufficient." className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
                <p className="text-[11px] leading-relaxed text-slate-500">The database blocks VERIFIED without supporting evidence and blocks it when linked contradictory evidence exists. CONFLICT requires both supporting and contradicting evidence.</p>
                <button disabled={saving || !decisionHotelId || !decisionAttribute.trim() || !decisionRationale.trim()} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#4B5F9B] px-4 py-3 text-sm font-semibold text-white hover:bg-[#3d4e80] disabled:opacity-50">
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Save decision
                </button>
              </form>
            </div>
          )}
        </>
      )}
      <div className="flex items-start gap-2 rounded-xl bg-slate-100 p-3 text-xs leading-relaxed text-slate-600">
        <Clock3 className="mt-0.5 h-4 w-4 shrink-0" />
        Evidence and decision history are append-only. This workspace requires the Phase 4 database migration; it does not create or alter hotel catalog data.
      </div>
    </div>
  );
}
