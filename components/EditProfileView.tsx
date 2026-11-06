"use client";

import React, { useState } from "react";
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
} from "lucide-react";

interface EditProfileViewProps {
  onBack: () => void;
  onSave: () => void;
}

export function EditProfileView({ onBack, onSave }: EditProfileViewProps) {
  // Personal Info Form State
  const [fullName, setFullName] = useState("Samrat Saha");
  const [email, setEmail] = useState("samrat@example.com");
  const [location, setLocation] = useState("Kolkata, India");

  // Travel Preferences Toggle State
  const [selectedPrefs, setSelectedPrefs] = useState<{ [key: string]: boolean }>({
    kidsClub: true,
    infantCare: true,
    connectingRooms: true,
    accessible: false,
    familySuites: false,
    pool: false,
  });

  const togglePref = (key: string) => {
    setSelectedPrefs((prev) => ({ ...prev, [key]: !prev[key] }));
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
  const [destinations, setDestinations] = useState<string[]>(["Orlando", "Miami"]);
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
              Update your personal details, family information, and travel preferences.
            </p>
          </div>
        </div>

        {/* Action Buttons: Cancel & Save Changes */}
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
            onClick={onSave}
            className="rounded-xl bg-[#0c8756] hover:bg-[#096a43] px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors"
          >
            Save Changes
          </button>
        </div>
      </div>

      {/* SECTION 1: PERSONAL DETAILS & MY FAMILY */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Card 1: Personal Details */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between">
          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5">
            {/* Avatar with Camera badge */}
            <div className="relative shrink-0">
              <div className="w-20 h-20 rounded-full bg-[#dff3e5] flex items-center justify-center text-[#0c8756] font-bold text-3xl shadow-inner">
                S
              </div>
              <button
                type="button"
                onClick={() => alert("Upload new profile photo")}
                className="absolute bottom-0 right-0 w-6.5 h-6.5 rounded-full bg-[#0c8756] border-2 border-white flex items-center justify-center text-white shadow-xs hover:bg-[#096a43] transition-colors"
                aria-label="Upload photo"
              >
                <Camera className="w-3.5 h-3.5 stroke-[2.2]" />
              </button>
            </div>

            {/* Inputs Form */}
            <div className="w-full space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-gray-800 mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-sm text-gray-900 outline-none focus:border-[#0c8756] focus:ring-1 focus:ring-[#0c8756] transition-all"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-800 mb-1">
                  Email
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-sm text-gray-900 outline-none focus:border-[#0c8756] focus:ring-1 focus:ring-[#0c8756] transition-all"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-800 mb-1">
                  Location
                </label>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    className="w-full rounded-xl border border-gray-200 bg-white pl-9 pr-9 py-2 text-sm text-gray-900 outline-none focus:border-[#0c8756] focus:ring-1 focus:ring-[#0c8756] transition-all"
                  />
                  <ChevronDown className="w-4 h-4 text-gray-500 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Card 2: My Family */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-2">
              <div>
                <div className="flex items-center gap-2 text-gray-900 font-bold text-[16px]">
                  <Users className="w-5 h-5 text-[#0c8756]" />
                  <span>My Family</span>
                </div>
                <p className="text-xs text-gray-500 mt-0.5">
                  Add family members who travel with you.
                </p>
              </div>

              <button
                type="button"
                onClick={() => alert("Add a new family member")}
                className="flex items-center gap-1.5 rounded-xl border border-[#0c8756] text-[#0c8756] hover:bg-[#edf8f0] px-3 py-1.5 text-xs font-semibold transition-colors"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.4]" />
                <span>Add Member</span>
              </button>
            </div>

            {/* Family Members Row with Edit Badges */}
            <div className="pt-4 flex items-center justify-between sm:justify-start sm:gap-6 overflow-x-auto pb-1">
              {/* Member 1: Samrat */}
              <div className="flex flex-col items-center text-center relative group">
                <div className="relative">
                  <AvatarSamrat size={52} />
                  <div className="absolute -top-1 -right-1 w-4.5 h-4.5 rounded-full bg-white border border-gray-200 shadow-2xs flex items-center justify-center text-gray-600 hover:text-emerald-700 cursor-pointer">
                    <Pencil className="w-2.5 h-2.5" />
                  </div>
                </div>
                <div className="text-xs font-bold text-gray-800 mt-2">Samrat</div>
                <div className="text-[11px] text-gray-500">(You)</div>
              </div>

              {/* Member 2: Spouse */}
              <div className="flex flex-col items-center text-center relative group">
                <div className="relative">
                  <AvatarSpouse size={52} />
                  <div className="absolute -top-1 -right-1 w-4.5 h-4.5 rounded-full bg-white border border-gray-200 shadow-2xs flex items-center justify-center text-gray-600 hover:text-emerald-700 cursor-pointer">
                    <Pencil className="w-2.5 h-2.5" />
                  </div>
                </div>
                <div className="text-xs font-bold text-gray-800 mt-2">Spouse</div>
                <div className="text-[11px] text-gray-500">Adult</div>
              </div>

              {/* Member 3: Child 1 */}
              <div className="flex flex-col items-center text-center relative group">
                <div className="relative">
                  <AvatarChild1 size={52} />
                  <div className="absolute -top-1 -right-1 w-4.5 h-4.5 rounded-full bg-white border border-gray-200 shadow-2xs flex items-center justify-center text-gray-600 hover:text-emerald-700 cursor-pointer">
                    <Pencil className="w-2.5 h-2.5" />
                  </div>
                </div>
                <div className="text-xs font-bold text-gray-800 mt-2">Child 1</div>
                <div className="text-[11px] text-gray-500">Age 8</div>
              </div>

              {/* Member 4: Child 2 */}
              <div className="flex flex-col items-center text-center relative group">
                <div className="relative">
                  <AvatarChild2 size={52} />
                  <div className="absolute -top-1 -right-1 w-4.5 h-4.5 rounded-full bg-white border border-gray-200 shadow-2xs flex items-center justify-center text-gray-600 hover:text-emerald-700 cursor-pointer">
                    <Pencil className="w-2.5 h-2.5" />
                  </div>
                </div>
                <div className="text-xs font-bold text-gray-800 mt-2">Child 2</div>
                <div className="text-[11px] text-gray-500">Age 5</div>
              </div>

              {/* Member 5: Infant */}
              <div className="flex flex-col items-center text-center relative group">
                <div className="relative">
                  <AvatarInfant size={52} />
                  <div className="absolute -top-1 -right-1 w-4.5 h-4.5 rounded-full bg-white border border-gray-200 shadow-2xs flex items-center justify-center text-gray-600 hover:text-emerald-700 cursor-pointer">
                    <Pencil className="w-2.5 h-2.5" />
                  </div>
                </div>
                <div className="text-xs font-bold text-gray-800 mt-2">Infant</div>
                <div className="text-[11px] text-gray-500">Age 1</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 2: TRAVEL PREFERENCES & TRAVEL INTERESTS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Card 1: Travel Preferences */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-gray-900 font-bold text-[16px]">
              <SlidersHorizontal className="w-5 h-5 text-[#0c8756]" />
              <span>Travel Preferences</span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5 pb-4">
              Tell us what matters most for your family trips.
            </p>

            {/* 6 Preferences Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* 1. Kids Club */}
              <button
                type="button"
                onClick={() => togglePref("kidsClub")}
                className={`p-3 rounded-2xl border text-left flex items-start justify-between transition-all ${
                  selectedPrefs.kidsClub
                    ? "bg-[#edf8f0] border-[#c0e8cb] text-gray-900"
                    : "bg-white border-gray-200 hover:border-gray-300 text-gray-700"
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <div className="shrink-0 mt-0.5">
                    <KidsClubIcon />
                  </div>
                  <div className="text-xs font-medium leading-snug">
                    Kids club /<br />Kids activities
                  </div>
                </div>
                <div
                  className={`w-4.5 h-4.5 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                    selectedPrefs.kidsClub
                      ? "bg-[#0c8756] text-white"
                      : "border border-gray-300"
                  }`}
                >
                  {selectedPrefs.kidsClub && <Check className="w-3 h-3 stroke-[3]" />}
                </div>
              </button>

              {/* 2. Infant Care */}
              <button
                type="button"
                onClick={() => togglePref("infantCare")}
                className={`p-3 rounded-2xl border text-left flex items-start justify-between transition-all ${
                  selectedPrefs.infantCare
                    ? "bg-[#edf8f0] border-[#c0e8cb] text-gray-900"
                    : "bg-white border-gray-200 hover:border-gray-300 text-gray-700"
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <div className="shrink-0 mt-0.5 scale-90">
                    <InfantCareIcon />
                  </div>
                  <div className="text-xs font-medium leading-snug">
                    Infant care /<br />Babysitting
                  </div>
                </div>
                <div
                  className={`w-4.5 h-4.5 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                    selectedPrefs.infantCare
                      ? "bg-[#0c8756] text-white"
                      : "border border-gray-300"
                  }`}
                >
                  {selectedPrefs.infantCare && <Check className="w-3 h-3 stroke-[3]" />}
                </div>
              </button>

              {/* 3. Connecting Rooms */}
              <button
                type="button"
                onClick={() => togglePref("connectingRooms")}
                className={`p-3 rounded-2xl border text-left flex items-start justify-between transition-all ${
                  selectedPrefs.connectingRooms
                    ? "bg-[#edf8f0] border-[#c0e8cb] text-gray-900"
                    : "bg-white border-gray-200 hover:border-gray-300 text-gray-700"
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <div className="shrink-0 mt-0.5 scale-90">
                    <ConnectingRoomsIcon />
                  </div>
                  <div className="text-xs font-medium leading-snug">
                    Connecting<br />rooms
                  </div>
                </div>
                <div
                  className={`w-4.5 h-4.5 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                    selectedPrefs.connectingRooms
                      ? "bg-[#0c8756] text-white"
                      : "border border-gray-300"
                  }`}
                >
                  {selectedPrefs.connectingRooms && <Check className="w-3 h-3 stroke-[3]" />}
                </div>
              </button>

              {/* 4. Accessible */}
              <button
                type="button"
                onClick={() => togglePref("accessible")}
                className={`p-3 rounded-2xl border text-left flex items-start justify-between transition-all ${
                  selectedPrefs.accessible
                    ? "bg-[#edf8f0] border-[#c0e8cb] text-gray-900"
                    : "bg-white border-gray-200 hover:border-gray-300 text-gray-700"
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <Accessibility className="w-5 h-5 text-[#0c8756] shrink-0 mt-0.5" />
                  <div className="text-xs font-medium leading-snug">
                    Accessible<br />
                    <span className="text-[11px] text-gray-500">(wheelchair, step-free)</span>
                  </div>
                </div>
                <div
                  className={`w-4.5 h-4.5 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                    selectedPrefs.accessible
                      ? "bg-[#0c8756] text-white"
                      : "border border-gray-300"
                  }`}
                >
                  {selectedPrefs.accessible && <Check className="w-3 h-3 stroke-[3]" />}
                </div>
              </button>

              {/* 5. Family Suites */}
              <button
                type="button"
                onClick={() => togglePref("familySuites")}
                className={`p-3 rounded-2xl border text-left flex items-start justify-between transition-all ${
                  selectedPrefs.familySuites
                    ? "bg-[#edf8f0] border-[#c0e8cb] text-gray-900"
                    : "bg-white border-gray-200 hover:border-gray-300 text-gray-700"
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <Building2 className="w-5 h-5 text-[#0c8756] shrink-0 mt-0.5" />
                  <div className="text-xs font-medium leading-snug">
                    Family suites<br />
                    <span className="text-[11px] text-gray-500">(more space)</span>
                  </div>
                </div>
                <div
                  className={`w-4.5 h-4.5 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                    selectedPrefs.familySuites
                      ? "bg-[#0c8756] text-white"
                      : "border border-gray-300"
                  }`}
                >
                  {selectedPrefs.familySuites && <Check className="w-3 h-3 stroke-[3]" />}
                </div>
              </button>

              {/* 6. Swimming Pool */}
              <button
                type="button"
                onClick={() => togglePref("pool")}
                className={`p-3 rounded-2xl border text-left flex items-start justify-between transition-all ${
                  selectedPrefs.pool
                    ? "bg-[#edf8f0] border-[#c0e8cb] text-gray-900"
                    : "bg-white border-gray-200 hover:border-gray-300 text-gray-700"
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <Waves className="w-5 h-5 text-[#0c8756] shrink-0 mt-0.5" />
                  <div className="text-xs font-medium leading-snug">
                    Swimming pool
                  </div>
                </div>
                <div
                  className={`w-4.5 h-4.5 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                    selectedPrefs.pool
                      ? "bg-[#0c8756] text-white"
                      : "border border-gray-300"
                  }`}
                >
                  {selectedPrefs.pool && <Check className="w-3 h-3 stroke-[3]" />}
                </div>
              </button>
            </div>
          </div>
        </div>

        {/* Card 2: Travel Interests */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-gray-900 font-bold text-[16px]">
              <Compass className="w-5 h-5 text-[#0c8756]" />
              <span>Travel Interests</span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5 pb-4">
              The types of trips your family enjoys.
            </p>

            {/* Checkbox Options */}
            <div className="space-y-3 pt-1">
              {/* Option 1: Theme parks */}
              <label
                onClick={() => toggleInterest("themeParks")}
                className="flex items-center gap-3 cursor-pointer group select-none"
              >
                <div
                  className={`w-5 h-5 rounded-md flex items-center justify-center transition-colors ${
                    interests.themeParks
                      ? "bg-[#0c8756] text-white"
                      : "border border-gray-300 group-hover:border-gray-400"
                  }`}
                >
                  {interests.themeParks && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                </div>
                <span className="text-xs sm:text-[13px] text-gray-800 font-medium">
                  Theme parks (e.g., Disney, Universal)
                </span>
              </label>

              {/* Option 2: Beach vacations */}
              <label
                onClick={() => toggleInterest("beach")}
                className="flex items-center gap-3 cursor-pointer group select-none"
              >
                <div
                  className={`w-5 h-5 rounded-md flex items-center justify-center transition-colors ${
                    interests.beach
                      ? "bg-[#0c8756] text-white"
                      : "border border-gray-300 group-hover:border-gray-400"
                  }`}
                >
                  {interests.beach && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                </div>
                <span className="text-xs sm:text-[13px] text-gray-800 font-medium">
                  Beach vacations
                </span>
              </label>

              {/* Option 3: City exploration */}
              <label
                onClick={() => toggleInterest("city")}
                className="flex items-center gap-3 cursor-pointer group select-none"
              >
                <div
                  className={`w-5 h-5 rounded-md flex items-center justify-center transition-colors ${
                    interests.city
                      ? "bg-[#0c8756] text-white"
                      : "border border-gray-300 group-hover:border-gray-400"
                  }`}
                >
                  {interests.city && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                </div>
                <span className="text-xs sm:text-[13px] text-gray-700">
                  City exploration
                </span>
              </label>

              {/* Option 4: Nature & outdoor trips */}
              <label
                onClick={() => toggleInterest("nature")}
                className="flex items-center gap-3 cursor-pointer group select-none"
              >
                <div
                  className={`w-5 h-5 rounded-md flex items-center justify-center transition-colors ${
                    interests.nature
                      ? "bg-[#0c8756] text-white"
                      : "border border-gray-300 group-hover:border-gray-400"
                  }`}
                >
                  {interests.nature && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                </div>
                <span className="text-xs sm:text-[13px] text-gray-700">
                  Nature & outdoor trips
                </span>
              </label>

              {/* Option 5: Other */}
              <label
                onClick={() => toggleInterest("other")}
                className="flex items-center gap-3 cursor-pointer group select-none"
              >
                <div
                  className={`w-5 h-5 rounded-md flex items-center justify-center transition-colors ${
                    interests.other
                      ? "bg-[#0c8756] text-white"
                      : "border border-gray-300 group-hover:border-gray-400"
                  }`}
                >
                  {interests.other && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                </div>
                <span className="text-xs sm:text-[13px] text-gray-700">
                  Other
                </span>
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 3: FREQUENTLY TRAVELED DESTINATIONS & TRAVEL STYLE */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Card 1: Frequently Traveled Destinations */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-gray-900 font-bold text-[16px]">
              <MapPin className="w-5 h-5 text-[#0c8756]" />
              <span>Frequently Traveled Destinations</span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5 pb-4">
              Places your family visits often or plans to visit soon.
            </p>

            {/* Destination tags */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              {destinations.map((dest) => (
                <div
                  key={dest}
                  className="flex items-center gap-2 bg-[#edf8f0] text-gray-900 pl-3.5 pr-2.5 py-1.5 rounded-xl text-xs font-medium border border-[#cbead3]"
                >
                  <span>{dest}</span>
                  <button
                    type="button"
                    onClick={() => removeDestination(dest)}
                    className="w-4 h-4 rounded-full hover:bg-emerald-200 text-gray-600 flex items-center justify-center transition-colors"
                  >
                    <X className="w-3 h-3 stroke-[2.2]" />
                  </button>
                </div>
              ))}

              {isAddingDest ? (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newDestInput}
                    onChange={(e) => setNewDestInput(e.target.value)}
                    placeholder="City name..."
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addDestination();
                      }
                    }}
                    className="border border-emerald-500 rounded-xl px-3 py-1.5 text-xs outline-none w-32"
                  />
                  <button
                    type="button"
                    onClick={addDestination}
                    className="bg-[#0c8756] text-white px-2.5 py-1.5 rounded-xl text-xs font-semibold"
                  >
                    Add
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAddingDest(false)}
                    className="text-gray-400 hover:text-gray-600 text-xs"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsAddingDest(true)}
                  className="flex items-center gap-1.5 rounded-xl border border-[#0c8756] text-[#0c8756] hover:bg-[#edf8f0] px-3 py-1.5 text-xs font-semibold transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[2.2]" />
                  <span>Add Destination</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Card 2: Travel Style */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-gray-900 font-bold text-[16px]">
              <Luggage className="w-5 h-5 text-[#0c8756]" />
              <span>Travel Style</span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5 pb-4">
              How do you usually prefer to travel?
            </p>

            {/* 3 Travel Style Choices */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              {/* 1. Family-focused */}
              <button
                type="button"
                onClick={() => setSelectedStyle("family")}
                className={`p-3 rounded-2xl border text-left flex items-start justify-between transition-all ${
                  selectedStyle === "family"
                    ? "bg-[#edf8f0] border-[#c0e8cb] text-gray-900"
                    : "bg-white border-gray-200 hover:border-gray-300 text-gray-700"
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <div className="shrink-0 mt-0.5">
                    <KidsClubIcon />
                  </div>
                  <div className="text-xs font-medium leading-snug">
                    Family-focused<br />
                    <span className="text-[11px] text-gray-500">(kids & parents)</span>
                  </div>
                </div>
                {selectedStyle === "family" && (
                  <div className="w-4.5 h-4.5 rounded-full bg-[#0c8756] text-white flex items-center justify-center shrink-0 mt-0.5">
                    <Check className="w-3 h-3 stroke-[3]" />
                  </div>
                )}
              </button>

              {/* 2. Relaxed */}
              <button
                type="button"
                onClick={() => setSelectedStyle("relaxed")}
                className={`p-3 rounded-2xl border text-left flex items-start justify-between transition-all ${
                  selectedStyle === "relaxed"
                    ? "bg-[#edf8f0] border-[#c0e8cb] text-gray-900"
                    : "bg-white border-gray-200 hover:border-gray-300 text-gray-700"
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <Palmtree className="w-5 h-5 text-[#0c8756] shrink-0 mt-0.5" />
                  <div className="text-xs font-medium leading-snug">
                    Relaxed<br />
                    <span className="text-[11px] text-gray-500">(leisure & comfort)</span>
                  </div>
                </div>
                {selectedStyle === "relaxed" && (
                  <div className="w-4.5 h-4.5 rounded-full bg-[#0c8756] text-white flex items-center justify-center shrink-0 mt-0.5">
                    <Check className="w-3 h-3 stroke-[3]" />
                  </div>
                )}
              </button>

              {/* 3. Flexible */}
              <button
                type="button"
                onClick={() => setSelectedStyle("flexible")}
                className={`p-3 rounded-2xl border text-left flex items-start justify-between transition-all ${
                  selectedStyle === "flexible"
                    ? "bg-[#edf8f0] border-[#c0e8cb] text-gray-900"
                    : "bg-white border-gray-200 hover:border-gray-300 text-gray-700"
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <Sliders className="w-5 h-5 text-[#0c8756] shrink-0 mt-0.5" />
                  <div className="text-xs font-medium leading-snug">
                    Flexible<br />
                    <span className="text-[11px] text-gray-500">(open to options)</span>
                  </div>
                </div>
                {selectedStyle === "flexible" && (
                  <div className="w-4.5 h-4.5 rounded-full bg-[#0c8756] text-white flex items-center justify-center shrink-0 mt-0.5">
                    <Check className="w-3 h-3 stroke-[3]" />
                  </div>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
