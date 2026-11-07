"use client";

import React, { useState, useEffect } from "react";
import {
  Users,
  Bed,
  MessageSquare,
  Bookmark,
  MapPin,
  Calendar,
  ChevronDown,
  ArrowRight,
  TrendingUp,
  UploadCloud,
  Plus,
  Shield,
  FileSpreadsheet,
  CheckCircle2,
  Clock,
} from "lucide-react";

interface AdminDashboardViewProps {
  onNavigateToHotels: () => void;
  onNavigateToUsers: () => void;
  onNavigateToUpload: () => void;
  onAddNewHotel: () => void;
  onAddNewUser: () => void;
  onShowToast: (msg: string) => void;
}

export function AdminDashboardView({
  onNavigateToHotels,
  onNavigateToUsers,
  onNavigateToUpload,
  onAddNewHotel,
  onAddNewUser,
  onShowToast,
}: AdminDashboardViewProps) {
  const [dateRange, setDateRange] = useState("Last 30 Days");
  const [stats, setStats] = useState(() => {
    if (typeof window !== "undefined") {
      try {
        const cached = sessionStorage.getItem("happytraveler_admin_dashboard_cache");
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed && typeof parsed === "object") {
            return {
              totalUsers: parsed.totalUsers ?? 0,
              totalHotels: parsed.totalHotels ?? 0,
              totalQueries: parsed.totalQueries ?? 0,
              totalSaves: parsed.totalSaves ?? 0,
              topDestination: parsed.topDestination || "Orlando, FL",
              topDestinationQueries: parsed.topDestinationQueries ?? 0,
              isLoading: false,
            };
          }
        }
      } catch (e) {}
    }
    return {
      totalUsers: 0,
      totalHotels: 0,
      totalQueries: 0,
      totalSaves: 0,
      topDestination: "Orlando, FL",
      topDestinationQueries: 0,
      isLoading: true,
    };
  });

  useEffect(() => {
    let isMounted = true;
    async function loadStats() {
      try {
        const res = await fetch("/api/admin/data");
        if (res.ok) {
          const json = await res.json();
          if (json.success && json.data && isMounted) {
            const nextStats = {
              totalUsers: json.data.totalUsers ?? 0,
              totalHotels: json.data.totalHotels ?? 0,
              totalQueries: json.data.totalQueries ?? 0,
              totalSaves: json.data.totalSaves ?? 0,
              topDestination: json.data.hotels?.[0]?.destination || "Orlando, FL",
              topDestinationQueries: json.data.totalQueries ?? 0,
              isLoading: false,
            };
            setStats(nextStats);
            try {
              sessionStorage.setItem("happytraveler_admin_dashboard_cache", JSON.stringify(nextStats));
            } catch (e) {}
          }
        }
      } catch (e) {
        console.error("Failed to load admin stats", e);
      } finally {
        if (isMounted) {
          setStats((prev) => ({ ...prev, isLoading: false }));
        }
      }
    }
    loadStats();
    return () => {
      isMounted = false;
    };
  }, []);

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* 1. Header Title & Date Range Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 tracking-tight">
            Dashboard
          </h1>
          <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
            Overview of platform activity, hotels, users, and travel trends.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => onShowToast("Filter changed to Last 30 Days")}
            className="flex items-center gap-2 bg-white border border-gray-200 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold text-gray-700 shadow-2xs hover:bg-gray-50 transition-colors"
          >
            <Calendar className="w-4 h-4 text-gray-500" />
            <span>{dateRange}</span>
            <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
          </button>
        </div>
      </div>

      {/* 2. Top 5 KPI Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4.5">
        {/* Total Users */}
        <div
          onClick={onNavigateToUsers}
          className="bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs flex flex-col justify-between cursor-pointer hover:border-[#4B5F9B] hover:shadow-xs transition-all"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Total Users</span>
            <div className="w-10 h-10 rounded-xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl sm:text-3xl font-extrabold text-gray-900 tracking-tight">
              {stats.isLoading ? "..." : stats.totalUsers.toLocaleString()}
            </div>
            <div className="mt-2 flex items-center gap-1.5">
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#ECF1F9] text-[#4B5F9B]">
                Live in Supabase
              </span>
            </div>
          </div>
        </div>

        {/* Total Hotels */}
        <div
          onClick={onNavigateToHotels}
          className="bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs flex flex-col justify-between cursor-pointer hover:border-[#4B5F9B] hover:shadow-xs transition-all"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Total Hotels</span>
            <div className="w-10 h-10 rounded-xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center shrink-0">
              <Bed className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl sm:text-3xl font-extrabold text-gray-900 tracking-tight">
              {stats.isLoading ? "..." : stats.totalHotels.toLocaleString()}
            </div>
            <div className="mt-2 flex items-center gap-1.5">
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#ECF1F9] text-[#4B5F9B]">
                Verified Catalog
              </span>
            </div>
          </div>
        </div>

        {/* Total Queries */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs flex flex-col justify-between hover:border-[#4B5F9B] transition-all">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Total Queries</span>
            <div className="w-10 h-10 rounded-xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center shrink-0">
              <MessageSquare className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl sm:text-3xl font-extrabold text-gray-900 tracking-tight">
              {stats.isLoading ? "..." : stats.totalQueries.toLocaleString()}
            </div>
            <div className="mt-2 flex items-center gap-1.5">
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#ECF1F9] text-[#4B5F9B]">
                Live Inquiries
              </span>
            </div>
          </div>
        </div>

        {/* Saved Hotels */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs flex flex-col justify-between hover:border-[#4B5F9B] transition-all">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Saved Hotels</span>
            <div className="w-10 h-10 rounded-xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center shrink-0">
              <Bookmark className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl sm:text-3xl font-extrabold text-gray-900 tracking-tight">
              {stats.isLoading ? "..." : stats.totalSaves.toLocaleString()}
            </div>
            <div className="mt-2 flex items-center gap-1.5">
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#ECF1F9] text-[#4B5F9B]">
                User Bookmarks
              </span>
            </div>
          </div>
        </div>

        {/* Top Destination */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs flex flex-col justify-between hover:border-[#4B5F9B] transition-all sm:col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Top Destination</span>
            <div className="w-10 h-10 rounded-xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center shrink-0">
              <MapPin className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-xl sm:text-2xl font-extrabold text-gray-900 truncate">
              {stats.isLoading ? "..." : stats.topDestination}
            </div>
            <div className="mt-2 text-xs font-medium text-gray-500">
              {stats.totalHotels} properties active
            </div>
          </div>
        </div>
      </div>

      {/* 3. Row 2: Queries Trend, Queries by Region, Top Destinations */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Queries Trend (6 cols) */}
        <div className="lg:col-span-6 bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-gray-900">Queries Trend</h2>
              <span className="text-gray-400 text-xs">ⓘ</span>
            </div>
            <span className="text-xs font-semibold text-[#4B5F9B] bg-[#ECF1F9] px-2.5 py-1 rounded-full">
              +18.2% vs prev
            </span>
          </div>

          {/* Multi-Colored Bar Chart */}
          <div className="relative h-48 w-full flex flex-col justify-between pt-1">
            <div className="flex-1 flex items-end justify-between gap-1.5 sm:gap-2 px-1 sm:px-2 pb-2 border-b border-gray-100">
              {[
                { date: "Oct 7", value: 850, pct: "42%", color: "bg-[#4B5F9B]" },
                { date: "Oct 11", value: 920, pct: "46%", color: "bg-[#6366F1]" },
                { date: "Oct 15", value: 1040, pct: "52%", color: "bg-[#3B82F6]" },
                { date: "Oct 19", value: 1180, pct: "59%", color: "bg-[#0EA5E9]" },
                { date: "Oct 23", value: 960, pct: "48%", color: "bg-[#10B981]" },
                { date: "Oct 27", value: 1420, pct: "71%", color: "bg-[#F59E0B]" },
                { date: "Oct 31", value: 890, pct: "44%", color: "bg-[#EC4899]" },
                { date: "Nov 4", value: 1842, pct: "92%", color: "bg-[#8B5CF6]" },
                { date: "Nov 6", value: 1680, pct: "84%", color: "bg-[#3D4E80]" },
              ].map((item, idx) => (
                <div key={idx} className="flex-1 flex flex-col items-center gap-1 group h-full justify-end">
                  <span className="text-[10px] font-bold text-gray-700 opacity-0 group-hover:opacity-100 transition-opacity">
                    {item.value}
                  </span>
                  <div
                    style={{ height: item.pct }}
                    className={`w-full max-w-[28px] rounded-t-lg ${item.color} shadow-xs transition-all duration-300 group-hover:scale-y-105 group-hover:brightness-110 cursor-pointer`}
                    title={`${item.date}: ${item.value.toLocaleString()} queries`}
                  />
                  <span className="text-[10px] font-semibold text-gray-500 whitespace-nowrap">
                    {item.date}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Queries by Region (3 cols) */}
        <div className="lg:col-span-3 bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs flex flex-col justify-between">
          <h2 className="text-sm font-bold text-gray-900 mb-2">Queries by Region</h2>

          <div className="flex flex-col items-center">
            {/* Donut Chart representation */}
            <div className="relative w-28 h-28 my-1 flex items-center justify-center">
              <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90">
                <circle cx="18" cy="18" r="14" fill="transparent" stroke="#1B2544" strokeWidth="4.5" strokeDasharray="34.8 65.2" strokeDashoffset="0" />
                <circle cx="18" cy="18" r="14" fill="transparent" stroke="#4B5F9B" strokeWidth="4.5" strokeDasharray="15.6 84.4" strokeDashoffset="-34.8" />
                <circle cx="18" cy="18" r="14" fill="transparent" stroke="#6B7FB5" strokeWidth="4.5" strokeDasharray="12.4 87.6" strokeDashoffset="-50.4" />
                <circle cx="18" cy="18" r="14" fill="transparent" stroke="#9DB0DE" strokeWidth="4.5" strokeDasharray="9.7 90.3" strokeDashoffset="-62.8" />
                <circle cx="18" cy="18" r="14" fill="transparent" stroke="#3d4e80" strokeWidth="4.5" strokeDasharray="6.8 93.2" strokeDashoffset="-72.5" />
                <circle cx="18" cy="18" r="14" fill="transparent" stroke="#d4deec" strokeWidth="4.5" strokeDasharray="20.7 79.3" strokeDashoffset="-79.3" />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-xs font-bold text-gray-900 leading-none">
                  {stats.isLoading ? "..." : stats.totalQueries.toLocaleString()}
                </span>
                <span className="text-[9px] text-gray-400 mt-0.5">Queries</span>
              </div>
            </div>

            {/* Region Legend - Clear unclipped layout */}
            <div className="w-full space-y-1.5 mt-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-gray-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#1B2544] shrink-0" />
                  Florida
                </span>
                <span className="font-semibold text-gray-900">34.8%</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-gray-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#4B5F9B] shrink-0" />
                  California
                </span>
                <span className="font-semibold text-gray-900">15.6%</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-gray-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#6B7FB5] shrink-0" />
                  New York
                </span>
                <span className="font-semibold text-gray-900">12.4%</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-gray-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#9DB0DE] shrink-0" />
                  Texas
                </span>
                <span className="font-semibold text-gray-900">9.7%</span>
              </div>
            </div>
          </div>
        </div>

        {/* Top Destinations by Queries (3 cols) */}
        <div className="lg:col-span-3 bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold text-gray-900">Top Destinations</h2>
              <span className="text-[11px] text-gray-400">(by Queries)</span>
            </div>

            <div className="space-y-3">
              {[
                { rank: 1, name: "Orlando, FL", count: "3,842" },
                { rank: 2, name: "Miami, FL", count: "2,967" },
                { rank: 3, name: "New York, NY", count: "1,890" },
                { rank: 4, name: "Los Angeles, CA", count: "1,403" },
                { rank: 5, name: "Las Vegas, NV", count: "1,189" },
              ].map((item) => (
                <div key={item.rank} className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2.5">
                    <span className="w-5 font-bold text-gray-400">{item.rank}</span>
                    <span className="font-semibold text-gray-800">{item.name}</span>
                  </div>
                  <span className="font-bold text-gray-900">{item.count}</span>
                </div>
              ))}
            </div>
          </div>

          <button
            onClick={() => onShowToast("Loaded all 50 US destinations rankings")}
            className="w-full text-center text-xs font-semibold text-[#4B5F9B] hover:text-[#3d4e80] mt-3 pt-2.5 border-t border-gray-100 flex items-center justify-center gap-1 transition-colors"
          >
            <span>View All Destinations</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 4. Row 3: Most Preferred Hotels, Popular Destinations, Hotel Data Upload */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Most Preferred Hotels (6 cols) */}
        <div className="lg:col-span-6 bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-gray-900">Most Preferred Hotels</h2>
            <button
              onClick={onNavigateToHotels}
              className="text-xs font-semibold text-[#4B5F9B] hover:underline flex items-center gap-1"
            >
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-gray-100 text-[11px] font-bold text-gray-400">
                  <th className="pb-2 font-semibold">#</th>
                  <th className="pb-2 font-semibold">Hotel Name</th>
                  <th className="pb-2 font-semibold text-center">Saved</th>
                  <th className="pb-2 font-semibold text-center">Queries</th>
                  <th className="pb-2 font-semibold">Preference</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {[
                  { rank: 1, name: "Loews Royal Pacific Resort", saved: "4,128", queries: "5,642", pct: "30.1%" },
                  { rank: 2, name: "Disney's Grand Floridian", saved: "3,976", queries: "4,981", pct: "26.5%" },
                  { rank: 3, name: "Hilton Orlando Buena Vista", saved: "2,844", queries: "3,297", pct: "17.6%" },
                  { rank: 4, name: "JW Marriott Orlando", saved: "1,982", queries: "2,356", pct: "12.6%" },
                  { rank: 5, name: "Hyatt Regency Orlando", saved: "1,743", queries: "2,118", pct: "11.3%" },
                ].map((hotel) => (
                  <tr key={hotel.rank} className="hover:bg-gray-50/60 transition-colors">
                    <td className="py-2.5 font-bold text-gray-400">{hotel.rank}</td>
                    <td className="py-2.5 font-semibold text-gray-900 truncate max-w-[190px]">{hotel.name}</td>
                    <td className="py-2.5 text-center text-gray-700">{hotel.saved}</td>
                    <td className="py-2.5 text-center text-gray-700">{hotel.queries}</td>
                    <td className="py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="w-16 h-2 bg-gray-100 rounded-full overflow-hidden">
                          <div className="h-full bg-[#4B5F9B] rounded-full" style={{ width: hotel.pct }} />
                        </div>
                        <span className="text-[11px] font-semibold text-gray-700">{hotel.pct}</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Popular Destinations Bar Chart (3 cols) */}
        <div className="lg:col-span-3 bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold text-gray-900">Popular Destinations</h2>
              <button
                onClick={() => onShowToast("Destinations breakdown")}
                className="text-xs font-semibold text-[#4B5F9B] hover:underline flex items-center gap-1"
              >
                <span>View All</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-3 mt-3">
              {[
                { name: "Orlando, FL", pct: 46.2 },
                { name: "Miami, FL", pct: 28.4 },
                { name: "New York, NY", pct: 18.7 },
                { name: "Los Angeles, CA", pct: 12.9 },
                { name: "Las Vegas, NV", pct: 11.1 },
              ].map((dest) => (
                <div key={dest.name} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-gray-700">{dest.name}</span>
                    <span className="font-bold text-gray-900">{dest.pct}%</span>
                  </div>
                  <div className="h-2 w-full bg-gray-100 rounded-full overflow-hidden">
                    <div className="h-full bg-[#4B5F9B] rounded-full" style={{ width: `${dest.pct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Hotel Data Upload (CSV) Quick Action Card (3 cols) */}
        <div className="lg:col-span-3 bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs flex flex-col justify-between text-center">
          <div>
            <h2 className="text-sm font-bold text-gray-900 mb-3 text-left">Hotel Data Upload (CSV)</h2>
            <div className="border-2 border-dashed border-[#d4deec] bg-[#ECF1F9]/50 rounded-2xl p-5 my-2">
              <div className="w-10 h-10 rounded-2xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center mx-auto mb-2">
                <UploadCloud className="w-5 h-5" />
              </div>
              <div className="text-xs font-bold text-gray-900">Upload Hotel Data (CSV)</div>
              <p className="text-[11px] text-gray-500 mt-1">
                Add or update hotel information in bulk.
              </p>

              <button
                onClick={onNavigateToUpload}
                className="mt-3 w-full bg-[#4B5F9B] hover:bg-[#3d4e80] text-white text-xs font-bold py-2 px-3 rounded-xl shadow-xs transition-colors"
              >
                Choose CSV File
              </button>
            </div>
          </div>

          <a
            href="/sample-data/HappyTraveler_Family_Hotels_Template.csv"
            download="HappyTraveler_Family_Hotels_Template.csv"
            onClick={() => onShowToast("Downloading HappyTraveler_Family_Hotels_Template.csv")}
            className="text-[11px] font-semibold text-[#4B5F9B] hover:underline flex items-center justify-center gap-1 mt-1 cursor-pointer"
          >
            <span>↓ Download Sample CSV (19 Columns)</span>
          </a>
        </div>
      </div>

      {/* 5. Row 4: Recent Queries, User Management Summary, Quick Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Recent Queries (5 cols) */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-gray-900">Recent Queries</h2>
            <button
              onClick={() => onShowToast("Loaded live query monitor")}
              className="text-xs font-semibold text-[#4B5F9B] hover:underline flex items-center gap-1"
            >
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {stats.totalQueries === 0 ? (
            <div className="py-8 text-center text-xs text-gray-400">
              <MessageSquare className="w-8 h-8 text-gray-300 mx-auto mb-2" />
              <p className="font-semibold text-gray-600">No user queries recorded yet</p>
              <p className="text-[11px] text-gray-400 mt-0.5">Real family search queries will stream here as travelers search.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {[
                {
                  initials: "JD",
                  name: "John D.",
                  color: "bg-[#ECF1F9] text-[#4B5F9B]",
                  query: "Family resort with kids club in Orlando",
                  dest: "Orlando, FL",
                  time: "5 min ago",
                },
                {
                  initials: "SM",
                  name: "Sarah M.",
                  color: "bg-blue-100 text-[#3d4e80]",
                  query: "Best beach hotels for a family vacation",
                  dest: "Miami, FL",
                  time: "8 min ago",
                },
                {
                  initials: "RK",
                  name: "Rahul K.",
                  color: "bg-indigo-100 text-indigo-800",
                  query: "Disney-area hotel with connecting rooms",
                  dest: "Orlando, FL",
                  time: "12 min ago",
                },
              ].map((q, idx) => (
                <div key={idx} className="p-2.5 rounded-2xl bg-gray-50/70 border border-gray-100 flex items-start gap-3">
                  <div className={`w-8 h-8 rounded-full ${q.color} font-bold text-xs flex items-center justify-center shrink-0`}>
                    {q.initials}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-gray-900">{q.name}</span>
                      <span className="text-[10px] text-gray-400">{q.time}</span>
                    </div>
                    <p className="text-xs text-gray-700 truncate mt-0.5 font-medium">{q.query}</p>
                    <div className="text-[10.5px] text-gray-400 flex items-center gap-1 mt-0.5">
                      <MapPin className="w-3 h-3 text-gray-400" />
                      <span>{q.dest}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* User Management Overview Card (3 cols) */}
        <div className="lg:col-span-3 bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-bold text-gray-900">User Management</h2>
              <button
                onClick={onNavigateToUsers}
                className="text-xs font-semibold text-[#4B5F9B] hover:underline flex items-center gap-1"
              >
                <span>View All</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-center my-2">
              <div className="p-3 rounded-2xl bg-gray-50 border border-gray-100">
                <div className="w-7 h-7 rounded-full bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center mx-auto mb-1">
                  <Users className="w-3.5 h-3.5" />
                </div>
                <div className="text-base font-bold text-gray-900">
                  {stats.isLoading ? "..." : stats.totalUsers.toLocaleString()}
                </div>
                <div className="text-[10px] text-gray-500">Total Users</div>
              </div>

              <div className="p-3 rounded-2xl bg-gray-50 border border-gray-100">
                <div className="w-7 h-7 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center mx-auto mb-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </div>
                <div className="text-base font-bold text-gray-900">
                  {stats.isLoading ? "..." : stats.totalUsers.toLocaleString()}
                </div>
                <div className="text-[10px] text-gray-500">Active</div>
              </div>

              <div className="p-3 rounded-2xl bg-gray-50 border border-gray-100">
                <div className="w-7 h-7 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto mb-1">
                  <Clock className="w-3.5 h-3.5" />
                </div>
                <div className="text-base font-bold text-gray-900">0</div>
                <div className="text-[10px] text-gray-500">Suspended</div>
              </div>

              <div className="p-3 rounded-2xl bg-gray-50 border border-gray-100">
                <div className="w-7 h-7 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto mb-1">
                  <Shield className="w-3.5 h-3.5" />
                </div>
                <div className="text-base font-bold text-gray-900">0</div>
                <div className="text-[10px] text-gray-500">Removed</div>
              </div>
            </div>
          </div>

          <button
            onClick={onNavigateToUsers}
            className="w-full bg-[#ECF1F9] text-[#4B5F9B] hover:bg-[#d8e3f5] text-xs font-bold py-2 rounded-xl transition-colors mt-2"
          >
            Manage User Access
          </button>
        </div>

        {/* Quick Actions (4 cols) */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs flex flex-col justify-between">
          <div>
            <h2 className="text-sm font-bold text-gray-900 mb-3">Quick Actions</h2>

            <div className="space-y-2">
              <button
                onClick={onAddNewHotel}
                className="w-full flex items-center justify-between p-3 rounded-2xl border border-gray-100 hover:border-[#4B5F9B] hover:bg-[#ECF1F9]/40 text-left transition-all"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center">
                    <Plus className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-gray-900">Add New Hotel</div>
                    <div className="text-[10.5px] text-gray-400">Register verified property</div>
                  </div>
                </div>
                <ChevronDown className="w-4 h-4 text-gray-400 -rotate-90" />
              </button>

              <button
                onClick={onNavigateToUpload}
                className="w-full flex items-center justify-between p-3 rounded-2xl border border-gray-100 hover:border-[#4B5F9B] hover:bg-[#ECF1F9]/40 text-left transition-all"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center">
                    <UploadCloud className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-gray-900">Bulk Upload Hotels (CSV)</div>
                    <div className="text-[10.5px] text-gray-400">Import multiple listings</div>
                  </div>
                </div>
                <ChevronDown className="w-4 h-4 text-gray-400 -rotate-90" />
              </button>

              <button
                onClick={onAddNewUser}
                className="w-full flex items-center justify-between p-3 rounded-2xl border border-gray-100 hover:border-[#4B5F9B] hover:bg-[#ECF1F9]/40 text-left transition-all"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center">
                    <Plus className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-gray-900">Add New User</div>
                    <div className="text-[10.5px] text-gray-400">Grant admin or member access</div>
                  </div>
                </div>
                <ChevronDown className="w-4 h-4 text-gray-400 -rotate-90" />
              </button>

              <button
                onClick={onNavigateToUsers}
                className="w-full flex items-center justify-between p-3 rounded-2xl border border-gray-100 hover:border-[#4B5F9B] hover:bg-[#ECF1F9]/40 text-left transition-all"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center">
                    <Shield className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-gray-900">Manage Roles & Access</div>
                    <div className="text-[10.5px] text-gray-400">Configure permission matrix</div>
                  </div>
                </div>
                <ChevronDown className="w-4 h-4 text-gray-400 -rotate-90" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
