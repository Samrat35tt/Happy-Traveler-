"use client";

import React, { useEffect, useState, useRef } from "react";
import { CheckCircle2, AlertTriangle, Info, Bell, X } from "lucide-react";

export interface ProductionToastProps {
  message: string | null;
  onClose: () => void;
  duration?: number; // Duration in ms (default: 3500)
}

export function ProductionToast({
  message,
  onClose,
  duration = 3500,
}: ProductionToastProps) {
  const [isExiting, setIsExiting] = useState(false);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (!message) return;
    setIsExiting(false);

    timerRef.current = setTimeout(() => {
      setIsExiting(true);
      setTimeout(onClose, 250); // Match slide out duration
    }, duration);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [message, duration, onClose]);

  if (!message) return null;

  const handleDismiss = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setIsExiting(true);
    setTimeout(onClose, 250);
  };

  // Determine type & icon styling from message context
  const isError =
    /error|fail|block|reject|unauthorized|denied/i.test(message);
  const isSuccess =
    /success|added|saved|import|completed|sync|created/i.test(message);
  const isAlert = /alert|warning|proof|notice|submit/i.test(message);

  let Icon = Info;
  let iconBg = "bg-[#ECF1F9] text-[#4B5F9B]";
  let progressBg = "bg-[#4B5F9B]";
  let title = "System Notification";

  if (isError) {
    Icon = AlertTriangle;
    iconBg = "bg-red-50 text-red-600";
    progressBg = "bg-red-500";
    title = "Notice";
  } else if (isSuccess) {
    Icon = CheckCircle2;
    iconBg = "bg-emerald-50 text-emerald-600";
    progressBg = "bg-emerald-500";
    title = "Success";
  } else if (isAlert) {
    Icon = Bell;
    iconBg = "bg-blue-50 text-blue-600";
    progressBg = "bg-blue-500";
    title = "System Alert";
  }

  return (
    <div
      role="alert"
      aria-live="assertive"
      className={`fixed top-5 right-5 z-[9999] max-w-sm sm:max-w-md w-[calc(100vw-2.5rem)] pointer-events-auto select-none ${
        isExiting ? "animate-toast-slide-out" : "animate-toast-slide-in"
      }`}
    >
      <div className="group relative bg-white/95 backdrop-blur-md border border-[#d4deec] rounded-2xl shadow-xl shadow-gray-300/40 overflow-hidden flex flex-col transition-all hover:shadow-2xl">
        <div className="p-3.5 sm:p-4 flex items-start gap-3">
          {/* Accent Icon Badge */}
          <div
            className={`w-9 h-9 rounded-xl ${iconBg} flex items-center justify-center shrink-0 shadow-2xs`}
          >
            <Icon className="w-4.5 h-4.5 stroke-[2]" />
          </div>

          {/* Text Message Content */}
          <div className="flex-1 min-w-0 pr-1">
            <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">
              {title}
            </p>
            <p className="text-xs sm:text-[13px] font-semibold text-gray-900 mt-0.5 leading-snug">
              {message}
            </p>
          </div>

          {/* Dismiss Close Button */}
          <button
            onClick={handleDismiss}
            aria-label="Dismiss notification"
            className="text-gray-400 hover:text-gray-700 hover:bg-gray-100 p-1.5 rounded-lg transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5 stroke-[2.2]" />
          </button>
        </div>

        {/* Dynamic Countdown Progress Bar */}
        <div className="h-1 w-full bg-gray-100/80 overflow-hidden">
          <div
            className={`h-full ${progressBg} group-hover:[animation-play-state:paused]`}
            style={{
              animation: `toastProgress ${duration}ms linear forwards`,
            }}
          />
        </div>
      </div>
    </div>
  );
}
