import React from "react";

// Official Brand Logo (Matching user-provided logo with blue gradient & airplane script)
export function HappyTravelerLogo({
  size = 36,
  className = "",
}: {
  size?: number;
  className?: string;
}) {
  return (
    <img
      src="/logo.png"
      alt="HappyTraveler Logo"
      style={{ height: size, width: "auto" }}
      className={`object-contain inline-block shrink-0 ${className}`}
    />
  );
}

// Circular Avatar with Logo for Assistant Chat Message
export function AssistantAvatar() {
  return (
    <div className="w-9 h-9 rounded-full border border-blue-100 bg-[#eef3fb] flex items-center justify-center shrink-0 shadow-2xs overflow-hidden p-1">
      <img
        src="/logo.png"
        alt="Assistant"
        className="w-full h-full object-contain"
      />
    </div>
  );
}

// Larger Hero Version of the HappyTraveler Logo
export function HappyTravelerHeroLogo({ size = 96 }: { size?: number }) {
  return (
    <div className="relative flex items-center justify-center mb-6">
      <img
        src="/logo.png"
        alt="HappyTraveler Logo"
        style={{ height: size, width: "auto" }}
        className="object-contain drop-shadow-sm max-w-[200px]"
      />
    </div>
  );
}

// Palm Tree Icon matching Card 1
export function PalmTreeIcon() {
  return (
    <svg
      width="34"
      height="34"
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0 text-[#0c8756]"
    >
      <path d="M16 28V15" stroke="#0c8756" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M14.5 22H17.5M14.8 18H17.2" stroke="#0c8756" strokeWidth="2" strokeLinecap="round" />
      <path d="M16 15C13 13 8 13.5 6 17" stroke="#0c8756" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M16 15C13 9 7 9 5 11" stroke="#0c8756" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M16 15C14 7 11 5 8 5" stroke="#0c8756" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M16 15C18 7 21 5 24 5" stroke="#0c8756" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M16 15C19 9 25 9 27 11" stroke="#0c8756" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M16 15C19 13 24 13.5 26 17" stroke="#0c8756" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

// Kids Club Group Icon
export function KidsClubIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0 text-[#0c8756]"
    >
      <circle cx="14" cy="9.5" r="2.5" stroke="#0c8756" strokeWidth="2" />
      <path
        d="M10.5 22V18.5C10.5 16.5 12 15 14 15C16 15 17.5 16.5 17.5 18.5V22"
        stroke="#0c8756"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="7.5" cy="12.5" r="2" stroke="#0c8756" strokeWidth="1.8" />
      <path
        d="M5 22V20C5 18.5 6.2 17.3 7.8 17.3C8.6 17.3 9.3 17.6 9.8 18"
        stroke="#0c8756"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <circle cx="20.5" cy="12.5" r="2" stroke="#0c8756" strokeWidth="1.8" />
      <path
        d="M23 22V20C23 18.5 21.8 17.3 20.2 17.3C19.4 17.3 18.7 17.6 18.2 18"
        stroke="#0c8756"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

// Infant Care Icon (Baby face with pacifier / bonnet)
export function InfantCareIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0 text-[#0c8756]"
    >
      <circle cx="12" cy="12" r="8" stroke="#0c8756" strokeWidth="2" />
      <path
        d="M12 4C11.5 5.5 12.5 6.5 13.5 6"
        stroke="#0c8756"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <circle cx="9.5" cy="11.5" r="1.1" fill="#0c8756" />
      <circle cx="14.5" cy="11.5" r="1.1" fill="#0c8756" />
      <circle cx="12" cy="15.5" r="1.6" stroke="#0c8756" strokeWidth="1.6" />
      <path d="M10.8 15.5H13.2" stroke="#0c8756" strokeWidth="1.4" />
    </svg>
  );
}

// Connecting Rooms Bed Icon
export function ConnectingRoomsIcon() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0 text-[#0c8756]"
    >
      <path
        d="M3 18V8M21 18V8M3 14H21M3 18H21"
        stroke="#0c8756"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <rect
        x="5"
        y="10"
        width="5"
        height="3"
        rx="1"
        stroke="#0c8756"
        strokeWidth="1.8"
      />
      <rect
        x="14"
        y="10"
        width="5"
        height="3"
        rx="1"
        stroke="#0c8756"
        strokeWidth="1.8"
      />
    </svg>
  );
}

// Accessibility Wheelchair Icon
export function WheelchairIcon() {
  return (
    <svg
      width="34"
      height="34"
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0 text-[#0c8756]"
    >
      <circle cx="15" cy="7.5" r="2.5" fill="#0c8756" />
      <path
        d="M15 11V18H21M17 22H24"
        stroke="#0c8756"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M18.8 16.5C18.4 15 17.3 13.8 15.8 13.3C13 12.3 9.8 13.8 8.8 16.6C7.8 19.4 9.3 22.6 12.1 23.6C14.2 24.3 16.4 23.8 17.9 22.4"
        stroke="#0c8756"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

// User Profile Avatar
export function UserAvatar() {
  return (
    <button
      aria-label="User profile"
      className="w-9 h-9 rounded-full flex items-center justify-center bg-gray-100 hover:bg-gray-200 transition-colors focus:outline-none"
    >
      <div className="w-7 h-7 rounded-full bg-slate-800 flex items-center justify-center text-white overflow-hidden">
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className="w-4.5 h-4.5 translate-y-0.5 text-gray-200"
        >
          <path d="M12 12c2.7 0 4.8-2.1 4.8-4.8S14.7 2.4 12 2.4 7.2 4.5 7.2 7.2 9.3 12 12 12zm0 2.4c-3.2 0-9.6 1.6-9.6 4.8V21h19.2v-1.8c0-3.2-6.4-4.8-9.6-4.8z" />
        </svg>
      </div>
    </button>
  );
}

// Paperclip Icon
export function PaperclipIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="#1e293b"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="rotate-45 text-slate-700 hover:text-slate-900 transition-colors cursor-pointer"
    >
      <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
    </svg>
  );
}

// Send Icon
export function SendIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="white"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="translate-x-0.5 -translate-y-0.5"
    >
      <path d="m22 2-7 20-4-9-9-4Z" />
      <path d="M22 2 11 13" />
    </svg>
  );
}
