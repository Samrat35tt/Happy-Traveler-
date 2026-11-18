import React from "react";

export type TravelerRoleType =
  | "baby"
  | "child_girl"
  | "child_boy"
  | "child"
  | "teen"
  | "adult_female"
  | "adult_male"
  | "grandmother"
  | "grandfather"
  | "senior";

export interface FamilyMemberLike {
  id?: string;
  name?: string;
  relationship?: string;
  category?: string;
  age?: number;
  ageBand?: string;
  gender?: "female" | "male" | "other";
}

const COMMON_FEMALE_NAMES = new Set([
  "emma", "sarah", "maya", "olivia", "sophia", "ava", "isabella", "mia", "charlotte",
  "amelia", "harper", "evelyn", "abigail", "emily", "elizabeth", "mila", "ella",
  "avery", "sofia", "camila", "aria", "scarlett", "victoria", "madison", "luna",
  "grace", "chloe", "penelope", "layla", "riley", "zoey", "nora", "lily", "eleanor",
  "hannah", "lillian", "addison", "aubrey", "ellie", "stella", "natalie", "zoe",
  "leah", "hazel", "violet", "aurora", "savannah", "audrey", "brooklyn", "bella",
  "claire", "skylar", "lucy", "paisley", "everly", "anna", "caroline", "nova",
  "genesis", "emilia", "kennedy", "samantha", "maya", "willow", "kinsley", "naomi",
  "aaliyah", "elena", "sarah", "ariana", "allison", "gabriella", "alice", "madelyn",
  "cora", "ruby", "eva", "serenity", "autumn", "adeline", "hailey", "gianna",
  "valentina", "isla", "eliana", "quinn", "nevaeh", "ivy", "sadie", "piper",
  "lydia", "alexa", "josephine", "emery", "julia", "delilah", "arianna", "vivian",
  "kaylee", "sophie", "brielle", "madeline", "peyto", "rachel", "mary", "grandma",
  "grandmother", "nana", "granny", "mom", "mother", "wife", "sister", "daughter"
]);

const COMMON_MALE_NAMES = new Set([
  "levi", "leo", "liam", "noah", "oliver", "elija", "william", "james", "benjamin",
  "lucas", "henry", "alexander", "mason", "michael", "ethan", "daniel", "jacob",
  "logan", "jackson", "sebastian", "jack", "aidan", "owen", "samuel", "matthew",
  "joseph", "john", "david", "wyatt", "carter", "julian", "luke", "grayson",
  "isaac", "jayden", "theodore", "gabriel", "anthony", "dylan", "leo", "lincoln",
  "jaxon", "asher", "christopher", "josiah", "andrew", "thomas", "joshua", "ezra",
  "hudson", "charles", "caleb", "isaiah", "ryan", "nathan", "adrian", "christian",
  "maverick", "colton", "elias", "aaron", "eli", "landon", "jonathan", "nolan",
  "hunter", "cameron", "connor", "santiago", "jeremiah", "ezekiel", "angel",
  "roman", "easton", "miles", "robert", "jameson", "nicholas", "greyson", "cooper",
  "ian", "carson", "axel", "jaxson", "dominic", "leonardo", "luca", "austin",
  "jordan", "adam", "xavier", "jose", "jace", "everett", "declan", "evan",
  "kayden", "parker", "wesley", "kai", "brayden", "dad", "father", "husband",
  "brother", "son", "grandpa", "grandfather", "papa", "granddad"
]);

/**
 * Accurately detects traveler archetype, display relationship, and age band
 */
export function resolveTravelerMetadata(member: FamilyMemberLike): {
  roleType: TravelerRoleType;
  displayRelationship: string;
  displayAgeBand: string;
  displayAge: string;
} {
  const name = String(member.name || "").trim().toLowerCase();
  const rel = String(member.relationship || "").trim().toLowerCase();
  const cat = String(member.category || "").trim().toUpperCase();
  const age = typeof member.age === "number" ? member.age : null;

  // 1. Check for Grandmother / Elderly Woman
  const isGrandmother =
    name.includes("grandmother") ||
    name.includes("grandma") ||
    name.includes("nana") ||
    name.includes("granny") ||
    rel.includes("grandmother") ||
    rel.includes("grandma") ||
    (age !== null && age >= 65 && COMMON_FEMALE_NAMES.has(name.split(" ")[0]));

  if (isGrandmother) {
    return {
      roleType: "grandmother",
      displayRelationship: "Grandmother",
      displayAgeBand: "Senior (65+y)",
      displayAge: age !== null ? `${age}y` : "Senior",
    };
  }

  // 2. Check for Grandfather / Elderly Man
  const isGrandfather =
    name.includes("grandfather") ||
    name.includes("grandpa") ||
    name.includes("papa") ||
    name.includes("granddad") ||
    rel.includes("grandfather") ||
    rel.includes("grandpa") ||
    (age !== null && age >= 65 && (COMMON_MALE_NAMES.has(name.split(" ")[0]) || !COMMON_FEMALE_NAMES.has(name.split(" ")[0])));

  if (isGrandfather) {
    return {
      roleType: "grandfather",
      displayRelationship: "Grandfather",
      displayAgeBand: "Senior (65+y)",
      displayAge: age !== null ? `${age}y` : "Senior",
    };
  }

  // General Senior (age >= 65)
  if ((age !== null && age >= 65) || cat === "SENIOR") {
    const isFemale = COMMON_FEMALE_NAMES.has(name.split(" ")[0]);
    return {
      roleType: isFemale ? "grandmother" : "grandfather",
      displayRelationship: isFemale ? "Grandmother" : "Grandfather",
      displayAgeBand: "Senior (65+y)",
      displayAge: age !== null ? `${age}y` : "Senior",
    };
  }

  // 3. Check for Infant / Baby (under 2)
  if (
    (age !== null && age < 2) ||
    cat === "INFANT" ||
    rel === "infant" ||
    name.includes("baby") ||
    name.includes("infant")
  ) {
    return {
      roleType: "baby",
      displayRelationship: "Infant",
      displayAgeBand: "Infant (0-2y)",
      displayAge: age !== null ? `${age}y` : "Infant",
    };
  }

  // 4. Check for Toddler (age 2 - 3)
  if (age !== null && age >= 2 && age < 4) {
    const firstName = name.split(" ")[0];
    const isBoy = COMMON_MALE_NAMES.has(firstName);
    const isGirl = COMMON_FEMALE_NAMES.has(firstName);
    return {
      roleType: isGirl ? "child_girl" : isBoy ? "child_boy" : "child",
      displayRelationship: isGirl ? "Toddler (Girl)" : isBoy ? "Toddler (Boy)" : "Toddler",
      displayAgeBand: "Toddler (2-4y)",
      displayAge: `${age}y`,
    };
  }

  // 5. Check for Child (age 4 - 12)
  if ((age !== null && age >= 4 && age < 13) || cat === "CHILD" || rel === "child") {
    const firstName = name.split(" ")[0];
    const isGirl = COMMON_FEMALE_NAMES.has(firstName);
    const isBoy = COMMON_MALE_NAMES.has(firstName);
    return {
      roleType: isGirl ? "child_girl" : isBoy ? "child_boy" : "child",
      displayRelationship: isGirl ? "Child (Girl)" : isBoy ? "Child (Boy)" : "Child",
      displayAgeBand: "Child (4-12y)",
      displayAge: age !== null ? `${age}y` : "Child",
    };
  }

  // 6. Check for Teen (age 13 - 17)
  if ((age !== null && age >= 13 && age < 18) || member.ageBand === "teen_13_17") {
    return {
      roleType: "teen",
      displayRelationship: "Teen",
      displayAgeBand: "Teen (13-17y)",
      displayAge: age !== null ? `${age}y` : "Teen",
    };
  }

  // 7. Check for Adult (age 18 - 64)
  const firstName = name.split(" ")[0];
  const isFemaleAdult =
    COMMON_FEMALE_NAMES.has(firstName) ||
    name.includes("mom") ||
    name.includes("mother") ||
    name.includes("wife") ||
    rel.includes("mother") ||
    rel.includes("wife");

  const isMaleAdult =
    COMMON_MALE_NAMES.has(firstName) ||
    name.includes("dad") ||
    name.includes("father") ||
    name.includes("husband") ||
    rel.includes("father") ||
    rel.includes("husband");

  if (isFemaleAdult) {
    return {
      roleType: "adult_female",
      displayRelationship: rel.includes("partner") ? "Partner" : "Adult (Female)",
      displayAgeBand: "Adult (18-64y)",
      displayAge: age !== null ? `${age}y` : "Adult",
    };
  }

  return {
    roleType: isMaleAdult ? "adult_male" : "adult_male",
    displayRelationship: rel.includes("partner") ? "Partner" : "Adult",
    displayAgeBand: "Adult (18-64y)",
    displayAge: age !== null ? `${age}y` : "Adult",
  };
}

/**
 * Beautiful, handcrafted, high-fidelity SVGs for every family traveler archetype
 */
export function FamilyTravelerAvatar({
  member,
  size = 56,
  className = "",
}: {
  member: FamilyMemberLike;
  size?: number;
  className?: string;
}) {
  const { roleType } = resolveTravelerMetadata(member);

  switch (roleType) {
    // 👶 1. INFANT / BABY
    case "baby":
      return (
        <div
          style={{ width: size, height: size }}
          className={`rounded-full bg-gradient-to-b from-amber-50 to-orange-100/80 border-2 border-amber-200 flex items-center justify-center shrink-0 shadow-xs ${className}`}
        >
          <svg width={size * 0.62} height={size * 0.62} viewBox="0 0 32 32" fill="none">
            {/* Baby Head */}
            <circle cx="16" cy="15" r="9" fill="#FDE68A" stroke="#D97706" strokeWidth="1.8" />
            {/* Cute Hair Tuft */}
            <path d="M16 6C15 4 17 3 18 4.5C18.5 5.5 17.5 6 16 6Z" fill="#B45309" />
            {/* Rosy Cheeks */}
            <circle cx="11.5" cy="17" r="1.5" fill="#FCA5A5" opacity="0.8" />
            <circle cx="20.5" cy="17" r="1.5" fill="#FCA5A5" opacity="0.8" />
            {/* Joyful Eyes */}
            <path d="M12 14C12.5 13 14 13 14.5 14" stroke="#92400E" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M17.5 14C18 13 19.5 13 20 14" stroke="#92400E" strokeWidth="1.8" strokeLinecap="round" />
            {/* Cute Baby Pacifier */}
            <circle cx="16" cy="19.5" r="3" fill="#F59E0B" stroke="#B45309" strokeWidth="1.4" />
            <circle cx="16" cy="19.5" r="1.2" fill="#FEF3C7" />
            <path d="M14.5 22.5C14.5 24 17.5 24 17.5 22.5" stroke="#B45309" strokeWidth="1.4" strokeLinecap="round" />
            {/* Small Baby Bib */}
            <path d="M11 23C11 27 21 27 21 23C21 21.5 11 21.5 11 23Z" fill="#FBBF24" stroke="#D97706" strokeWidth="1.2" />
          </svg>
        </div>
      );

    // 👧 2. CHILD GIRL (e.g. Emma, Maya)
    case "child_girl":
      return (
        <div
          style={{ width: size, height: size }}
          className={`rounded-full bg-gradient-to-b from-rose-50 to-pink-100 border-2 border-pink-200 flex items-center justify-center shrink-0 shadow-xs ${className}`}
        >
          <svg width={size * 0.68} height={size * 0.68} viewBox="0 0 32 32" fill="none">
            {/* Pigtails / Hair Bun Ribbons */}
            <circle cx="7" cy="13" r="3" fill="#BE185D" />
            <circle cx="25" cy="13" r="3" fill="#BE185D" />
            <circle cx="8" cy="13" r="1.5" fill="#F472B6" />
            <circle cx="24" cy="13" r="1.5" fill="#F472B6" />
            {/* Hair Back */}
            <circle cx="16" cy="16" r="10" fill="#9D174D" />
            {/* Face */}
            <circle cx="16" cy="17" r="7.5" fill="#FED7AA" />
            {/* Hair Bangs */}
            <path d="M9.5 14.5C11.5 11.5 20.5 11.5 22.5 14.5C21 12 11 12 9.5 14.5Z" fill="#831843" />
            {/* Eyes */}
            <circle cx="13.5" cy="16.5" r="1.2" fill="#4A044E" />
            <circle cx="18.5" cy="16.5" r="1.2" fill="#4A044E" />
            {/* Cute Smile */}
            <path d="M14 19.5C15 21 17 21 18 19.5" stroke="#BE123C" strokeWidth="1.6" strokeLinecap="round" />
            {/* Blush */}
            <circle cx="11.5" cy="18.5" r="1.2" fill="#FDA4AF" opacity="0.9" />
            <circle cx="20.5" cy="18.5" r="1.2" fill="#FDA4AF" opacity="0.9" />
          </svg>
        </div>
      );

    // 👦 3. CHILD BOY (e.g. Levi, Leo)
    case "child_boy":
    case "child":
      return (
        <div
          style={{ width: size, height: size }}
          className={`rounded-full bg-gradient-to-b from-sky-50 to-blue-100 border-2 border-blue-200 flex items-center justify-center shrink-0 shadow-xs ${className}`}
        >
          <svg width={size * 0.68} height={size * 0.68} viewBox="0 0 32 32" fill="none">
            {/* Baseball Cap Base */}
            <path d="M9 13C9 8.5 23 8.5 23 13L25.5 14.5C23.5 14 11 14 6.5 14.5L9 13Z" fill="#2563EB" />
            {/* Cap Visor */}
            <path d="M6 14.5C12 13 20 13 26 14.5C24 16 8 16 6 14.5Z" fill="#1D4ED8" />
            {/* Boy Face */}
            <circle cx="16" cy="18" r="7.5" fill="#FED7AA" />
            {/* Eyes */}
            <circle cx="13" cy="17.5" r="1.2" fill="#1E3A8A" />
            <circle cx="19" cy="17.5" r="1.2" fill="#1E3A8A" />
            {/* Boyish Smile */}
            <path d="M13.5 20.5C14.5 22 17.5 22 18.5 20.5" stroke="#1E40AF" strokeWidth="1.6" strokeLinecap="round" />
            {/* Cheerful Freckles */}
            <circle cx="12" cy="19" r="0.6" fill="#EA580C" opacity="0.7" />
            <circle cx="20" cy="19" r="0.6" fill="#EA580C" opacity="0.7" />
          </svg>
        </div>
      );

    // 🎧 4. TEEN (13 - 17)
    case "teen":
      return (
        <div
          style={{ width: size, height: size }}
          className={`rounded-full bg-gradient-to-b from-indigo-50 to-purple-100 border-2 border-indigo-200 flex items-center justify-center shrink-0 shadow-xs ${className}`}
        >
          <svg width={size * 0.68} height={size * 0.68} viewBox="0 0 32 32" fill="none">
            {/* Headphone Band */}
            <path d="M8 17C8 9.5 24 9.5 24 17" stroke="#4F46E5" strokeWidth="2.4" strokeLinecap="round" />
            {/* Teen Hair */}
            <path d="M10 16C10 11 22 10 22 16C22 13 10 13 10 16Z" fill="#312E81" />
            {/* Teen Face */}
            <circle cx="16" cy="17" r="7" fill="#FED7AA" />
            {/* Headphone Cushions */}
            <rect x="6.5" y="14" width="3.5" height="6.5" rx="1.75" fill="#4338CA" />
            <rect x="22" y="14" width="3.5" height="6.5" rx="1.75" fill="#4338CA" />
            {/* Eyes */}
            <circle cx="13.5" cy="16.5" r="1.1" fill="#1E1B4B" />
            <circle cx="18.5" cy="16.5" r="1.1" fill="#1E1B4B" />
            {/* Calm Smile */}
            <path d="M14 20C15 21 17 21 18 20" stroke="#312E81" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </div>
      );

    // 👵 5. GRANDMOTHER (Elderly Female, bun hair, glasses)
    case "grandmother":
      return (
        <div
          style={{ width: size, height: size }}
          className={`rounded-full bg-gradient-to-b from-purple-50 to-fuchsia-100 border-2 border-purple-200 flex items-center justify-center shrink-0 shadow-xs ${className}`}
        >
          <svg width={size * 0.72} height={size * 0.72} viewBox="0 0 32 32" fill="none">
            {/* Classic Hair Bun on top */}
            <circle cx="16" cy="6.5" r="4.2" fill="#9CA3AF" stroke="#6B7280" strokeWidth="1.4" />
            {/* Pearl Pin in Bun */}
            <circle cx="18.5" cy="5.5" r="1.2" fill="#F3F4F6" />
            {/* Voluminous Gray Curls / Hair */}
            <circle cx="16" cy="16" r="9.5" fill="#D1D5DB" stroke="#9CA3AF" strokeWidth="1.2" />
            {/* Grandmother Face */}
            <circle cx="16" cy="17" r="7.5" fill="#FED7AA" />
            {/* Silver Spectacles / Glasses */}
            <circle cx="13" cy="16" r="2.8" stroke="#7C3AED" strokeWidth="1.6" fill="#EDE9FE" fillOpacity="0.4" />
            <circle cx="19" cy="16" r="2.8" stroke="#7C3AED" strokeWidth="1.6" fill="#EDE9FE" fillOpacity="0.4" />
            <line x1="15.8" y1="16" x2="16.2" y2="16" stroke="#7C3AED" strokeWidth="1.6" />
            {/* Kind Eyes Behind Glasses */}
            <circle cx="13" cy="16" r="0.9" fill="#5B21B6" />
            <circle cx="19" cy="16" r="0.9" fill="#5B21B6" />
            {/* Warm Grandmotherly Smile */}
            <path d="M13.5 20.5C14.5 22 17.5 22 18.5 20.5" stroke="#7C3AED" strokeWidth="1.6" strokeLinecap="round" />
            {/* Rosy Cheeks */}
            <circle cx="10.5" cy="18.5" r="1.4" fill="#F472B6" opacity="0.6" />
            <circle cx="21.5" cy="18.5" r="1.4" fill="#F472B6" opacity="0.6" />
            {/* Pearl Necklace hint */}
            <circle cx="14" cy="24.5" r="0.9" fill="#F9FAFB" stroke="#9CA3AF" strokeWidth="0.5" />
            <circle cx="16" cy="25" r="1.1" fill="#F9FAFB" stroke="#9CA3AF" strokeWidth="0.5" />
            <circle cx="18" cy="24.5" r="0.9" fill="#F9FAFB" stroke="#9CA3AF" strokeWidth="0.5" />
          </svg>
        </div>
      );

    // 👴 6. GRANDFATHER (Elderly Male, glasses, mustache)
    case "grandfather":
    case "senior":
      return (
        <div
          style={{ width: size, height: size }}
          className={`rounded-full bg-gradient-to-b from-stone-50 to-emerald-100 border-2 border-emerald-200 flex items-center justify-center shrink-0 shadow-xs ${className}`}
        >
          <svg width={size * 0.72} height={size * 0.72} viewBox="0 0 32 32" fill="none">
            {/* Classic Gray Side-hair / Balding top */}
            <path d="M8 17C8 10 24 10 24 17" stroke="#9CA3AF" strokeWidth="3" strokeLinecap="round" />
            <circle cx="16" cy="12" r="5" fill="#FED7AA" />
            {/* Grandfather Face */}
            <circle cx="16" cy="17" r="7.5" fill="#FED7AA" />
            {/* Vintage Spectacles / Glasses */}
            <rect x="10.5" y="13.5" width="4.8" height="4" rx="1.5" stroke="#047857" strokeWidth="1.6" fill="#D1FAE5" fillOpacity="0.4" />
            <rect x="16.7" y="13.5" width="4.8" height="4" rx="1.5" stroke="#047857" strokeWidth="1.6" fill="#D1FAE5" fillOpacity="0.4" />
            <line x1="15.3" y1="15.5" x2="16.7" y2="15.5" stroke="#047857" strokeWidth="1.6" />
            {/* Wise Eyes */}
            <circle cx="13" cy="15.5" r="0.9" fill="#064E3B" />
            <circle cx="19" cy="15.5" r="0.9" fill="#064E3B" />
            {/* Classic Mustache */}
            <path d="M12.5 19.5C14.5 18.5 15.5 20 16 19.5C16.5 20 17.5 18.5 19.5 19.5C18.5 21 13.5 21 12.5 19.5Z" fill="#9CA3AF" stroke="#6B7280" strokeWidth="0.8" />
            {/* Gentle Smile Under Mustache */}
            <path d="M14 21.5C15 22.2 17 22.2 18 21.5" stroke="#065F46" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
        </div>
      );

    // 👩 7. ADULT FEMALE (Mother / Partner)
    case "adult_female":
      return (
        <div
          style={{ width: size, height: size }}
          className={`rounded-full bg-gradient-to-b from-pink-50 to-rose-100 border-2 border-rose-200 flex items-center justify-center shrink-0 shadow-xs ${className}`}
        >
          <svg width={size * 0.68} height={size * 0.68} viewBox="0 0 32 32" fill="none">
            {/* Flowing Hair Back */}
            <path d="M9 16C9 9 23 9 23 16C23 21 21 24 21 24L11 24C11 24 9 21 9 16Z" fill="#92400E" />
            {/* Face */}
            <circle cx="16" cy="16.5" r="7" fill="#FED7AA" />
            {/* Modern Hair Waves */}
            <path d="M9.5 14C11 10 21 10 22.5 14C20 11.5 12 11.5 9.5 14Z" fill="#78350F" />
            {/* Eyes */}
            <circle cx="13.5" cy="16" r="1.1" fill="#451A03" />
            <circle cx="18.5" cy="16" r="1.1" fill="#451A03" />
            {/* Warm Friendly Smile */}
            <path d="M14 19C15 20.5 17 20.5 18 19" stroke="#E11D48" strokeWidth="1.6" strokeLinecap="round" />
            {/* Small Earring */}
            <circle cx="9" cy="17.5" r="1" fill="#F59E0B" />
            <circle cx="23" cy="17.5" r="1" fill="#F59E0B" />
          </svg>
        </div>
      );

    // 👨 8. ADULT MALE (Father / Partner)
    case "adult_male":
    default:
      return (
        <div
          style={{ width: size, height: size }}
          className={`rounded-full bg-gradient-to-b from-blue-50 to-indigo-100 border-2 border-blue-200 flex items-center justify-center shrink-0 shadow-xs ${className}`}
        >
          <svg width={size * 0.68} height={size * 0.68} viewBox="0 0 32 32" fill="none">
            {/* Hair Cut */}
            <path d="M10 14C10 9 22 9 22 14C22 11.5 10 11.5 10 14Z" fill="#1E293B" />
            {/* Face */}
            <circle cx="16" cy="16.5" r="7" fill="#FED7AA" />
            {/* Neat Side Part Hair */}
            <path d="M9.5 13C12 9.5 21 10 22.5 13.5C20 11 12 11 9.5 13Z" fill="#0F172A" />
            {/* Eyes */}
            <circle cx="13.5" cy="16" r="1.1" fill="#0F172A" />
            <circle cx="18.5" cy="16" r="1.1" fill="#0F172A" />
            {/* Confident Smile */}
            <path d="M14 19.5C15 20.8 17 20.8 18 19.5" stroke="#1E3A8A" strokeWidth="1.6" strokeLinecap="round" />
            {/* Neat Collar */}
            <path d="M13 23.5L16 26L19 23.5" stroke="#3B82F6" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </div>
      );
  }
}
