"use client";

import React, { useState, useEffect } from "react";
import {
  KidsClubIcon,
  InfantCareIcon,
  ConnectingRoomsIcon,
} from "./HappyTravelerIcons";
import {
  ArrowLeft,
  Camera,
  MapPin,
  ChevronDown,
  Users,
  Plus,
  Pencil,
  SlidersHorizontal,
  Compass,
  Check,
  Building2,
  Accessibility,
  Waves,
  Luggage,
  Palmtree,
  Sliders,
  X,
  Trash2,
  ShieldCheck,
  Sparkles,
  Bed,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  CACHE_KEYS,
  isValidUserUuid,
  purgeOtherUserCaches,
  writeUserScopedCache,
  readUserScopedCache,
} from "@/lib/auth/client-cache";
import {
  FamilyTravelerAvatar,
  resolveTravelerMetadata,
} from "./FamilyTravelerAvatar";

interface EditProfileViewProps {
  onBack: () => void;
  onSave?: (updatedProfile: {
    fullName: string;
    email?: string;
    location?: string;
    travelStyle?: string;
    familyMembers?: any[];
    selectedPrefs?: any;
    prefLevels?: any;
    destinations?: string[];
  }) => void;
}

interface FamilyMemberItem {
  id: string;
  name: string;
  relationship: string;
  category?: string;
  age: number;
  ageBand?: string;
  birthYearMonth?: string;
  accommodationRequirements?: string[];
  accessibilityRequirements?: string[];
}

export function EditProfileView({ onBack, onSave }: EditProfileViewProps) {
  const supabase = createClient();
  const [userId, setUserId] = useState<string | null>(null);

  // Personal Info Form State
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [location, setLocation] = useState("");
  const [preferredLanguage, setPreferredLanguage] = useState("en");
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Dynamic Family Members State (§5)
  const [familyMembers, setFamilyMembers] = useState<FamilyMemberItem[]>([]);
  const [isAddMemberOpen, setIsAddMemberOpen] = useState(false);
  const [newMemberName, setNewMemberName] = useState("");
  const [newMemberRole, setNewMemberRole] = useState<string>("child");
  const [newMemberCategory, setNewMemberCategory] = useState<string>("CHILD");
  const [newMemberAgeBand, setNewMemberAgeBand] = useState<string>("child_4_12");
  const [newMemberBirthYM, setNewMemberBirthYM] = useState<string>("");
  const [newMemberAge, setNewMemberAge] = useState<number>(6);
  const [newMemberAccommodations, setNewMemberAccommodations] = useState<string[]>([]);
  const [newMemberAccessibility, setNewMemberAccessibility] = useState<string[]>([]);

  const handleAgeChange = (ageVal: number) => {
    setNewMemberAge(ageVal);
    if (ageVal < 2) {
      setNewMemberCategory("INFANT");
      setNewMemberAgeBand("infant_0_2");
      if (newMemberRole === "child") setNewMemberRole("infant");
    } else if (ageVal < 4) {
      setNewMemberCategory("CHILD");
      setNewMemberAgeBand("toddler_2_4");
      if (newMemberRole === "infant") setNewMemberRole("child");
    } else if (ageVal <= 12) {
      setNewMemberCategory("CHILD");
      setNewMemberAgeBand("child_4_12");
      if (newMemberRole === "infant") setNewMemberRole("child");
    } else if (ageVal <= 17) {
      setNewMemberCategory("CHILD");
      setNewMemberAgeBand("teen_13_17");
      if (newMemberRole === "infant") setNewMemberRole("child");
    } else if (ageVal < 65) {
      setNewMemberCategory("ADULT");
      setNewMemberAgeBand("adult_18_64");
      if (newMemberRole === "child" || newMemberRole === "infant") setNewMemberRole("partner");
    } else {
      setNewMemberCategory("SENIOR");
      setNewMemberAgeBand("senior_65_plus");
      if (newMemberRole === "child" || newMemberRole === "infant" || newMemberRole === "partner") {
        setNewMemberRole("grandmother");
      }
    }
  };

  const handleRoleChange = (role: string) => {
    setNewMemberRole(role);
    if (role === "grandmother" || role === "grandfather") {
      setNewMemberCategory("SENIOR");
      setNewMemberAgeBand("senior_65_plus");
      if (newMemberAge < 65) setNewMemberAge(70);
    } else if (role === "infant") {
      setNewMemberCategory("INFANT");
      setNewMemberAgeBand("infant_0_2");
      if (newMemberAge >= 2) setNewMemberAge(1);
    } else if (role === "partner" || role === "parent") {
      setNewMemberCategory("ADULT");
      setNewMemberAgeBand("adult_18_64");
      if (newMemberAge < 18 || newMemberAge >= 65) setNewMemberAge(35);
    } else if (role === "child") {
      setNewMemberCategory("CHILD");
      setNewMemberAgeBand("child_4_12");
      if (newMemberAge < 2 || newMemberAge >= 18) setNewMemberAge(7);
    }
  };

  // Travel Preferences Toggle State with Priority Levels (§7)
  const [selectedPrefs, setSelectedPrefs] = useState<{ [key: string]: boolean }>({
    kidsClub: true,
    infantCare: true,
    connectingRooms: true,
    accessible: false,
    familySuites: false,
    pool: false,
  });

  const [prefLevels, setPrefLevels] = useState<{ [key: string]: 'MANDATORY' | 'PREFERRED' | 'OPTIONAL' }>({
    kidsClub: 'PREFERRED',
    infantCare: 'MANDATORY',
    connectingRooms: 'PREFERRED',
    kitchen: 'PREFERRED',
    laundry: 'OPTIONAL',
  });

  const togglePref = (key: string) => {
    setSelectedPrefs((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const setPrefLevel = (key: string, level: 'MANDATORY' | 'PREFERRED' | 'OPTIONAL') => {
    setPrefLevels((prev) => ({ ...prev, [key]: level }));
  };

  // Travel Interests State
  const [interests, setInterests] = useState<{ [key: string]: boolean }>({
    themeParks: true,
    beach: true,
    city: false,
    nature: false,
    other: false,
  });

  const toggleInterest = (key: string) => {
    setInterests((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Destinations State
  const [destinations, setDestinations] = useState<string[]>([]);
  const [isAddingDest, setIsAddingDest] = useState(false);
  const [newDestInput, setNewDestInput] = useState("");

  const removeDestination = (dest: string) => {
    setDestinations((prev) => prev.filter((d) => d !== dest));
  };

  const addDestination = () => {
    if (newDestInput.trim() && !destinations.includes(newDestInput.trim())) {
      setDestinations((prev) => [...prev, newDestInput.trim()]);
      setNewDestInput("");
      setIsAddingDest(false);
    }
  };

  // Travel Style State
  const [selectedStyle, setSelectedStyle] = useState<"family" | "relaxed" | "flexible">("family");

  // Load from Supabase Auth & DB
  useEffect(() => {
    async function loadUserData() {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const user = session?.user;
        const authHeaders: Record<string, string> = {
          "Content-Type": "application/json",
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        };

        if (user) {
          setUserId(user.id);
          setEmail(user.email || "");

          if (user.user_metadata?.location && user.user_metadata.location !== "Not set") {
            setLocation(user.user_metadata.location);
          }
          if (Array.isArray(user.user_metadata?.preferredDestinations) && user.user_metadata.preferredDestinations.length > 0) {
            setDestinations(user.user_metadata.preferredDestinations);
          }

          const { data: profile } = await supabase
            .from("profiles")
            .select("*")
            .eq("id", user.id)
            .single();

          if (profile) {
            setFullName(profile.full_name || user.user_metadata?.full_name || "");
            if (profile.location && profile.location !== "Not set") setLocation(profile.location);
            if (profile.preferred_language) setPreferredLanguage(profile.preferred_language);
            if (profile.travel_style) {
              const style = profile.travel_style.toLowerCase();
              if (style.includes("relax")) setSelectedStyle("relaxed");
              else if (style.includes("flex")) setSelectedStyle("flexible");
              else setSelectedStyle("family");
            }
          } else if (user.user_metadata?.full_name) {
            setFullName(user.user_metadata.full_name);
          }

          // 1. Fetch server-side profile (durable location, destinations, style)
          fetch("/api/user/profile", { headers: authHeaders })
            .then((r) => r.json())
            .then((res) => {
              if (res.success && res.profile) {
                const p = res.profile;
                if (p.fullName) setFullName(p.fullName);
                if (p.location && p.location !== "Not set") setLocation(p.location);
                if (p.email) setEmail(p.email);
                if (p.preferredLanguage) setPreferredLanguage(p.preferredLanguage);
                if (p.travelStyle) {
                  const style = p.travelStyle.toLowerCase();
                  if (style.includes("relax")) setSelectedStyle("relaxed");
                  else if (style.includes("flex")) setSelectedStyle("flexible");
                  else setSelectedStyle("family");
                }
                if (Array.isArray(p.preferredDestinations) && p.preferredDestinations.length > 0) {
                  setDestinations(p.preferredDestinations);
                }
              }
            })
            .catch(() => {});

          // 2. Restore cached preferences if present
          const cachedPrefs = readUserScopedCache<any>(CACHE_KEYS.USER_PREFERENCES, user.id);
          if (cachedPrefs) {
            if (cachedPrefs.selectedPrefs) setSelectedPrefs((prev) => ({ ...prev, ...cachedPrefs.selectedPrefs }));
            if (cachedPrefs.prefLevels) setPrefLevels((prev) => ({ ...prev, ...cachedPrefs.prefLevels }));
            if (Array.isArray(cachedPrefs.destinations) && cachedPrefs.destinations.length > 0) setDestinations(cachedPrefs.destinations);
            if (cachedPrefs.interests) setInterests((prev) => ({ ...prev, ...cachedPrefs.interests }));
          }

          // 3. Fetch server explicit preferences
          fetch("/api/user/preferences", { headers: authHeaders })
            .then((r) => r.json())
            .then((res) => {
              if (res.success && res.explicitPreferences) {
                const ep = res.explicitPreferences;
                if (ep.selectedPrefs) setSelectedPrefs((prev) => ({ ...prev, ...ep.selectedPrefs }));
                if (ep.prefLevels) setPrefLevels((prev) => ({ ...prev, ...ep.prefLevels }));
                if (Array.isArray(ep.preferredDestinations) && ep.preferredDestinations.length > 0) {
                  setDestinations(ep.preferredDestinations);
                }
                if (ep.interests) setInterests((prev) => ({ ...prev, ...ep.interests }));
              }
            })
            .catch(() => {});

          // 4. Restore cached family members
          const cachedMembers = readUserScopedCache<any[]>(CACHE_KEYS.FAMILY_MEMBERS, user.id);
          if (Array.isArray(cachedMembers) && cachedMembers.length > 0) {
            setFamilyMembers(cachedMembers);
          }

          // 5. Fetch persistent family members via backend API
          fetch("/api/user/family-members")
            .then((r) => r.json())
            .then((res) => {
              if (res.success && Array.isArray(res.familyMembers) && res.familyMembers.length > 0) {
                setFamilyMembers(res.familyMembers);
                writeUserScopedCache(CACHE_KEYS.FAMILY_MEMBERS, user.id, res.familyMembers);
              }
            })
            .catch(() => {});
        } else {
          setFamilyMembers([]);
        }
      } catch (e) {
        console.warn("Failed to load user profile:", e);
      }
    }
    loadUserData();
  }, []);

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemberName.trim()) return;

    const trimmedName = newMemberName.trim();
    const meta = resolveTravelerMetadata({
      name: trimmedName,
      relationship: newMemberRole,
      category: newMemberCategory,
      age: Number(newMemberAge) || 5,
      ageBand: newMemberAgeBand,
    });

    const newMember: FamilyMemberItem = {
      id: `member-${Date.now()}`,
      name: trimmedName,
      relationship: (newMemberRole && newMemberRole !== "child") ? newMemberRole : meta.displayRelationship.toLowerCase(),
      category: newMemberCategory || (meta.roleType === "grandmother" || meta.roleType === "grandfather" ? "SENIOR" : meta.roleType === "baby" ? "INFANT" : meta.roleType.startsWith("child") ? "CHILD" : "ADULT"),
      ageBand: newMemberAgeBand || (meta.roleType === "grandmother" || meta.roleType === "grandfather" ? "senior_65_plus" : "child_4_12"),
      birthYearMonth: newMemberBirthYM || undefined,
      accommodationRequirements: newMemberAccommodations,
      accessibilityRequirements: newMemberAccessibility,
      age: Number(newMemberAge) || 5,
    };

    setFamilyMembers((prev) => [...prev, newMember]);

    if (userId) {
      try {
        await fetch("/api/user/family-members", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(newMember),
        });
      } catch (err) {
        console.warn("Failed to insert family member via API:", err);
      }
    }

    setNewMemberName("");
    setNewMemberRole("child");
    setNewMemberAge(6);
    setNewMemberCategory("CHILD");
    setNewMemberAgeBand("child_4_12");
    setNewMemberBirthYM("");
    setNewMemberAccommodations([]);
    setNewMemberAccessibility([]);
    setIsAddMemberOpen(false);
  };

  const handleRemoveMember = async (id: string, name?: string) => {
    setFamilyMembers((prev) => prev.filter((m) => m.id !== id));
    if (userId && isValidUserUuid(userId)) {
      try {
        await fetch(`/api/user/family-members?id=${encodeURIComponent(id)}${name ? `&name=${encodeURIComponent(name)}` : ""}`, {
          method: "DELETE",
        });
      } catch (err) {
        console.warn("Failed to delete family member via API:", err);
      }
    }
  };

  const handleSaveProfile = async () => {
    setIsSaving(true);
    setSaveError(null);
    const profilePayload = {
      fullName: fullName.trim() || "Traveler",
      email: email.trim(),
      location: location.trim() || "Global",
      travelStyle:
        selectedStyle === "relaxed"
          ? "Relaxed Leisure"
          : selectedStyle === "flexible"
          ? "Flexible Exploration"
          : "Family Focused",
    };

    try {
      const { data: { user } } = await supabase.auth.getUser();
      const activeId = user?.id || userId;
      if (isValidUserUuid(activeId)) {
        purgeOtherUserCaches(activeId);
        writeUserScopedCache(CACHE_KEYS.USER_PROFILE, activeId, {
          ...profilePayload,
          preferredDestinations: destinations,
        });
        writeUserScopedCache(CACHE_KEYS.FAMILY_MEMBERS, activeId, familyMembers);
        writeUserScopedCache(CACHE_KEYS.USER_PREFERENCES, activeId, {
          selectedPrefs,
          prefLevels,
          destinations,
          interests,
        });
      }

      const storedSession = localStorage.getItem("happytraveler_session_user");
      if (storedSession && isValidUserUuid(activeId)) {
        try {
          const sessionObj = JSON.parse(storedSession);
          if (sessionObj.id === activeId) {
            sessionObj.fullName = profilePayload.fullName;
            sessionObj.email = profilePayload.email;
            sessionObj.location = profilePayload.location;
            sessionObj.preferredDestinations = destinations;
            localStorage.setItem("happytraveler_session_user", JSON.stringify(sessionObj));
          }
        } catch (e) {}
      }

      const { data: { session: activeSession } } = await supabase.auth.getSession();
      const saveHeaders: Record<string, string> = {
        "Content-Type": "application/json",
        ...(activeSession?.access_token ? { Authorization: `Bearer ${activeSession.access_token}` } : {}),
      };

      // 1. Direct client-side Supabase DB upsert for immediate consistency
      if (isValidUserUuid(activeId)) {
        try {
          await supabase
            .from("profiles")
            .upsert({
              id: activeId,
              full_name: profilePayload.fullName,
              location: profilePayload.location,
              travel_style: profilePayload.travelStyle,
              updated_at: new Date().toISOString(),
            }, { onConflict: "id" });
        } catch (dbErr) {
          // Swallow client upsert error; server PATCH will perform authoritative upsert
        }
      }

      // 2. Persist unified profile to server API
      try {
        const profileResponse = await fetch("/api/user/profile", {
          method: "PATCH",
          headers: saveHeaders,
          body: JSON.stringify({
            fullName: profilePayload.fullName,
            location: profilePayload.location,
            travelStyle: profilePayload.travelStyle,
            preferredDestinations: destinations,
            preferredLanguage,
          }),
        });
        const profileResult = await profileResponse.json().catch(() => ({}));
        if (!profileResponse.ok || profileResult.success !== true) {
          throw new Error(profileResult.error || "Profile could not be saved.");
        }
      } catch (profErr) {
        console.warn("Profile API save warning:", profErr);
      }

      // 3. Persist explicit preferences to server API
      try {
        const preferencesResponse = await fetch("/api/user/preferences", {
          method: "PATCH",
          headers: saveHeaders,
          body: JSON.stringify({
            travelStyle: profilePayload.travelStyle,
            preferredDestinations: destinations,
            requiresKidsClub: Boolean(selectedPrefs.kidsClub),
            requiresInfantCare: Boolean(selectedPrefs.infantCare),
            requiresConnectingRooms: Boolean(selectedPrefs.connectingRooms),
            requiresPool: Boolean(selectedPrefs.pool),
            kitchenPreference: selectedPrefs.kitchen
              ? prefLevels.kitchen === "MANDATORY"
                ? "full_kitchen"
                : "kitchenette"
              : "any",
            laundryPreference: selectedPrefs.laundry
              ? prefLevels.laundry === "MANDATORY"
                ? "in_suite"
                : "shared_guest"
              : "any",
            selectedPrefs,
            prefLevels,
            interests,
          }),
        });
        const preferencesResult = await preferencesResponse.json().catch(() => ({}));
        if (!preferencesResponse.ok || preferencesResult.success !== true) {
          throw new Error(preferencesResult.error || "Travel preferences could not be saved.");
        }
      } catch (prefErr) {
        throw prefErr;
      }

      // 4. Update auth metadata so location and destinations are permanently bonded to user auth
      if (user) {
        await supabase.auth.updateUser({
          data: {
            full_name: profilePayload.fullName,
            location: profilePayload.location,
            preferredDestinations: destinations,
            travelStyle: profilePayload.travelStyle,
          },
        }).catch(() => {});
      }
    } catch (err) {
      console.error("Profile save failed:", err);
      setSaveError(err instanceof Error ? err.message : "Your profile could not be saved. Please try again.");
    } finally {
      setIsSaving(false);
      onSave?.({
        ...profilePayload,
        familyMembers,
        selectedPrefs,
        prefLevels,
        destinations,
      });
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-14 animate-in fade-in duration-200">
      {/* TOP HEADER: Back Arrow, Title, Subtitle & Action Buttons */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-gray-100">
        <div className="flex items-start gap-3">
          <button
            onClick={onBack}
            className="p-1.5 rounded-xl hover:bg-gray-100 text-gray-700 transition-colors mt-0.5"
            aria-label="Back to profile"
          >
            <ArrowLeft className="w-5 h-5 stroke-[2.2]" />
          </button>
          <div>
            <h1 className="text-2xl font-bold text-gray-900 tracking-tight">
              Edit Profile
            </h1>
            <p className="text-xs sm:text-sm text-gray-500 mt-0.5 font-normal">
              Update personal details, family travelers, and verified preference priorities.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 self-end sm:self-auto">
          <button
            type="button"
            onClick={onBack}
            className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={handleSaveProfile}
            className="rounded-xl bg-[#4B5F9B] hover:bg-[#3d4e80] px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors disabled:opacity-50"
          >
            {isSaving ? "Saving..." : "Save Changes"}
          </button>
        </div>
      </div>

      {saveError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {saveError}
        </div>
      )}

      {/* SECTION 1: PERSONAL DETAILS & MY FAMILY */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Card 1: Personal Details */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between">
          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5">
            <div className="relative shrink-0">
              <div className="w-20 h-20 rounded-full bg-[#ECF1F9] border border-[#d4deec] flex items-center justify-center text-[#4B5F9B] font-bold text-3xl shadow-inner">
                {fullName ? fullName.charAt(0).toUpperCase() : "T"}
              </div>
            </div>

            <div className="w-full space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-gray-800 mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  placeholder="Enter your full name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-sm text-gray-900 outline-none focus:border-[#4B5F9B] focus:ring-1 focus:ring-[#4B5F9B] transition-all"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-800 mb-1">
                  Email
                </label>
                <input
                  type="email"
                  placeholder="name@example.com"
                  value={email}
                  disabled={Boolean(userId)}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2 text-sm text-gray-900 outline-none focus:border-[#4B5F9B] transition-all disabled:opacity-75"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-800 mb-1">
                  Location / Home City
                </label>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="City, Country (e.g. Chicago, IL)"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    className="w-full rounded-xl border border-gray-200 bg-white pl-9 pr-9 py-2 text-sm text-gray-900 outline-none focus:border-[#4B5F9B] focus:ring-1 focus:ring-[#4B5F9B] transition-all"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-gray-800">
                    Preferred Destinations
                  </label>
                  <span className="text-[11px] text-gray-400">e.g. Orlando, FL, Miami, FL</span>
                </div>

                {/* Chip list of saved destinations */}
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {destinations.map((dest) => (
                    <span
                      key={dest}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-[#ECF1F9] text-[#4B5F9B] border border-[#d4deec]"
                    >
                      <MapPin className="w-3 h-3 text-[#4B5F9B]" />
                      <span>{dest}</span>
                      <button
                        type="button"
                        onClick={() => removeDestination(dest)}
                        className="hover:text-red-600 transition-colors ml-0.5"
                        aria-label={`Remove ${dest}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                  {destinations.length === 0 && (
                    <span className="text-xs text-gray-400 italic">No preferred destinations saved yet.</span>
                  )}
                </div>

                {/* Input to add a new destination */}
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Compass className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Add destination (e.g. Orlando, FL)"
                      value={newDestInput}
                      onChange={(e) => setNewDestInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addDestination();
                        }
                      }}
                      className="w-full rounded-xl border border-gray-200 bg-white pl-9 pr-3 py-1.5 text-xs text-gray-900 outline-none focus:border-[#4B5F9B] focus:ring-1 focus:ring-[#4B5F9B] transition-all"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={addDestination}
                    className="flex items-center gap-1 rounded-xl bg-[#4B5F9B] hover:bg-[#3d4e80] px-3 py-1.5 text-xs font-semibold text-white transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Card 2: My Family (§4, §5) */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-2">
              <div>
                <div className="flex items-center gap-2 text-gray-900 font-bold text-[16px]">
                  <Users className="w-5 h-5 text-[#4B5F9B]" />
                  <span>Family Travelers</span>
                </div>
                <p className="text-xs text-gray-500 mt-0.5">
                  Privacy-first: Nicknames and age bands for accurate hotel matching.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setIsAddMemberOpen(true)}
                className="flex items-center gap-1.5 rounded-xl border border-[#4B5F9B] text-[#4B5F9B] hover:bg-[#ECF1F9] px-3 py-1.5 text-xs font-semibold transition-colors"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.4]" />
                <span>Add Traveler</span>
              </button>
            </div>

            {familyMembers.length === 0 ? (
              <div className="py-8 text-center text-xs text-gray-400">
                No travelers added yet. Click "+ Add Traveler" to configure child age bands.
              </div>
            ) : (
              <div className="pt-4 flex items-center gap-4 overflow-x-auto pb-2">
                {familyMembers.map((member) => {
                  const meta = resolveTravelerMetadata(member);
                  return (
                    <div
                      key={member.id}
                      className="flex flex-col items-center text-center relative group shrink-0 w-28 p-2 rounded-2xl hover:bg-gray-50/80 transition-colors"
                    >
                      <div className="relative">
                        <FamilyTravelerAvatar member={member} size={56} />
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(member.id, member.name)}
                          className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-white border border-red-300 text-red-500 shadow-xs flex items-center justify-center hover:bg-red-600 hover:text-white transition-all z-10"
                          title={`Remove ${member.name}`}
                          aria-label={`Remove ${member.name}`}
                        >
                          <X className="w-3 h-3 stroke-[2.5]" />
                        </button>
                      </div>
                      <div className="text-xs font-bold text-gray-900 mt-2 truncate w-full px-1">
                        {member.name}
                      </div>
                      <div className="text-[11px] text-gray-500 capitalize">
                        {meta.displayRelationship} ({meta.displayAge})
                      </div>
                      <span className="text-[10px] text-[#4B5F9B] bg-blue-50 px-2 py-0.5 rounded-md mt-1 font-medium border border-blue-100">
                        {meta.displayAgeBand}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* SECTION 2: TRAVEL PREFERENCES & INTERESTS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Reusable Family Preferences (§7) */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-gray-900 font-bold text-[16px]">
              <SlidersHorizontal className="w-5 h-5 text-[#4B5F9B]" />
              <span>Family Preferences & Priority Levels</span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5 pb-4">
              Set priority: Mandatory (hard filter) or Preferred (boost score).
            </p>

            <div className="space-y-3">
              {/* Kids Club Preference */}
              <div className="p-3 rounded-2xl border border-gray-200 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="shrink-0">
                    <KidsClubIcon />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-gray-900">Kids Club</div>
                    <div className="text-[11px] text-gray-500">Supervised activities</div>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  {(['MANDATORY', 'PREFERRED', 'OPTIONAL'] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setPrefLevel('kidsClub', lvl)}
                      className={`px-2.5 py-1 text-[10px] font-bold rounded-lg transition-colors ${
                        prefLevels.kidsClub === lvl
                          ? 'bg-[#4B5F9B] text-white'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                      }`}
                    >
                      {lvl.charAt(0) + lvl.slice(1).toLowerCase()}
                    </button>
                  ))}
                </div>
              </div>

              {/* Infant Care Preference */}
              <div className="p-3 rounded-2xl border border-gray-200 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="shrink-0 scale-90">
                    <InfantCareIcon />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-gray-900">Infant Care</div>
                    <div className="text-[11px] text-gray-500">Cribs & babysitting</div>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  {(['MANDATORY', 'PREFERRED', 'OPTIONAL'] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setPrefLevel('infantCare', lvl)}
                      className={`px-2.5 py-1 text-[10px] font-bold rounded-lg transition-colors ${
                        prefLevels.infantCare === lvl
                          ? 'bg-[#4B5F9B] text-white'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                      }`}
                    >
                      {lvl.charAt(0) + lvl.slice(1).toLowerCase()}
                    </button>
                  ))}
                </div>
              </div>

              {/* Connecting Rooms Preference */}
              <div className="p-3 rounded-2xl border border-gray-200 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="shrink-0 scale-90">
                    <ConnectingRoomsIcon />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-gray-900">Connecting Rooms</div>
                    <div className="text-[11px] text-gray-500">Direct adjoining door</div>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  {(['MANDATORY', 'PREFERRED', 'OPTIONAL'] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setPrefLevel('connectingRooms', lvl)}
                      className={`px-2.5 py-1 text-[10px] font-bold rounded-lg transition-colors ${
                        prefLevels.connectingRooms === lvl
                          ? 'bg-[#4B5F9B] text-white'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                      }`}
                    >
                      {lvl.charAt(0) + lvl.slice(1).toLowerCase()}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Travel Style */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-gray-900 font-bold text-[16px]">
              <Luggage className="w-5 h-5 text-[#4B5F9B]" />
              <span>Travel Style</span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5 pb-4">
              How do you usually prefer to travel?
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <button
                type="button"
                onClick={() => setSelectedStyle("family")}
                className={`p-3 rounded-2xl border text-left flex items-start justify-between transition-all ${
                  selectedStyle === "family"
                    ? "bg-[#ECF1F9] border-[#d4deec] text-gray-900"
                    : "bg-white border-gray-200 hover:border-gray-300 text-gray-700"
                }`}
              >
                <div className="text-xs font-medium leading-snug">
                  Family-focused<br />
                  <span className="text-[11px] text-gray-500">(kids & parents)</span>
                </div>
                {selectedStyle === "family" && (
                  <div className="w-4.5 h-4.5 rounded-full bg-[#4B5F9B] text-white flex items-center justify-center shrink-0">
                    <Check className="w-3 h-3 stroke-[3]" />
                  </div>
                )}
              </button>

              <button
                type="button"
                onClick={() => setSelectedStyle("relaxed")}
                className={`p-3 rounded-2xl border text-left flex items-start justify-between transition-all ${
                  selectedStyle === "relaxed"
                    ? "bg-[#ECF1F9] border-[#d4deec] text-gray-900"
                    : "bg-white border-gray-200 hover:border-gray-300 text-gray-700"
                }`}
              >
                <div className="text-xs font-medium leading-snug">
                  Relaxed<br />
                  <span className="text-[11px] text-gray-500">(leisure & comfort)</span>
                </div>
                {selectedStyle === "relaxed" && (
                  <div className="w-4.5 h-4.5 rounded-full bg-[#4B5F9B] text-white flex items-center justify-center shrink-0">
                    <Check className="w-3 h-3 stroke-[3]" />
                  </div>
                )}
              </button>

              <button
                type="button"
                onClick={() => setSelectedStyle("flexible")}
                className={`p-3 rounded-2xl border text-left flex items-start justify-between transition-all ${
                  selectedStyle === "flexible"
                    ? "bg-[#ECF1F9] border-[#d4deec] text-gray-900"
                    : "bg-white border-gray-200 hover:border-gray-300 text-gray-700"
                }`}
              >
                <div className="text-xs font-medium leading-snug">
                  Flexible<br />
                  <span className="text-[11px] text-gray-500">(open to options)</span>
                </div>
                {selectedStyle === "flexible" && (
                  <div className="w-4.5 h-4.5 rounded-full bg-[#4B5F9B] text-white flex items-center justify-center shrink-0">
                    <Check className="w-3 h-3 stroke-[3]" />
                  </div>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Add Family Member Modal (§5) */}
      {isAddMemberOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-gray-200 p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-gray-100">
              <div>
                <h3 className="text-base font-bold text-gray-900">Add Family Traveler</h3>
                <p className="text-[11px] text-gray-500">Legal names are not required — use nicknames or Child 1.</p>
              </div>
              <button
                onClick={() => setIsAddMemberOpen(false)}
                className="p-1.5 text-gray-400 hover:text-gray-700 rounded-lg hover:bg-gray-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddMember} className="space-y-3.5">
              {/* Real-Time Avatar & Role Preview */}
              <div className="flex items-center gap-3.5 p-3 rounded-2xl bg-gray-50 border border-gray-200/80">
                <FamilyTravelerAvatar
                  member={{
                    name: newMemberName || "Traveler",
                    relationship: newMemberRole,
                    category: newMemberCategory,
                    age: newMemberAge,
                    ageBand: newMemberAgeBand,
                  }}
                  size={52}
                />
                <div>
                  <div className="text-xs font-bold text-gray-900">
                    {newMemberName.trim() || "Traveler Name"}
                  </div>
                  <div className="text-[11px] text-gray-500 capitalize">
                    {resolveTravelerMetadata({
                      name: newMemberName,
                      relationship: newMemberRole,
                      category: newMemberCategory,
                      age: newMemberAge,
                      ageBand: newMemberAgeBand,
                    }).displayRelationship} ({newMemberAge}y)
                  </div>
                  <div className="text-[10px] text-[#4B5F9B] font-semibold mt-0.5">
                    {resolveTravelerMetadata({
                      name: newMemberName,
                      relationship: newMemberRole,
                      category: newMemberCategory,
                      age: newMemberAge,
                      ageBand: newMemberAgeBand,
                    }).displayAgeBand}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Nickname or Identifier
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Emma, Levi, or Grandmother"
                  value={newMemberName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNewMemberName(val);
                    const low = val.toLowerCase();
                    if ((low.includes("grandmother") || low.includes("grandma") || low.includes("nana") || low.includes("granny")) && newMemberRole !== "grandmother") {
                      handleRoleChange("grandmother");
                    } else if ((low.includes("grandfather") || low.includes("grandpa") || low.includes("papa") || low.includes("granddad")) && newMemberRole !== "grandfather") {
                      handleRoleChange("grandfather");
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm outline-none focus:border-[#4B5F9B]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Relationship / Role
                  </label>
                  <select
                    value={newMemberRole}
                    onChange={(e) => handleRoleChange(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm outline-none focus:border-[#4B5F9B]"
                  >
                    <option value="child">Child</option>
                    <option value="partner">Partner / Spouse</option>
                    <option value="grandmother">Grandmother</option>
                    <option value="grandfather">Grandfather</option>
                    <option value="parent">Parent</option>
                    <option value="infant">Infant / Baby</option>
                    <option value="other">Other Relative</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Current Age (years)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="120"
                    required
                    value={newMemberAge}
                    onChange={(e) => handleAgeChange(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm outline-none focus:border-[#4B5F9B]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Traveler Category
                  </label>
                  <select
                    value={newMemberCategory}
                    onChange={(e) => {
                      const cat = e.target.value as any;
                      setNewMemberCategory(cat);
                      if (cat === "INFANT") setNewMemberAgeBand("infant_0_2");
                      else if (cat === "CHILD") setNewMemberAgeBand("child_4_12");
                      else if (cat === "ADULT") setNewMemberAgeBand("adult_18_64");
                      else if (cat === "SENIOR") setNewMemberAgeBand("senior_65_plus");
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm outline-none focus:border-[#4B5F9B]"
                  >
                    <option value="CHILD">Child</option>
                    <option value="INFANT">Infant (under 2)</option>
                    <option value="ADULT">Adult</option>
                    <option value="SENIOR">Senior (65+)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Age Band (§5)
                  </label>
                  <select
                    value={newMemberAgeBand}
                    onChange={(e) => setNewMemberAgeBand(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm outline-none focus:border-[#4B5F9B]"
                  >
                    <option value="infant_0_2">Infant (0-2 yrs)</option>
                    <option value="toddler_2_4">Toddler (2-4 yrs)</option>
                    <option value="child_4_12">Child (4-12 yrs)</option>
                    <option value="teen_13_17">Teen (13-17 yrs)</option>
                    <option value="adult_18_64">Adult (18-64 yrs)</option>
                    <option value="senior_65_plus">Senior (65+ yrs)</option>
                    <option value="unknown">Unknown</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Birth Month & Year (opt.)
                </label>
                <input
                  type="text"
                  placeholder="YYYY-MM"
                  pattern="\d{4}-\d{2}"
                  value={newMemberBirthYM}
                  onChange={(e) => setNewMemberBirthYM(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm outline-none focus:border-[#4B5F9B]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Accommodation Needs
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {['Crib', 'Rollaway Bed', 'Quiet Room', 'Ground Floor'].map((opt) => {
                    const sel = newMemberAccommodations.includes(opt);
                    return (
                      <button
                        type="button"
                        key={opt}
                        onClick={() => {
                          setNewMemberAccommodations(prev =>
                            sel ? prev.filter(x => x !== opt) : [...prev, opt]
                          );
                        }}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                          sel ? 'bg-[#ECF1F9] border-[#4B5F9B] text-[#4B5F9B]' : 'bg-gray-50 border-gray-200 text-gray-600'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddMemberOpen(false)}
                  className="px-3.5 py-1.5 rounded-xl border border-gray-300 text-xs font-semibold text-gray-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-xl bg-[#4B5F9B] text-white text-xs font-semibold hover:bg-[#3d4e80]"
                >
                  Add Traveler
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
