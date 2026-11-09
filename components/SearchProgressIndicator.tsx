"use client";

import React from "react";
import { Loader2, CheckCircle2, ShieldCheck, Search, Sparkles } from "lucide-react";

export interface SearchStep {
  id: string;
  label: string;
  status: "pending" | "in_progress" | "completed";
}

interface SearchProgressIndicatorProps {
  currentStage?: "EXTRACTING" | "AUTHORIZING" | "EVALUATING" | "RANKING" | "VERIFYING" | "COMPLETED";
  customMessage?: string;
}

export function SearchProgressIndicator({
  currentStage = "EVALUATING",
  customMessage,
}: SearchProgressIndicatorProps) {
  const steps = [
    {
      id: "EXTRACTING",
      label: "Understanding family travel requirements",
      icon: Sparkles,
      isDone: ["EVALUATING", "RANKING", "VERIFYING", "COMPLETED"].includes(currentStage),
      isCurrent: currentStage === "EXTRACTING",
    },
    {
      id: "EVALUATING",
      label: "Checking mandatory eligibility & room capacity",
      icon: Search,
      isDone: ["RANKING", "VERIFYING", "COMPLETED"].includes(currentStage),
      isCurrent: currentStage === "EVALUATING",
    },
    {
      id: "RANKING",
      label: "Scoring family preferences and convenience",
      icon: CheckCircle2,
      isDone: ["VERIFYING", "COMPLETED"].includes(currentStage),
      isCurrent: currentStage === "RANKING",
    },
    {
      id: "VERIFYING",
      label: "Validating hotel evidence provenance & freshness",
      icon: ShieldCheck,
      isDone: currentStage === "COMPLETED",
      isCurrent: currentStage === "VERIFYING",
    },
  ];

  return (
    <div
      role="status"
      aria-live="polite"
      className="p-4 rounded-2xl bg-white border border-gray-100 shadow-sm max-w-md w-full space-y-3 animate-in fade-in duration-200"
    >
      <div className="flex items-center justify-between pb-2 border-b border-gray-100">
        <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
          Finding Family-Verified Matches
        </span>
        <Loader2 className="w-4 h-4 text-[#4B5F9B] animate-spin" />
      </div>

      <div className="space-y-2">
        {steps.map((step) => {
          const Icon = step.icon;
          return (
            <div
              key={step.id}
              className={`flex items-center gap-2.5 text-xs transition-colors duration-150 ${
                step.isDone
                  ? "text-emerald-700 font-medium"
                  : step.isCurrent
                  ? "text-[#4B5F9B] font-semibold"
                  : "text-gray-400"
              }`}
            >
              {step.isDone ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              ) : step.isCurrent ? (
                <Loader2 className="w-3.5 h-3.5 text-[#4B5F9B] animate-spin shrink-0" />
              ) : (
                <div className="w-3.5 h-3.5 rounded-full border border-gray-300 shrink-0" />
              )}
              <span>{step.label}</span>
            </div>
          );
        })}
      </div>

      {customMessage && (
        <p className="text-[11px] text-gray-500 italic pt-1 border-t border-gray-50">
          {customMessage}
        </p>
      )}
    </div>
  );
}
