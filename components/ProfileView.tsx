"use client";

import React, { useState, useEffect } from "react";
import {
  KidsClubIcon,
  InfantCareIcon,
  ConnectingRoomsIcon,
} from "./HappyTravelerIcons";
import {
  Mail,
  MapPin,
  Pencil,
  Users,
  Calendar,
  Bookmark,
  ChevronRight,
  ArrowRight,
  Sparkles,
  Building2,
  Plus,
  ShieldCheck,
  ShieldAlert,
  Baby,
  Bed,
  CheckCircle2,
  Clock,
  Trash2,
  AlertTriangle,
  Compass,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  CACHE_KEYS,
  getStoredSessionUserId,
  isValidUserUuid,
  purgeOtherUserCaches,
  readUserScopedCache,
  writeUserScopedCache,
} from "@/lib/auth/client-cache";
import {
  FamilyTravelerAvatar,
  resolveTravelerMetadata,
} from "./FamilyTravelerAvatar";

interface ProfileViewProps {
  onSelectTrip: () => void;
  onSelectSavedHotel: () => void;
  onEditProfile: () => void;
}

export function ProfileView({
  onSelectTrip,
  onSelectSavedHotel,
  onEditProfile,
}: ProfileViewProps) {
  const supabase = createClient();
  const [userProfile, setUserProfile] = useState<{
    id?: string;
    fullName: string;
    email: string;
    location: string;
    travelStyle: string;
    accountStatus: string;
    preferredDestinations?: string[];
  }>(() => {
    const activeUserId = getStoredSessionUserId();
    if (activeUserId && typeof window !== "undefined") {
      try {
        const parsed = readUserScopedCache<any>(CACHE_KEYS.USER_PROFILE, activeUserId);
        const storedSession = localStorage.getItem("happytraveler_session_user");
        const sessionUser = storedSession ? JSON.parse(storedSession) : null;
        if (parsed || sessionUser?.id === activeUserId) {
          return {
            id: activeUserId,
            fullName: parsed?.fullName || sessionUser?.fullName || "Traveler",
            email: parsed?.email || sessionUser?.email || "",
            location: parsed?.location || sessionUser?.location || "Not set",
            travelStyle: parsed?.travelStyle || sessionUser?.travelStyle || "Family Leisure",
            accountStatus: parsed?.accountStatus || "ACTIVE",
            preferredDestinations: parsed?.preferredDestinations || sessionUser?.preferredDestinations || [],
          };
        }
      } catch (e) {}
    }
    return {
      fullName: "Traveler",
      email: "",
      location: "Global",
      travelStyle: "Family Leisure",
      accountStatus: "ACTIVE",
      preferredDestinations: [],
    };
  });

  // Multiple Families state (§4)
  const [families, setFamilies] = useState<any[]>([]);
  const [selectedFamilyId, setSelectedFamilyId] = useState<string | null>(null);

  const [familyMembers, setFamilyMembers] = useState<
    {
      id: string;
      name: string;
      relationship: string;
      age?: number;
      category?: string;
      ageBand?: string;
      accommodationRequirements?: string[];
      accessibilityRequirements?: string[];
    }[]
  >(() => {
    const activeUserId = getStoredSessionUserId();
    const cached = readUserScopedCache<any[]>(CACHE_KEYS.FAMILY_MEMBERS, activeUserId);
    return Array.isArray(cached) ? cached : [];
  });

  const [latestTrip, setLatestTrip] = useState<any | null>(() => {
    const activeUserId = getStoredSessionUserId();
    const cached = readUserScopedCache<any[]>(CACHE_KEYS.TRIPS, activeUserId);
    return Array.isArray(cached) && cached.length > 0 ? cached[0] : null;
  });

  const [latestSavedHotel, setLatestSavedHotel] = useState<any | null>(() => {
    const activeUserId = getStoredSessionUserId();
    const cached = readUserScopedCache<any[]>(CACHE_KEYS.SAVED_HOTELS, activeUserId);
    return Array.isArray(cached) && cached.length > 0 ? cached[0] : null;
  });

  const [isLoading, setIsLoading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isCancellingDeletion, setIsCancellingDeletion] = useState(false);
  const [deletionSuccessMsg, setDeletionSuccessMsg] = useState<string | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletionReason, setDeletionReason] = useState("");
  const [deletionDetails, setDeletionDetails] = useState<{
    requestedAt?: string;
    scheduledFor?: string;
    daysRemaining?: number;
  } | null>(null);

  useEffect(() => {
    let isMounted = true;
    async function revalidateProfile() {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const user = session?.user;

        if (user && isValidUserUuid(user.id) && isMounted) {
          purgeOtherUserCaches(user.id);
          const authHeaders: Record<string, string> = {
            ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
          };

          // Parallel background revalidation without blocking UI
          const [profileRes, profileApiRes, membersRes, tripsRes, savedRes, familiesRes] = await Promise.allSettled([
            supabase.from("profiles").select("*").eq("id", user.id).single(),
            fetch("/api/user/profile", { headers: authHeaders }).then(res => res.json()).catch(() => null),
            fetch("/api/user/family-members", { headers: authHeaders }).then(res => res.json()).catch(() => null),
            fetch("/api/user/trips", { headers: authHeaders }).then(res => res.json()).catch(() => null),
            fetch("/api/user/saved-hotels", { headers: authHeaders }).then(res => res.json()).catch(() => null),
            fetch("/api/family", { headers: authHeaders }).then(res => res.json()).catch(() => null),
          ]);

          if (!isMounted) return;

          const dbP = profileRes.status === "fulfilled" ? profileRes.value.data : null;
          const apiP = (profileApiRes.status === "fulfilled" && profileApiRes.value?.success) ? profileApiRes.value.profile : null;

          const fullName = apiP?.fullName || dbP?.full_name || user.user_metadata?.full_name || "Traveler";
          const email = user.email || apiP?.email || dbP?.email || "";
          const location = (apiP?.location && apiP.location !== "Not set") ? apiP.location : (dbP?.location || user.user_metadata?.location || "Not set");
          const travelStyle = apiP?.travelStyle || dbP?.travel_style || user.user_metadata?.travelStyle || "Family Leisure";
          const preferredDestinations = (Array.isArray(apiP?.preferredDestinations) && apiP.preferredDestinations.length > 0)
            ? apiP.preferredDestinations
            : (Array.isArray(user.user_metadata?.preferredDestinations) && user.user_metadata.preferredDestinations.length > 0)
              ? user.user_metadata.preferredDestinations
              : [];

          const activeDel = profileApiRes.status === "fulfilled" ? profileApiRes.value?.deletionRequest : null;
          if (activeDel) {
            setDeletionDetails(activeDel);
          }

          const nextProfile = {
            id: user.id,
            fullName,
            email,
            location,
            travelStyle,
            accountStatus: apiP?.accountStatus || (activeDel ? "DELETION_REQUESTED" : (dbP?.account_status || "ACTIVE")),
            preferredDestinations,
          };
          setUserProfile(nextProfile);
          writeUserScopedCache(CACHE_KEYS.USER_PROFILE, user.id, nextProfile);

          if (familiesRes.status === "fulfilled" && familiesRes.value?.success && Array.isArray(familiesRes.value.families) && familiesRes.value.families.length > 0) {
            const famList = familiesRes.value.families;
            setFamilies(famList);
            setSelectedFamilyId(famList[0].id);
            const travelers = Array.isArray(famList[0].travelers) ? famList[0].travelers : [];
            setFamilyMembers(travelers.map((t: any) => ({
              id: t.id,
              name: t.displayName || t.name || "Traveler",
              relationship: t.relationship || t.category?.toLowerCase() || "member",
              category: t.category,
              ageBand: t.ageBand,
              accommodationRequirements: t.accommodationRequirements || [],
              accessibilityRequirements: t.accessibilityRequirements || [],
            })));
          } else if (membersRes.status === "fulfilled" && membersRes.value?.success && Array.isArray(membersRes.value.familyMembers)) {
            setFamilyMembers(membersRes.value.familyMembers);
            writeUserScopedCache(CACHE_KEYS.FAMILY_MEMBERS, user.id, membersRes.value.familyMembers);
          }

          if (tripsRes.status === "fulfilled" && tripsRes.value?.success && Array.isArray(tripsRes.value.trips)) {
            setLatestTrip(tripsRes.value.trips[0] || null);
          }

          if (savedRes.status === "fulfilled" && savedRes.value?.success && Array.isArray(savedRes.value.savedHotels)) {
            setLatestSavedHotel(savedRes.value.savedHotels[0] || null);
          }
        } else if (isMounted) {
          setFamilies([]);
          setSelectedFamilyId(null);
          setFamilyMembers([]);
          setLatestTrip(null);
          setLatestSavedHotel(null);
          setUserProfile({
            fullName: "Traveler",
            email: "",
            location: "Not set",
            travelStyle: "Family Leisure",
            accountStatus: "ACTIVE",
          });
        }
      } catch (err) {
        console.warn("Fast profile revalidation note:", err);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }
    revalidateProfile();
    return () => {
      isMounted = false;
    };
  }, []);

  // Family selector handler
  const handleFamilyChange = (famId: string) => {
    setSelectedFamilyId(famId);
    const chosen = families.find((f) => f.id === famId);
    if (chosen && Array.isArray(chosen.travelers)) {
      setFamilyMembers(chosen.travelers.map((t: any) => ({
        id: t.id,
        name: t.displayName || t.name || "Traveler",
        relationship: t.relationship || t.category?.toLowerCase() || "member",
        category: t.category,
        ageBand: t.ageBand,
        accommodationRequirements: t.accommodationRequirements || [],
        accessibilityRequirements: t.accessibilityRequirements || [],
      })));
    }
  };

  // Handle Account Deletion Request (§13)
  const handleRequestDeletion = async () => {
    setIsDeleting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch("/api/user/account", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: JSON.stringify({ reason: deletionReason }),
      });
      const data = await res.json();
      if (data.success) {
        setDeletionSuccessMsg("Account deletion requested. A 30-day grace period is active before permanent removal.");
        setUserProfile((prev) => ({ ...prev, accountStatus: "DELETION_REQUESTED" }));
        if (data.deletionRequest) {
          setDeletionDetails(data.deletionRequest);
        } else {
          setDeletionDetails({ daysRemaining: 30 });
        }
        setShowDeleteModal(false);
      } else {
        alert(data.error || "Failed to submit deletion request.");
      }
    } catch (err: any) {
      alert("Error requesting deletion: " + err.message);
    } finally {
      setIsDeleting(false);
    }
  };

  // Handle Cancel Account Deletion
  const handleCancelDeletion = async () => {
    setIsCancellingDeletion(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch("/api/user/account", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: JSON.stringify({ action: "cancel_deletion" }),
      });
      const data = await res.json();
      if (data.success) {
        setUserProfile((prev) => ({ ...prev, accountStatus: "ACTIVE" }));
        setDeletionDetails(null);
        setDeletionSuccessMsg("Account deletion cancelled. Your account remains active.");
      } else {
        alert(data.error || "Failed to cancel deletion request.");
      }
    } catch (err: any) {
      alert("Error cancelling deletion: " + err.message);
    } finally {
      setIsCancellingDeletion(false);
    }
  };

  // Calculate Family Composition summary
  const adultsCount = familyMembers.filter(m => m.relationship === "partner" || m.category === "ADULT" || (m.age && m.age >= 18)).length || 1;
  const childrenCount = familyMembers.filter(m => m.relationship === "child" || m.category === "CHILD" || (m.age && m.age >= 2 && m.age < 18)).length;
  const infantsCount = familyMembers.filter(m => m.relationship === "infant" || m.category === "INFANT" || (m.age && m.age < 2)).length;
  const totalOccupancy = adultsCount + childrenCount + infantsCount;

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12 animate-in fade-in duration-200">
      {/* 1. HERO BANNER */}
      <div className="relative h-60 sm:h-64 rounded-3xl overflow-hidden shadow-sm">
        <img
          src="/images/family-banner.jpg"
          alt="Family traveling in mountains"
          className="w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/45 to-transparent flex flex-col justify-center px-8 sm:px-10">
          <h1 className="text-2xl sm:text-[32px] font-bold text-white tracking-tight">
            My Profile
          </h1>
          <p className="mt-2 text-sm sm:text-[15px] text-white/90 max-w-md leading-relaxed font-normal">
            Manage your family, trips, and privacy-protected traveler information for verified hotel stays.
          </p>
        </div>
      </div>

      {/* Success Notification Banner */}
      {deletionSuccessMsg && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-center justify-between text-xs text-emerald-800 animate-in fade-in">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{deletionSuccessMsg}</span>
          </div>
          <button
            onClick={() => setDeletionSuccessMsg(null)}
            className="text-emerald-700 hover:text-emerald-900 font-bold ml-4 cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      {/* 30-Day Deletion Grace Period Active Banner */}
      {userProfile.accountStatus === "DELETION_REQUESTED" && (
        <div className="bg-amber-50 border border-amber-200/90 rounded-3xl p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-in fade-in">
          <div className="flex items-start gap-4">
            <div className="w-10 h-10 rounded-2xl bg-amber-100/80 border border-amber-200 flex items-center justify-center shrink-0 text-amber-700">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-bold text-amber-950">
                  Account Deletion Requested — 30-Day Grace Period Active
                </h3>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-200 text-amber-900">
                  {deletionDetails?.daysRemaining ?? 30} days remaining
                </span>
              </div>
              <p className="text-xs text-amber-800/90 mt-1 leading-relaxed max-w-2xl">
                Your account is scheduled for permanent purge on{" "}
                <span className="font-semibold text-amber-950">
                  {deletionDetails?.scheduledFor
                    ? new Date(deletionDetails.scheduledFor).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
                    : "in 30 days"}
                </span>
                . After 30 days, your account and all associated traveler records, trips, and preferences will be permanently wiped automatically. You can stop this deletion anytime before the purge date.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 sm:self-center">
            <button
              onClick={handleCancelDeletion}
              disabled={isCancellingDeletion}
              className="px-4 py-2 rounded-xl bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 text-xs font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              {isCancellingDeletion ? "Stopping Deletion..." : "Cancel Deletion Request"}
            </button>
          </div>
        </div>
      )}

      {/* 2. USER PROFILE INFO CARD */}
      <div className="bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-5">
          <div className="relative shrink-0">
            <div className="w-20 h-20 rounded-full bg-[#ECF1F9] border border-[#d4deec] flex items-center justify-center text-[#4B5F9B] font-bold text-3xl shadow-inner">
              {userProfile.fullName.charAt(0).toUpperCase()}
            </div>
            <button
              onClick={onEditProfile}
              className="absolute bottom-0 right-0 w-6 h-6 rounded-full bg-[#4B5F9B] border-2 border-white flex items-center justify-center text-white shadow-xs hover:bg-[#3d4e80] transition-colors cursor-pointer"
              aria-label="Edit avatar"
            >
              <Pencil className="w-3 h-3 stroke-[2.4]" />
            </button>
          </div>

          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl sm:text-[22px] font-bold text-gray-900 tracking-tight">
                {userProfile.fullName}
              </h2>
              {/* Account Status Badge (§3) */}
              {userProfile.accountStatus === "DELETION_REQUESTED" ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">
                  <Clock className="w-3 h-3" /> Deletion Pending (30d Grace)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                  <ShieldCheck className="w-3 h-3" /> Active Account
                </span>
              )}
            </div>

            <div className="mt-1 space-y-0.5 text-xs sm:text-sm text-gray-600">
              {userProfile.email && (
                <div className="flex items-center gap-2">
                  <Mail className="w-3.5 h-3.5 text-gray-500" />
                  <span>{userProfile.email}</span>
                </div>
              )}
              <div className="flex items-center gap-2">
                <MapPin className="w-3.5 h-3.5 text-gray-500" />
                <span>{userProfile.location}</span>
              </div>
              {userProfile.preferredDestinations && userProfile.preferredDestinations.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="text-[11px] font-semibold text-gray-500 flex items-center gap-1">
                    <Compass className="w-3 h-3 text-[#4B5F9B]" />
                    <span>Preferred:</span>
                  </span>
                  {userProfile.preferredDestinations.map((dest: string) => (
                    <span
                      key={dest}
                      className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#ECF1F9] text-[#4B5F9B] border border-[#d4deec]"
                    >
                      {dest}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div>
          <button
            onClick={onEditProfile}
            className="flex items-center gap-2 rounded-2xl border border-gray-200/90 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-gray-800 hover:border-[#4B5F9B] hover:text-[#4B5F9B] hover:bg-[#ECF1F9] active:scale-95 transition-all shadow-2xs cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5 stroke-[2.2]" />
            <span>Edit Profile</span>
          </button>
        </div>
      </div>

      {deletionSuccessMsg && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 px-4 py-3 rounded-2xl text-xs sm:text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
          <span>{deletionSuccessMsg}</span>
        </div>
      )}

      {/* 3. MY FAMILY SECTION (§4, §5, §6) */}
      <div className="bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-gray-100 gap-3">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 text-gray-900 font-bold text-[16px]">
              <Users className="w-5 h-5 text-[#4B5F9B]" />
              <span>Family Profiles</span>
            </div>
            {/* Multi-family selector if multiple exist */}
            {families.length > 1 && (
              <select
                value={selectedFamilyId || ""}
                onChange={(e) => handleFamilyChange(e.target.value)}
                className="text-xs bg-[#ECF1F9] border border-[#d4deec] rounded-xl px-2.5 py-1 text-gray-800 font-semibold focus:outline-none"
              >
                {families.map((fam) => (
                  <option key={fam.id} value={fam.id}>
                    {fam.displayName}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-3">
            {/* Composition Quick Badges (§6) */}
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-gray-600">
              <span className="px-2 py-0.5 bg-gray-100 rounded-lg">
                {adultsCount} Adult{adultsCount !== 1 ? 's' : ''}
              </span>
              {childrenCount > 0 && (
                <span className="px-2 py-0.5 bg-blue-50 text-blue-700 rounded-lg">
                  {childrenCount} Kid{childrenCount !== 1 ? 's' : ''}
                </span>
              )}
              {infantsCount > 0 && (
                <span className="px-2 py-0.5 bg-purple-50 text-purple-700 rounded-lg">
                  {infantsCount} Infant{infantsCount !== 1 ? 's' : ''}
                </span>
              )}
              <span className="px-2 py-0.5 bg-gray-100 rounded-lg font-semibold text-gray-700">
                Occupancy: {totalOccupancy}
              </span>
            </div>

            <button
              onClick={onEditProfile}
              className="text-xs font-semibold text-[#4B5F9B] hover:underline"
            >
              {familyMembers.length > 0 ? "Edit Family" : "+ Add Family"}
            </button>
          </div>
        </div>

        {familyMembers.length === 0 ? (
          <div className="pt-6 pb-4 text-center">
            <p className="text-sm text-gray-500 max-w-sm mx-auto">
              Add your family travelers with age bands so our verified database matching accurately evaluates kids clubs, cribs, and connecting rooms.
            </p>
            <button
              onClick={onEditProfile}
              className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#ECF1F9] text-[#4B5F9B] text-xs font-semibold hover:bg-[#4B5F9B] hover:text-white transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Family Details</span>
            </button>
          </div>
        ) : (
          <div className="pt-2 flex items-stretch gap-4 overflow-x-auto pb-2">
            {familyMembers.map((member) => {
              const meta = resolveTravelerMetadata(member);
              return (
                <div
                  key={member.id}
                  className="flex flex-col items-center text-center shrink-0 w-36 p-3 rounded-2xl bg-gray-50/70 border border-gray-100 hover:border-[#4B5F9B]/30 transition-all shadow-2xs"
                >
                  <FamilyTravelerAvatar member={member} size={50} />
                  <div className="text-xs font-bold text-gray-900 mt-2 truncate w-full px-1">
                    {member.name}
                  </div>
                  <div className="text-[11px] text-gray-500 capitalize">
                    {meta.displayRelationship} ({meta.displayAge})
                  </div>
                  {/* Age band badge (§5) */}
                  <div className="mt-1 text-[10px] font-semibold px-2 py-0.5 bg-white border border-gray-200 rounded-full text-[#4B5F9B]">
                    {meta.displayAgeBand}
                  </div>

                  {/* Accommodations & Accessibility badges */}
                  {member.accommodationRequirements && member.accommodationRequirements.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-0.5 justify-center">
                      {member.accommodationRequirements.slice(0, 2).map((req, i) => (
                        <span key={i} className="text-[9px] bg-amber-50 text-amber-700 px-1.5 py-0.2 rounded">
                          {req}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 4. PRIVACY, CONSENT & ACCOUNT CONTROL (§13) */}
      <div className="bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-gray-900 font-bold text-sm">
            <ShieldCheck className="w-4 h-4 text-[#4B5F9B]" />
            <span>Privacy & Data Sovereignty</span>
          </div>
          <p className="text-xs text-gray-500 max-w-xl">
            We follow strict privacy minimization. Passports, legal IDs, and exact child birthdates are never required or stored. You have full right to erasure with an auditable 30-day grace period.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {userProfile.accountStatus === "DELETION_REQUESTED" ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-100 text-amber-900 text-xs font-bold border border-amber-200">
                <Clock className="w-3.5 h-3.5 text-amber-700" />
                <span>Deletion Pending ({deletionDetails?.daysRemaining ?? 30} days left)</span>
              </span>
              <button
                onClick={handleCancelDeletion}
                disabled={isCancellingDeletion}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white border border-amber-300 text-amber-900 hover:bg-amber-50 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 shadow-2xs"
              >
                <span>{isCancellingDeletion ? "Stopping..." : "Cancel Deletion"}</span>
              </button>
            </div>
          ) : (
            <button
              onClick={() => setShowDeleteModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Request Account Deletion</span>
            </button>
          )}
        </div>
      </div>

      {/* 5. MY TRIPS & SAVED HOTELS PREVIEWS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Card A: My Trips */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between">
          <div className="flex items-center justify-between pb-4 border-b border-gray-100">
            <div className="flex items-center gap-2 text-gray-900 font-bold text-[16px]">
              <Calendar className="w-5 h-5 text-[#4B5F9B]" />
              <span>My Trips</span>
            </div>
            <button
              onClick={onSelectTrip}
              className="text-xs font-semibold text-[#4B5F9B] hover:underline flex items-center gap-1"
            >
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {latestTrip ? (
            <div
              onClick={onSelectTrip}
              className="mt-4 p-3 rounded-2xl border border-gray-100 hover:border-[#4B5F9B]/40 bg-gray-50/50 hover:bg-[#ECF1F9]/50 flex items-center justify-between gap-3.5 cursor-pointer transition-all group"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <img
                  src="/images/miami-beach.jpg"
                  alt={latestTrip.title}
                  className="w-24 h-18 sm:w-26 sm:h-20 rounded-xl object-cover shrink-0 shadow-2xs group-hover:scale-102 transition-transform"
                />
                <div className="min-w-0">
                  <h4 className="font-bold text-sm sm:text-[15px] text-gray-900 tracking-tight truncate">
                    {latestTrip.title}
                  </h4>
                  <div className="flex items-center gap-1.5 text-xs text-gray-600 mt-1">
                    <Calendar className="w-3.5 h-3.5 text-gray-500 shrink-0" />
                    <span>{latestTrip.start_date || latestTrip.startDate} ({latestTrip.nights || 5} nights)</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11.5px] text-gray-500 mt-0.5 truncate">
                    <MapPin className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                    <span>{latestTrip.destination}</span>
                  </div>
                </div>
              </div>
              <div className="w-8 h-8 rounded-full bg-white border border-gray-200 text-gray-500 group-hover:border-[#4B5F9B] group-hover:text-[#4B5F9B] flex items-center justify-center shrink-0 shadow-2xs transition-colors">
                <ChevronRight className="w-4 h-4 stroke-[2.2]" />
              </div>
            </div>
          ) : (
            <div className="mt-4 p-6 rounded-2xl border border-dashed border-gray-200 text-center text-xs text-gray-500">
              No trips planned yet. Click "View All" to create your first trip.
            </div>
          )}
        </div>

        {/* Card B: Saved Hotels */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between">
          <div className="flex items-center justify-between pb-4 border-b border-gray-100">
            <div className="flex items-center gap-2 text-gray-900 font-bold text-[16px]">
              <Bookmark className="w-5 h-5 text-[#4B5F9B]" />
              <span>Saved Hotels</span>
            </div>
            <button
              onClick={onSelectSavedHotel}
              className="text-xs font-semibold text-[#4B5F9B] hover:underline flex items-center gap-1"
            >
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {latestSavedHotel ? (
            <div
              onClick={onSelectSavedHotel}
              className="mt-4 p-3 rounded-2xl border border-gray-100 hover:border-[#4B5F9B]/40 bg-gray-50/50 hover:bg-[#ECF1F9]/50 flex items-center justify-between gap-3.5 cursor-pointer transition-all group"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <img
                  src={latestSavedHotel.hotels?.image_url || latestSavedHotel.imageUrl || latestSavedHotel.image_url || "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='100' height='75' fill='%23f1f5f9'%3E%3Crect width='100' height='75'/%3E%3C/svg%3E"}
                  alt={latestSavedHotel.hotels?.name || latestSavedHotel.name || "Saved Hotel"}
                  className="w-24 h-18 sm:w-26 sm:h-20 rounded-xl object-cover shrink-0 shadow-2xs group-hover:scale-102 transition-transform"
                />
                <div className="min-w-0">
                  <h4 className="font-bold text-sm sm:text-[15px] text-gray-900 tracking-tight truncate">
                    {latestSavedHotel.hotels?.name || latestSavedHotel.name || "Saved Hotel"}
                  </h4>
                  <div className="flex items-center gap-1.5 text-xs text-gray-600 mt-1">
                    <MapPin className="w-3.5 h-3.5 text-gray-500 shrink-0" />
                    <span>{latestSavedHotel.hotels?.location || latestSavedHotel.hotels?.destination || latestSavedHotel.location || latestSavedHotel.destination || "Destination"}</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11.5px] text-[#4B5F9B] font-semibold mt-0.5 truncate">
                    {(() => {
                      const p = latestSavedHotel.hotels?.starting_price || latestSavedHotel.starting_price || (latestSavedHotel.priceFormatted || latestSavedHotel.pricePerNight ? Number(String(latestSavedHotel.priceFormatted || latestSavedHotel.pricePerNight).replace(/[^0-9]/g, "")) : 0) || latestSavedHotel.price;
                      return p && Number(p) > 0 ? (
                        <span>${Math.round(Number(p))} / night</span>
                      ) : (
                        <span className="text-gray-400 italic font-normal">Price: Not available in our database.</span>
                      );
                    })()}
                  </div>
                </div>
              </div>
              <div className="w-8 h-8 rounded-full bg-white border border-gray-200 text-gray-500 group-hover:border-[#4B5F9B] group-hover:text-[#4B5F9B] flex items-center justify-center shrink-0 shadow-2xs transition-colors">
                <ChevronRight className="w-4 h-4 stroke-[2.2]" />
              </div>
            </div>
          ) : (
            <div className="mt-4 p-6 rounded-2xl border border-dashed border-gray-200 text-center text-xs text-gray-500">
              No hotels saved yet. Click the heart icon on any hotel card to bookmark it here.
            </div>
          )}
        </div>
      </div>

      {/* Account Deletion Request Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-gray-200 p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center gap-2.5 text-red-600 pb-2 border-b border-gray-100">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="text-base font-bold text-gray-900">Request Account Deletion</h3>
            </div>

            <p className="text-xs text-gray-600 leading-relaxed">
              In accordance with privacy standards (§13), your account will enter a <strong>30-day grace period</strong> before permanent deletion. During this period, your profile and traveler data are marked <em>DELETION_REQUESTED</em>. You may cancel this request at any time prior to purge.
            </p>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Reason for leaving (optional):
              </label>
              <textarea
                value={deletionReason}
                onChange={(e) => setDeletionReason(e.target.value)}
                rows={2}
                placeholder="Let us know how we can improve..."
                className="w-full px-3 py-2 text-xs rounded-xl border border-gray-300 focus:outline-none focus:border-red-400"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                className="px-4 py-2 rounded-xl border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleRequestDeletion}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold shadow-xs disabled:opacity-50"
              >
                {isDeleting ? "Submitting..." : "Confirm Deletion Request"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
