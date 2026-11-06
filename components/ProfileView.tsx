"use client";

import React from "react";
import {
  AvatarSamrat,
  AvatarSpouse,
  AvatarChild1,
  AvatarChild2,
  AvatarInfant,
} from "./FamilyAvatars";
import {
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
  Accessibility,
  Building2,
  Waves,
  ShieldCheck,
  Plane,
} from "lucide-react";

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
  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12 animate-in fade-in duration-200">
      {/* 1. HERO BANNER */}
      <div className="relative h-60 sm:h-64 rounded-3xl overflow-hidden shadow-sm">
        <img
          src="/images/family-banner.jpg"
          alt="Family traveling in mountains"
          className="w-full h-full object-cover"
        />
        {/* Subtle dark gradient overlay */}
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
        {/* Left: Avatar + Details */}
        <div className="flex items-center gap-5">
          {/* Avatar with initial 'S' and edit badge */}
          <div className="relative shrink-0">
            <div className="w-20 h-20 rounded-full bg-[#dff3e5] flex items-center justify-center text-[#0c8756] font-bold text-3xl shadow-inner">
              S
            </div>
            {/* Green edit pencil badge */}
            <button
              onClick={onEditProfile}
              className="absolute bottom-0 right-0 w-6 h-6 rounded-full bg-[#0c8756] border-2 border-white flex items-center justify-center text-white shadow-xs hover:bg-[#096a43] transition-colors"
              aria-label="Edit avatar"
            >
              <Pencil className="w-3 h-3 stroke-[2.4]" />
            </button>
          </div>

          {/* User Name & Metadata */}
          <div>
            <h2 className="text-xl sm:text-[22px] font-bold text-gray-900 tracking-tight">
              Samrat Saha
            </h2>
            <div className="mt-1 space-y-0.5 text-xs sm:text-sm text-gray-600">
              <div className="flex items-center gap-2">
                <Mail className="w-3.5 h-3.5 text-gray-500" />
                <span>samrat@example.com</span>
              </div>
              <div className="flex items-center gap-2">
                <MapPin className="w-3.5 h-3.5 text-gray-500" />
                <span>Kolkata, India</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Edit Profile Button */}
        <div>
          <button
            onClick={onEditProfile}
            className="flex items-center gap-2 rounded-2xl border border-gray-200/90 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-gray-800 hover:border-[#0c8756] hover:text-[#0c8756] hover:bg-[#edf7f0] active:scale-95 transition-all shadow-2xs"
          >
            <Pencil className="w-3.5 h-3.5 stroke-[2.2]" />
            <span>Edit Profile</span>
          </button>
        </div>
      </div>

      {/* 3. MIDDLE SECTION: MY FAMILY */}
      <div className="bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between">
        <div className="flex items-center justify-between pb-4 border-b border-gray-100">
          <div className="flex items-center gap-2 text-gray-900 font-bold text-[16px]">
            <Users className="w-5 h-5 text-[#0c8756]" />
            <span>My Family</span>
          </div>
          <button
            onClick={onEditProfile}
            className="text-xs font-semibold text-[#0c8756] hover:underline"
          >
            Edit Family
          </button>
        </div>

        {/* Family Members Row */}
        <div className="pt-5 flex items-center justify-between sm:justify-start sm:gap-8 overflow-x-auto pb-1">
          {/* Samrat (You) */}
          <div className="flex flex-col items-center text-center">
            <AvatarSamrat size={54} />
            <div className="text-xs font-bold text-gray-800 mt-2">Samrat</div>
            <div className="text-[11px] text-gray-500">(You)</div>
          </div>

          {/* Spouse */}
          <div className="flex flex-col items-center text-center">
            <AvatarSpouse size={54} />
            <div className="text-xs font-bold text-gray-800 mt-2">Spouse</div>
            <div className="text-[11px] text-gray-500">Adult</div>
          </div>

          {/* Child 1 */}
          <div className="flex flex-col items-center text-center">
            <AvatarChild1 size={54} />
            <div className="text-xs font-bold text-gray-800 mt-2">Child 1</div>
            <div className="text-[11px] text-gray-500">Age 8</div>
          </div>

          {/* Child 2 */}
          <div className="flex flex-col items-center text-center">
            <AvatarChild2 size={54} />
            <div className="text-xs font-bold text-gray-800 mt-2">Child 2</div>
            <div className="text-[11px] text-gray-500">Age 5</div>
          </div>

          {/* Infant */}
          <div className="flex flex-col items-center text-center">
            <AvatarInfant size={54} />
            <div className="text-xs font-bold text-gray-800 mt-2">Infant</div>
            <div className="text-[11px] text-gray-500">Age 1</div>
          </div>
        </div>
      </div>

      {/* 4. BOTTOM SECTION: MY TRIPS & SAVED HOTELS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Card A: My Trips */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between">
          <div className="flex items-center justify-between pb-4 border-b border-gray-100">
            <div className="flex items-center gap-2 text-gray-900 font-bold text-[16px]">
              <Calendar className="w-5 h-5 text-[#0c8756]" />
              <span>My Trips</span>
            </div>
            <button
              onClick={onSelectTrip}
              className="text-xs font-semibold text-[#0c8756] hover:underline flex items-center gap-1"
            >
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Trip Item Preview */}
          <div
            onClick={onSelectTrip}
            className="mt-4 p-3 rounded-2xl border border-gray-100 hover:border-emerald-200/80 bg-gray-50/50 hover:bg-[#edf8f0]/40 flex items-center justify-between gap-3.5 cursor-pointer transition-all group"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <img
                src="/images/disney-castle.jpg"
                alt="Orlando Family Trip"
                className="w-24 h-18 sm:w-26 sm:h-20 rounded-xl object-cover shrink-0 shadow-2xs group-hover:scale-102 transition-transform"
              />
              <div className="min-w-0">
                <h4 className="font-bold text-sm sm:text-[15px] text-gray-900 tracking-tight truncate">
                  Orlando Family Trip
                </h4>
                <div className="flex items-center gap-1.5 text-xs text-gray-600 mt-1">
                  <Calendar className="w-3.5 h-3.5 text-gray-500 shrink-0" />
                  <span>Jun 10 – Jun 17, 2026</span>
                </div>
                <div className="flex items-center gap-1.5 text-[11.5px] text-gray-500 mt-0.5 truncate">
                  <Users className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                  <span>2 Adults, 2 Children (5 & 8), 1 Infant</span>
                </div>
              </div>
            </div>

            {/* Chevron Button */}
            <div className="w-8 h-8 rounded-full bg-white border border-gray-200 text-gray-500 group-hover:border-emerald-500 group-hover:text-emerald-700 flex items-center justify-center shrink-0 shadow-2xs transition-colors">
              <ChevronRight className="w-4 h-4 stroke-[2.2]" />
            </div>
          </div>
        </div>

        {/* Card B: Saved Hotels */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between">
          <div className="flex items-center justify-between pb-4 border-b border-gray-100">
            <div className="flex items-center gap-2 text-gray-900 font-bold text-[16px]">
              <Bookmark className="w-5 h-5 text-[#0c8756]" />
              <span>Saved Hotels</span>
            </div>
            <button
              onClick={onSelectSavedHotel}
              className="text-xs font-semibold text-[#0c8756] hover:underline flex items-center gap-1"
            >
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Hotel Item Preview */}
          <div
            onClick={onSelectSavedHotel}
            className="mt-4 p-3 rounded-2xl border border-gray-100 hover:border-emerald-200/80 bg-gray-50/50 hover:bg-[#edf8f0]/40 flex items-center justify-between gap-3.5 cursor-pointer transition-all group"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <img
                src="/images/loews.jpg"
                alt="Loews Royal Pacific Resort"
                className="w-24 h-18 sm:w-26 sm:h-20 rounded-xl object-cover shrink-0 shadow-2xs group-hover:scale-102 transition-transform"
              />
              <div className="min-w-0">
                <h4 className="font-bold text-sm sm:text-[15px] text-gray-900 tracking-tight truncate">
                  Loews Royal Pacific Resort
                </h4>
                <div className="flex items-center gap-1.5 text-xs text-gray-600 mt-1">
                  <MapPin className="w-3.5 h-3.5 text-gray-500 shrink-0" />
                  <span>Orlando, FL</span>
                </div>
                <div className="flex items-center gap-1.5 text-[11.5px] text-gray-500 mt-0.5 truncate">
                  <Bookmark className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                  <span>Saved on Nov 5, 2026</span>
                </div>
              </div>
            </div>

            {/* Chevron Button */}
            <div className="w-8 h-8 rounded-full bg-white border border-gray-200 text-gray-500 group-hover:border-emerald-500 group-hover:text-emerald-700 flex items-center justify-center shrink-0 shadow-2xs transition-colors">
              <ChevronRight className="w-4 h-4 stroke-[2.2]" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
