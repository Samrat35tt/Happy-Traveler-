"use client";

import React, { useState } from "react";
import {
  KidsClubIcon,
  InfantCareIcon,
  ConnectingRoomsIcon,
} from "./HappyTravelerIcons";
import {
  Calendar,
  Plus,
  Users,
  MoreHorizontal,
  ChevronRight,
  Lightbulb,
  MessageSquare,
  Sparkles,
  Waves,
  Building2,
  Accessibility,
  Tent,
} from "lucide-react";

interface MyTripsViewProps {
  onSelectTrip: (tripId: string) => void;
  onPlanNewTrip: () => void;
}

interface Trip {
  id: string;
  title: string;
  status: "Upcoming" | "Past" | "Draft";
  dates: string;
  duration: string;
  travelers: string;
  description: string;
  imageUrl: string;
  tags: {
    label: string;
    icon: React.ReactNode;
  }[];
}

export function MyTripsView({ onSelectTrip, onPlanNewTrip }: MyTripsViewProps) {
  const [activeTab, setActiveTab] = useState<"upcoming" | "past" | "drafts">("upcoming");

  const upcomingTrips: Trip[] = [
    {
      id: "orlando",
      title: "Orlando Family Trip",
      status: "Upcoming",
      dates: "Jun 10 – Jun 17, 2026",
      duration: "7 nights",
      travelers: "2 Adults, 2 Children (5 & 8), 1 Infant",
      description: "Family vacation to Orlando with theme parks, kids club, and infant-friendly stay options.",
      imageUrl: "/images/disney-castle.jpg",
      tags: [
        {
          label: "Theme Parks",
          icon: <Tent className="w-3.5 h-3.5 text-[#0c8756]" />,
        },
        {
          label: "Kids Club",
          icon: <KidsClubIcon />,
        },
        {
          label: "Infant Care",
          icon: (
            <div className="scale-80">
              <InfantCareIcon />
            </div>
          ),
        },
        {
          label: "Connecting Rooms",
          icon: (
            <div className="scale-75">
              <ConnectingRoomsIcon />
            </div>
          ),
        },
      ],
    },
    {
      id: "miami",
      title: "Miami Beach Getaway",
      status: "Upcoming",
      dates: "Aug 15 – Aug 20, 2026",
      duration: "5 nights",
      travelers: "2 Adults, 2 Children (5 & 8)",
      description: "A relaxed beach vacation with family-friendly hotels and nearby activities.",
      imageUrl: "/images/miami-beach.jpg",
      tags: [
        {
          label: "Beach",
          icon: <Waves className="w-3.5 h-3.5 text-[#0c8756]" />,
        },
        {
          label: "Kids Activities",
          icon: <KidsClubIcon />,
        },
        {
          label: "Family Suites",
          icon: <Building2 className="w-3.5 h-3.5 text-[#0c8756]" />,
        },
        {
          label: "Accessibility",
          icon: <Accessibility className="w-3.5 h-3.5 text-[#0c8756]" />,
        },
      ],
    },
  ];

  const pastTrips: Trip[] = [
    {
      id: "san-diego",
      title: "San Diego Zoo & Beach Holiday",
      status: "Past",
      dates: "Dec 18 – Dec 24, 2025",
      duration: "6 nights",
      travelers: "2 Adults, 2 Children",
      description: "Coastal escape exploring Balboa Park, Coronado beach, and family-friendly zoo safaris.",
      imageUrl: "/images/loews.jpg",
      tags: [
        { label: "Wildlife", icon: <Tent className="w-3.5 h-3.5 text-[#0c8756]" /> },
        { label: "Kids Club", icon: <KidsClubIcon /> },
      ],
    },
  ];

  const draftTrips: Trip[] = [
    {
      id: "tokyo",
      title: "Tokyo Disney & Kyoto Culture Trip",
      status: "Draft",
      dates: "Spring 2027 (Tentative)",
      duration: "10 nights",
      travelers: "2 Adults, 2 Children, 1 Infant",
      description: "Drafting bullet train transfers, family ryokan stays, and baby stroller rentals.",
      imageUrl: "/images/grand-floridian.jpg",
      tags: [
        { label: "Family Suites", icon: <Building2 className="w-3.5 h-3.5 text-[#0c8756]" /> },
        { label: "Theme Parks", icon: <Tent className="w-3.5 h-3.5 text-[#0c8756]" /> },
      ],
    },
  ];

  const displayedTrips =
    activeTab === "upcoming"
      ? upcomingTrips
      : activeTab === "past"
      ? pastTrips
      : draftTrips;

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12 animate-in fade-in duration-200">
      {/* 1. TOP HEADER: Title, Subtitle & Plan a New Trip Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-1">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-2xl bg-[#edf8f0] text-[#0c8756] flex items-center justify-center shrink-0 mt-0.5 shadow-2xs">
            <Calendar className="w-5.5 h-5.5 stroke-[2.2]" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-[28px] font-bold text-gray-900 tracking-tight leading-tight">
              My Trips
            </h1>
            <p className="text-xs sm:text-sm text-gray-500 mt-0.5 font-normal">
              Plan, track, and manage your family trips.
            </p>
          </div>
        </div>

        {/* + Plan a New Trip Button */}
        <div>
          <button
            onClick={onPlanNewTrip}
            className="flex items-center gap-2 rounded-2xl bg-[#0c8756] hover:bg-[#096a43] active:scale-95 transition-all text-white font-semibold text-sm px-4.5 py-2.5 shadow-sm"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Plan a New Trip</span>
          </button>
        </div>
      </div>

      {/* 2. FILTER PILL TABS */}
      <div className="flex items-center gap-2.5 pt-1">
        {/* Upcoming Tab */}
        <button
          onClick={() => setActiveTab("upcoming")}
          className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${
            activeTab === "upcoming"
              ? "bg-[#0c8756] text-white shadow-xs"
              : "bg-[#F8F3EC] border border-[#e5dfd4] text-gray-700 hover:bg-white"
          }`}
        >
          Upcoming (2)
        </button>

        {/* Past Tab */}
        <button
          onClick={() => setActiveTab("past")}
          className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${
            activeTab === "past"
              ? "bg-[#0c8756] text-white shadow-xs"
              : "bg-[#F8F3EC] border border-[#e5dfd4] text-gray-700 hover:bg-white"
          }`}
        >
          Past (3)
        </button>

        {/* Drafts Tab */}
        <button
          onClick={() => setActiveTab("drafts")}
          className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${
            activeTab === "drafts"
              ? "bg-[#0c8756] text-white shadow-xs"
              : "bg-[#F8F3EC] border border-[#e5dfd4] text-gray-700 hover:bg-white"
          }`}
        >
          Drafts (1)
        </button>
      </div>

      {/* 3. TRIP CARDS LIST */}
      <div className="space-y-4 pt-1">
        {displayedTrips.map((trip) => (
          <div
            key={trip.id}
            className="bg-white rounded-3xl border border-gray-200/90 p-4 sm:p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] hover:shadow-md transition-shadow group flex flex-col md:flex-row gap-5 items-stretch"
          >
            {/* Trip Thumbnail with Floating Status Pill */}
            <div className="relative w-full md:w-[260px] h-[165px] rounded-2xl overflow-hidden shrink-0 bg-gray-100">
              <img
                src={trip.imageUrl}
                alt={trip.title}
                className="w-full h-full object-cover group-hover:scale-103 transition-transform duration-300"
              />
              <div className="absolute top-3 left-3 bg-white/95 backdrop-blur-xs text-gray-800 text-[11px] font-semibold px-2.5 py-1 rounded-xl shadow-xs flex items-center gap-1.5 border border-white/60">
                <Calendar className="w-3 h-3 text-gray-600" />
                <span>{trip.status}</span>
              </div>
            </div>

            {/* Trip Information */}
            <div className="flex-1 flex flex-col justify-between py-0.5">
              <div>
                {/* Header Row: Title & More Options */}
                <div className="flex items-start justify-between gap-3">
                  <h3
                    onClick={() => onSelectTrip(trip.id)}
                    className="text-lg sm:text-[19px] font-bold text-gray-900 tracking-tight hover:text-[#0c8756] cursor-pointer transition-colors leading-snug"
                  >
                    {trip.title}
                  </h3>

                  <button
                    onClick={() => alert(`Options for ${trip.title}: Edit, Share, or Duplicate`)}
                    className="w-8 h-8 rounded-xl border border-gray-200 hover:bg-gray-50 text-gray-500 flex items-center justify-center shrink-0 transition-colors"
                    aria-label="Trip options"
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </button>
                </div>

                {/* Metadata Row: Dates & Travelers */}
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 mt-2 text-xs text-gray-700 font-medium">
                  <div className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-gray-500 shrink-0" />
                    <span>
                      {trip.dates} ({trip.duration})
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-gray-500 shrink-0" />
                    <span>{trip.travelers}</span>
                  </div>
                </div>

                {/* Description */}
                <p className="text-xs sm:text-[12.5px] text-gray-500 mt-2 font-normal leading-relaxed">
                  {trip.description}
                </p>
              </div>

              {/* Bottom Tags Row + Chevron Action Button */}
              <div className="flex items-center justify-between gap-3 pt-3 mt-3 border-t border-gray-100/70">
                {/* Amenity & Feature Tags */}
                <div className="flex flex-wrap items-center gap-2">
                  {trip.tags.map((tag, idx) => (
                    <div
                      key={idx}
                      className="flex items-center gap-1.5 bg-[#edf8f0] text-gray-900 px-3 py-1.5 rounded-xl text-xs font-medium hover:bg-[#e1f3e5] transition-colors"
                    >
                      <span className="shrink-0">{tag.icon}</span>
                      <span>{tag.label}</span>
                    </div>
                  ))}
                </div>

                {/* Forward Chevron Button */}
                <button
                  onClick={() => onSelectTrip(trip.id)}
                  className="w-9 h-9 rounded-xl bg-gray-50 hover:bg-[#edf8f0] text-gray-600 hover:text-[#0c8756] flex items-center justify-center shrink-0 transition-colors border border-gray-100 shadow-2xs group-hover:border-emerald-200"
                  aria-label="View trip details"
                >
                  <ChevronRight className="w-4.5 h-4.5 stroke-[2.2]" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* 4. BOTTOM CALLOUT BANNER: Planning another trip? */}
      <div className="bg-[#F8F3EC] rounded-3xl border border-[#e5dfd4] p-4.5 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 mt-6 shadow-2xs">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-2xl bg-white text-[#0c8756] flex items-center justify-center shrink-0 shadow-2xs border border-[#e5dfd4]">
            <Lightbulb className="w-5.5 h-5.5 stroke-[2.2]" />
          </div>
          <div>
            <h4 className="font-bold text-base text-gray-900 tracking-tight">
              Planning another trip?
            </h4>
            <p className="text-xs sm:text-sm text-gray-600 mt-0.5 leading-snug">
              Chat with HappyTraveler to explore hotels, compare options, and get information based on your family's needs.
            </p>
          </div>
        </div>

        {/* Chat & Plan Button */}
        <button
          onClick={onPlanNewTrip}
          className="flex items-center gap-2 rounded-2xl bg-white border border-[#0c8756] text-[#0c8756] hover:bg-[#f5faf6] active:scale-95 transition-all text-xs sm:text-sm font-semibold px-4.5 py-2.5 shrink-0 shadow-2xs"
        >
          <MessageSquare className="w-4 h-4 stroke-[2.2]" />
          <span>Chat & Plan</span>
        </button>
      </div>
    </div>
  );
}
