import React from "react";

// Avatar 1: Samrat (You)
export function AvatarSamrat({ size = 52 }: { size?: number }) {
  return (
    <div
      style={{ width: size, height: size }}
      className="rounded-full overflow-hidden bg-[#eaf4ee] flex items-center justify-center shadow-xs shrink-0"
    >
      <svg viewBox="0 0 48 48" fill="none" className="w-full h-full">
        <circle cx="24" cy="24" r="24" fill="#e2f2e7" />
        {/* Shirt */}
        <path d="M12 44C12 36 17 33 24 33C31 33 36 36 36 44" fill="#0c8756" />
        {/* Neck */}
        <rect x="21" y="27" width="6" height="7" rx="3" fill="#f8c3a1" />
        {/* Head */}
        <ellipse cx="24" cy="20" rx="8" ry="9" fill="#ffd1b3" />
        {/* Hair */}
        <path
          d="M16 19C15 15 17 11 24 10C30 11 32 14 32 18C30 18 28 17 26 16C23 15 20 16 17 19H16Z"
          fill="#1c242b"
        />
        {/* Eyes */}
        <circle cx="21" cy="20" r="1" fill="#2d3748" />
        <circle cx="27" cy="20" r="1" fill="#2d3748" />
        {/* Smile */}
        <path
          d="M22 24C23 25 25 25 26 24"
          stroke="#b46a48"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

// Avatar 2: Spouse (Adult)
export function AvatarSpouse({ size = 52 }: { size?: number }) {
  return (
    <div
      style={{ width: size, height: size }}
      className="rounded-full overflow-hidden bg-[#faeceb] flex items-center justify-center shadow-xs shrink-0"
    >
      <svg viewBox="0 0 48 48" fill="none" className="w-full h-full">
        <circle cx="24" cy="24" r="24" fill="#fae8e6" />
        {/* Shirt */}
        <path d="M12 44C12 37 17 34 24 34C31 34 36 37 36 44" fill="#881337" />
        {/* Long Hair Back */}
        <path
          d="M15 22C14 27 15 36 17 40C19 40 21 34 21 31"
          fill="#3b2219"
        />
        <path
          d="M33 22C34 27 33 36 31 40C29 40 27 34 27 31"
          fill="#3b2219"
        />
        {/* Neck */}
        <rect x="21.5" y="27" width="5" height="7" rx="2.5" fill="#f8c3a1" />
        {/* Head */}
        <ellipse cx="24" cy="20" rx="7.5" ry="8.5" fill="#ffd1b3" />
        {/* Hair Front */}
        <path
          d="M15.5 19C15 13 18 10 24 10C30 10 33 13 32.5 19C31 16 28 14 24 15C19 14 17 16 15.5 19Z"
          fill="#3b2219"
        />
        {/* Eyes */}
        <circle cx="21" cy="20" r="1" fill="#2d3748" />
        <circle cx="27" cy="20" r="1" fill="#2d3748" />
        {/* Smile */}
        <path
          d="M22 24.5C23 25.5 25 25.5 26 24.5"
          stroke="#b46a48"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

// Avatar 3: Child 1 (Age 8)
export function AvatarChild1({ size = 52 }: { size?: number }) {
  return (
    <div
      style={{ width: size, height: size }}
      className="rounded-full overflow-hidden bg-[#e9f3ec] flex items-center justify-center shadow-xs shrink-0"
    >
      <svg viewBox="0 0 48 48" fill="none" className="w-full h-full">
        <circle cx="24" cy="24" r="24" fill="#e6f2ea" />
        {/* Shirt */}
        <path d="M14 44C14 38 18 35 24 35C30 35 34 38 34 44" fill="#15803d" />
        {/* Neck */}
        <rect x="21.5" y="28" width="5" height="6" rx="2" fill="#ffd1b3" />
        {/* Head */}
        <ellipse cx="24" cy="21" rx="7" ry="8" fill="#ffd8be" />
        {/* Hair */}
        <path
          d="M16 20C15 15 18 12 24 12C30 12 33 15 32 20C30 17 28 16 24 16C19 16 18 18 16 20Z"
          fill="#5c3822"
        />
        {/* Eyes */}
        <circle cx="21.5" cy="21" r="0.9" fill="#2d3748" />
        <circle cx="26.5" cy="21" r="0.9" fill="#2d3748" />
        {/* Smile */}
        <path
          d="M22 24.8C23 25.6 25 25.6 26 24.8"
          stroke="#b46a48"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

// Avatar 4: Child 2 (Age 5)
export function AvatarChild2({ size = 52 }: { size?: number }) {
  return (
    <div
      style={{ width: size, height: size }}
      className="rounded-full overflow-hidden bg-[#fbedeb] flex items-center justify-center shadow-xs shrink-0"
    >
      <svg viewBox="0 0 48 48" fill="none" className="w-full h-full">
        <circle cx="24" cy="24" r="24" fill="#fbe8e5" />
        {/* Shirt */}
        <path d="M14 44C14 38 18 35 24 35C30 35 34 38 34 44" fill="#ea580c" />
        {/* Hair curls */}
        <circle cx="15" cy="24" r="4.5" fill="#382116" />
        <circle cx="33" cy="24" r="4.5" fill="#382116" />
        {/* Neck */}
        <rect x="21.5" y="28" width="5" height="6" rx="2" fill="#ffd1b3" />
        {/* Head */}
        <ellipse cx="24" cy="21" rx="7" ry="8" fill="#ffd8be" />
        {/* Hair Front */}
        <path
          d="M16 20C15 14 19 11 24 11C29 11 33 14 32 20C30 17 28 15 24 16C20 15 17 17 16 20Z"
          fill="#382116"
        />
        {/* Eyes */}
        <circle cx="21.5" cy="21" r="0.9" fill="#2d3748" />
        <circle cx="26.5" cy="21" r="0.9" fill="#2d3748" />
        {/* Smile */}
        <path
          d="M22 24.8C23 25.8 25 25.8 26 24.8"
          stroke="#b46a48"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

// Avatar 5: Infant (Age 1)
export function AvatarInfant({ size = 52 }: { size?: number }) {
  return (
    <div
      style={{ width: size, height: size }}
      className="rounded-full overflow-hidden bg-[#e8f1f8] flex items-center justify-center shadow-xs shrink-0"
    >
      <svg viewBox="0 0 48 48" fill="none" className="w-full h-full">
        <circle cx="24" cy="24" r="24" fill="#e4eef6" />
        {/* Blue baby bib / romper */}
        <path d="M15 44C15 39 19 36 24 36C29 36 33 39 33 44" fill="#0284c7" />
        {/* Head */}
        <circle cx="24" cy="24" r="8.5" fill="#ffe2cd" />
        {/* Baby Hair Tuft */}
        <path
          d="M24 15.5C23 13.5 24.5 12 25.5 13C26.5 14 25.5 15.5 24 15.5Z"
          fill="#6b4423"
        />
        {/* Rosy cheeks */}
        <circle cx="19" cy="26" r="1.5" fill="#fda4af" opacity="0.6" />
        <circle cx="29" cy="26" r="1.5" fill="#fda4af" opacity="0.6" />
        {/* Eyes */}
        <circle cx="21" cy="23" r="1" fill="#2d3748" />
        <circle cx="27" cy="23" r="1" fill="#2d3748" />
        {/* Little mouth / pacifier */}
        <circle cx="24" cy="27" r="1.5" fill="#f43f5e" />
      </svg>
    </div>
  );
}
