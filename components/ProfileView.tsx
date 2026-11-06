"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  AvatarSamrat,
  AvatarSpouse,
  AvatarChild1,
  AvatarChild2,
  AvatarInfant,
} from "./FamilyAvatars";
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
  LogIn,
  UserPlus,
  Plus,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";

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
    isGuest: boolean;
  }>({
    fullName: "Guest Traveler",
    email: "",
    location: "Global",
    travelStyle: "Family Leisure",
    isGuest: true,
  });

  const [familyMembers, setFamilyMembers] = useState<
    { id: string; name: string; relationship: string; age: number }[]
  >([]);

  const [latestTrip, setLatestTrip] = useState<any | null>(null);
  const [latestSavedHotel, setLatestSavedHotel] = useState<any | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function loadProfile() {
      setIsLoading(true);
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const { data: profile } = await supabase
            .from("profiles")
            .select("*")
            .eq("id", user.id)
            .single();

          setUserProfile({
            id: user.id,
            fullName: profile?.full_name || user.user_metadata?.full_name || "Traveler",
            email: user.email || profile?.email || "",
            location: profile?.location || "Not set",
            travelStyle: profile?.travel_style || "Family Leisure",
            isGuest: false,
          });

          // Fetch family members
          const { data: members } = await supabase
            .from("family_members")
            .select("*")
            .eq("user_id", user.id);
          if (members) {
            setFamilyMembers(members);
          }

          // Fetch latest trip
          const { data: trips } = await supabase
            .from("trips")
            .select("*")
            .eq("user_id", user.id)
            .order("created_at", { ascending: false })
            .limit(1);
          if (trips && trips.length > 0) {
            setLatestTrip(trips[0]);
          }

          // Fetch latest saved hotel
          let foundSaved = false;
          if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.id)) {
            try {
              const { data: saved } = await supabase
                .from("saved_hotels")
                .select("*, hotels(*)")
                .eq("user_id", user.id)
                .order("created_at", { ascending: false })
                .limit(1);
              if (saved && saved.length > 0) {
                setLatestSavedHotel(saved[0]);
                foundSaved = true;
              }
            } catch (e) {}
          }

          if (!foundSaved) {
            try {
              const localSaved = localStorage.getItem("happytraveler_saved_hotels_v1");
              if (localSaved) {
                const parsed = JSON.parse(localSaved);
                if (Array.isArray(parsed) && parsed.length > 0) {
                  setLatestSavedHotel(parsed[0]);
                }
              }
            } catch (e) {}
          }
        } else {
          // Read persistent profile state from local session / storage only when unauthenticated (!user)
          const storedSession = localStorage.getItem("happytraveler_session_user");
          let sessionUser: any = null;
          if (storedSession) {
            try {
              sessionUser = JSON.parse(storedSession);
            } catch (e) {}
          }

          const localProf = localStorage.getItem("happytraveler_user_profile_v1");
          if (localProf || sessionUser) {
            try {
              const parsed = localProf ? JSON.parse(localProf) : {};
              setUserProfile((prev) => ({
                ...prev,
                id: sessionUser?.id || prev.id,
                fullName: parsed.fullName || sessionUser?.fullName || prev.fullName,
                email: parsed.email || sessionUser?.email || prev.email,
                location: parsed.location || prev.location,
                travelStyle: parsed.travelStyle || prev.travelStyle,
                isGuest: !sessionUser,
              }));
            } catch (e) {}
          }

          const localFams = localStorage.getItem("happytraveler_family_members_v1");
          if (localFams) {
            try {
              const parsedFams = JSON.parse(localFams);
              if (Array.isArray(parsedFams) && parsedFams.length > 0) {
                setFamilyMembers(parsedFams);
              }
            } catch (e) {}
          }

          try {
            const localSaved = localStorage.getItem("happytraveler_saved_hotels_v1");
            if (localSaved) {
              const parsed = JSON.parse(localSaved);
              if (Array.isArray(parsed) && parsed.length > 0) {
                setLatestSavedHotel(parsed[0]);
              }
            }
          } catch (e) {}
        }
      } catch (err) {
        console.warn("Profile fetch error:", err);
      } finally {
        setIsLoading(false);
      }
    }
    loadProfile();
  }, []);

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
            Manage your family, trips, and saved hotel stays for a more personalized experience.
          </p>
        </div>
      </div>

      {/* 2. USER PROFILE INFO CARD */}
      <div className="bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-5">
          <div className="relative shrink-0">
            <div className="w-20 h-20 rounded-full bg-[#ECF1F9] border border-[#d4deec] flex items-center justify-center text-[#4B5F9B] font-bold text-3xl shadow-inner">
              {userProfile.fullName.charAt(0).toUpperCase()}
            </div>
            {!userProfile.isGuest && (
              <button
                onClick={onEditProfile}
                className="absolute bottom-0 right-0 w-6 h-6 rounded-full bg-[#4B5F9B] border-2 border-white flex items-center justify-center text-white shadow-xs hover:bg-[#3d4e80] transition-colors"
                aria-label="Edit avatar"
              >
                <Pencil className="w-3 h-3 stroke-[2.4]" />
              </button>
            )}
          </div>

          <div>
            <h2 className="text-xl sm:text-[22px] font-bold text-gray-900 tracking-tight">
              {userProfile.fullName}
            </h2>
            <div className="mt-1 space-y-0.5 text-xs sm:text-sm text-gray-600">
              {userProfile.email ? (
                <div className="flex items-center gap-2">
                  <Mail className="w-3.5 h-3.5 text-gray-500" />
                  <span>{userProfile.email}</span>
                </div>
              ) : (
                <div className="text-amber-700 font-medium">Guest Mode (Not logged in)</div>
              )}
              <div className="flex items-center gap-2">
                <MapPin className="w-3.5 h-3.5 text-gray-500" />
                <span>{userProfile.location}</span>
              </div>
            </div>
          </div>
        </div>

        <div>
          {userProfile.isGuest ? (
            <div className="flex items-center gap-2.5">
              <Link
                href="/login"
                className="flex items-center gap-2 rounded-2xl bg-[#4B5F9B] px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-[#3d4e80] transition-all shadow-sm"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </Link>
              <Link
                href="/register"
                className="flex items-center gap-2 rounded-2xl border border-gray-300 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-gray-700 hover:bg-gray-50 transition-all"
              >
                <UserPlus className="w-3.5 h-3.5 text-[#4B5F9B]" />
                <span>Register</span>
              </Link>
            </div>
          ) : (
            <button
              onClick={onEditProfile}
              className="flex items-center gap-2 rounded-2xl border border-gray-200/90 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-gray-800 hover:border-[#4B5F9B] hover:text-[#4B5F9B] hover:bg-[#ECF1F9] active:scale-95 transition-all shadow-2xs"
            >
              <Pencil className="w-3.5 h-3.5 stroke-[2.2]" />
              <span>Edit Profile</span>
            </button>
          )}
        </div>
      </div>

      {/* 3. MY FAMILY SECTION */}
      <div className="bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between">
        <div className="flex items-center justify-between pb-4 border-b border-gray-100">
          <div className="flex items-center gap-2 text-gray-900 font-bold text-[16px]">
            <Users className="w-5 h-5 text-[#4B5F9B]" />
            <span>My Family</span>
          </div>
          <button
            onClick={onEditProfile}
            className="text-xs font-semibold text-[#4B5F9B] hover:underline"
          >
            {familyMembers.length > 0 ? "Edit Family" : "+ Add Family"}
          </button>
        </div>

        {familyMembers.length === 0 ? (
          <div className="pt-6 pb-4 text-center">
            <p className="text-sm text-gray-500 max-w-sm mx-auto">
              Add your family members (kids and partner ages) so our AI can accurately match certified kids clubs and connecting rooms.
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
          <div className="pt-5 flex items-center gap-6 overflow-x-auto pb-1">
            {familyMembers.map((member) => (
              <div key={member.id} className="flex flex-col items-center text-center shrink-0">
                <div className="w-13 h-13 rounded-full bg-[#ECF1F9] text-[#4B5F9B] font-bold text-lg flex items-center justify-center shadow-xs">
                  {member.name.charAt(0).toUpperCase()}
                </div>
                <div className="text-xs font-bold text-gray-800 mt-2">{member.name}</div>
                <div className="text-[11px] text-gray-500 capitalize">
                  {member.relationship} (Age {member.age})
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 4. MY TRIPS & SAVED HOTELS PREVIEWS */}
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
                    <span>{latestTrip.start_date} ({latestTrip.nights || 5} nights)</span>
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
                  src={latestSavedHotel.hotels?.image_url || latestSavedHotel.imageUrl || latestSavedHotel.image_url || "/images/loews.jpg"}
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
                    <span>${Math.round(latestSavedHotel.hotels?.starting_price || latestSavedHotel.starting_price || (latestSavedHotel.priceFormatted || latestSavedHotel.pricePerNight ? Number(String(latestSavedHotel.priceFormatted || latestSavedHotel.pricePerNight).replace(/[^0-9]/g, "")) : 0) || latestSavedHotel.price || 280)} / night</span>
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
    </div>
  );
}
