"use client";

import React, { useState } from "react";
import {
  Bed,
  Users,
  MessageSquare,
  Calendar,
  Eye,
  Download,
  TrendingUp,
  Sparkles,
  ChevronDown,
  MapPin,
  ArrowUpRight,
} from "lucide-react";

interface AdminReportsViewProps {
  onShowToast: (msg: string) => void;
}

export function AdminReportsView({ onShowToast }: AdminReportsViewProps) {
  const [dateRange, setDateRange] = useState("Oct 1, 2026 - Oct 31, 2026");
  const [queryMetric, setQueryMetric] = useState("Queries");

  // Top 5 preferred hotels data matching image
  const topPreferredHotels = [
    {
      rank: 1,
      name: "Loews Royal Pacific Resort",
      image: "/images/loews.jpg",
      count: 1842,
      max: 1842,
      pctWidth: "100%",
    },
    {
      rank: 2,
      name: "Disney's Grand Floridian",
      image: "/images/grand-floridian.jpg",
      count: 1539,
      max: 1842,
      pctWidth: "83.5%",
    },
    {
      rank: 3,
      name: "Hilton Orlando Buena Vista",
      image: "/images/hilton.jpg",
      count: 1276,
      max: 1842,
      pctWidth: "69.2%",
    },
    {
      rank: 4,
      name: "JW Marriott Orlando",
      image: "/images/loews.jpg",
      count: 982,
      max: 1842,
      pctWidth: "53.3%",
    },
    {
      rank: 5,
      name: "Hyatt Regency Orlando",
      image: "/images/grand-floridian.jpg",
      count: 764,
      max: 1842,
      pctWidth: "41.5%",
    },
  ];

  // Table data: Top hotels by queries
  const topHotelsTable = [
    {
      rank: 1,
      name: "Loews Royal Pacific Resort",
      image: "/images/loews.jpg",
      queries: "1,842",
      pct: "32.6%",
    },
    {
      rank: 2,
      name: "Disney's Grand Floridian",
      image: "/images/grand-floridian.jpg",
      queries: "1,539",
      pct: "27.3%",
    },
    {
      rank: 3,
      name: "Hilton Orlando Buena Vista",
      image: "/images/hilton.jpg",
      queries: "1,276",
      pct: "22.6%",
    },
    {
      rank: 4,
      name: "JW Marriott Orlando",
      image: "/images/loews.jpg",
      queries: "982",
      pct: "17.4%",
    },
    {
      rank: 5,
      name: "Hyatt Regency Orlando",
      image: "/images/grand-floridian.jpg",
      queries: "764",
      pct: "13.5%",
    },
  ];

  // Popular destinations visits
  const destinationVisits = [
    { name: "Orlando", count: "36.4K", height: "91%", color: "bg-[#0c8756]" },
    { name: "Miami", count: "24.1K", height: "60%", color: "bg-[#22c55e]" },
    { name: "New York", count: "18.9K", height: "47%", color: "bg-[#4ade80]" },
    { name: "Las Vegas", count: "12.7K", height: "32%", color: "bg-[#86efac]" },
    { name: "Los Angeles", count: "9.8K", height: "24.5%", color: "bg-[#bbf7d0]" },
  ];

  return (
    <div className="space-y-5 animate-in fade-in duration-200 font-sans">
      {/* 1. TOP TITLE & ACTIONS (EXACT MATCH TO SCREENSHOT) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-[26px] font-bold text-[#4B5F9B] tracking-tight leading-tight">
            Reports & Analytics
          </h1>
          <p className="text-xs sm:text-[13px] text-[#4B5F9B]/75 mt-0.5">
            Track hotel performance, user queries, popular destinations, and overall platform activity.
          </p>
        </div>

        {/* Date Selector & Export Report Button */}
        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          <div className="flex items-center gap-2 bg-white border border-[#d4deec] rounded-xl px-3 py-2 text-xs font-medium text-[#4B5F9B] shadow-2xs hover:bg-[#F5F3EF] cursor-pointer transition-colors">
            <Calendar className="w-3.5 h-3.5 text-[#4B5F9B]/70" />
            <span>{dateRange}</span>
            <ChevronDown className="w-3.5 h-3.5 text-[#4B5F9B]/50 ml-1" />
          </div>

          <button
            onClick={() => onShowToast("Consolidated PDF & CSV report exported successfully!")}
            className="flex items-center gap-2 bg-white border border-[#0c8756] text-[#0c8756] hover:bg-[#F5F3EF] px-3.5 py-2 rounded-xl text-xs font-semibold shadow-2xs transition-colors"
          >
            <Download className="w-3.5 h-3.5 stroke-[2.2]" />
            <span>Export Report</span>
          </button>
        </div>
      </div>

      {/* 2. 5 KPI CARDS ROW (EXACT NUMBERS & BADGES) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {/* Total Hotels */}
        <div className="bg-white rounded-2xl border border-gray-200/80 p-4 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#edf8f0] text-[#0c8756] flex items-center justify-center shrink-0">
            <Bed className="w-5 h-5 stroke-[2]" />
          </div>
          <div>
            <div className="text-[22px] font-bold text-gray-900 tracking-tight leading-none">
              8,420
            </div>
            <div className="text-[11.5px] text-gray-500 mt-0.5">Total Hotels</div>
            <div className="text-[11px] font-semibold text-emerald-600 mt-0.5">↑ +4.8%</div>
          </div>
        </div>

        {/* Total Users */}
        <div className="bg-white rounded-2xl border border-gray-200/80 p-4 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#edf8f0] text-[#0c8756] flex items-center justify-center shrink-0">
            <Users className="w-5 h-5 stroke-[2]" />
          </div>
          <div>
            <div className="text-[22px] font-bold text-gray-900 tracking-tight leading-none">
              12,480
            </div>
            <div className="text-[11.5px] text-gray-500 mt-0.5">Total Users</div>
            <div className="text-[11px] font-semibold text-emerald-600 mt-0.5">↑ +11.2%</div>
          </div>
        </div>

        {/* Total Queries */}
        <div className="bg-white rounded-2xl border border-gray-200/80 p-4 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#edf8f0] text-[#0c8756] flex items-center justify-center shrink-0">
            <MessageSquare className="w-5 h-5 stroke-[2]" />
          </div>
          <div>
            <div className="text-[22px] font-bold text-gray-900 tracking-tight leading-none">
              5,642
            </div>
            <div className="text-[11.5px] text-gray-500 mt-0.5">Total Queries</div>
            <div className="text-[11px] font-semibold text-emerald-600 mt-0.5">↑ +18.6%</div>
          </div>
        </div>

        {/* Trips Planned */}
        <div className="bg-white rounded-2xl border border-gray-200/80 p-4 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#fef2f2] text-[#ef4444] flex items-center justify-center shrink-0">
            <Calendar className="w-5 h-5 stroke-[2]" />
          </div>
          <div>
            <div className="text-[22px] font-bold text-gray-900 tracking-tight leading-none">
              3,892
            </div>
            <div className="text-[11.5px] text-gray-500 mt-0.5">Trips Planned</div>
            <div className="text-[11px] font-semibold text-emerald-600 mt-0.5">↑ +14.3%</div>
          </div>
        </div>

        {/* Total Views */}
        <div className="bg-white rounded-2xl border border-gray-200/80 p-4 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#f5f3ff] text-[#8b5cf6] flex items-center justify-center shrink-0">
            <Eye className="w-5 h-5 stroke-[2]" />
          </div>
          <div>
            <div className="text-[22px] font-bold text-gray-900 tracking-tight leading-none">
              1.2M
            </div>
            <div className="text-[11.5px] text-gray-500 mt-0.5">Total Views</div>
            <div className="text-[11px] font-semibold text-emerald-600 mt-0.5">↑ +9.7%</div>
          </div>
        </div>
      </div>

      {/* 3. ROW 2: Hotel Preference (Top 5) | Queries by Area (Top 5) | Popular Destinations (Visits) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Hotel Preference (Top 5) (4 cols) */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-gray-200/80 p-4.5 shadow-2xs">
          <h2 className="text-xs sm:text-sm font-bold text-gray-900 mb-3.5">
            Hotel Preference (Top 5)
          </h2>

          <div className="space-y-3">
            {topPreferredHotels.map((hotel) => (
              <div key={hotel.rank} className="flex items-center gap-2.5 text-xs">
                {/* Hotel Thumbnail */}
                <div className="w-7 h-6 rounded-md overflow-hidden bg-gray-100 shrink-0">
                  <img
                    src={hotel.image}
                    alt={hotel.name}
                    className="w-full h-full object-cover"
                  />
                </div>

                {/* Name */}
                <span className="text-[11.5px] text-gray-800 font-medium truncate w-40">
                  {hotel.name}
                </span>

                {/* Bar */}
                <div className="flex-1 flex items-center gap-2">
                  <div className="flex-1 h-3.5 bg-gray-100 rounded-xs overflow-hidden">
                    <div
                      className="h-full bg-[#0c8756] rounded-xs"
                      style={{
                        width: hotel.pctWidth,
                        opacity: 1 - (hotel.rank - 1) * 0.12,
                      }}
                    />
                  </div>
                  <span className="text-[11px] font-bold text-gray-800 w-10 text-right">
                    {hotel.count.toLocaleString()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Queries by Area (Top 5) (4 cols) */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-gray-200/80 p-4.5 shadow-2xs">
          <h2 className="text-xs sm:text-sm font-bold text-gray-900 mb-2">
            Queries by Area (Top 5)
          </h2>

          <div className="flex items-center justify-between pt-1">
            {/* Donut Chart representation */}
            <div className="relative w-32 h-32 shrink-0">
              <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90">
                <circle
                  cx="18"
                  cy="18"
                  r="13"
                  fill="transparent"
                  stroke="#0c8756"
                  strokeWidth="5"
                  strokeDasharray="32.6 67.4"
                  strokeDashoffset="0"
                />
                <circle
                  cx="18"
                  cy="18"
                  r="13"
                  fill="transparent"
                  stroke="#22c55e"
                  strokeWidth="5"
                  strokeDasharray="18.9 81.1"
                  strokeDashoffset="-32.6"
                />
                <circle
                  cx="18"
                  cy="18"
                  r="13"
                  fill="transparent"
                  stroke="#86efac"
                  strokeWidth="5"
                  strokeDasharray="12.4 87.6"
                  strokeDashoffset="-51.5"
                />
                <circle
                  cx="18"
                  cy="18"
                  r="13"
                  fill="transparent"
                  stroke="#facc15"
                  strokeWidth="5"
                  strokeDasharray="8.7 91.3"
                  strokeDashoffset="-63.9"
                />
                <circle
                  cx="18"
                  cy="18"
                  r="13"
                  fill="transparent"
                  stroke="#e2e8f0"
                  strokeWidth="5"
                  strokeDasharray="27.4 72.6"
                  strokeDashoffset="-72.6"
                />
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-sm font-bold text-gray-900 leading-none">5,642</span>
                <span className="text-[9px] text-gray-400 mt-0.5">Total Queries</span>
              </div>
            </div>

            {/* Legend */}
            <div className="space-y-1.5 text-[11.5px] pr-2">
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-1.5 text-gray-700">
                  <span className="w-2 h-2 rounded-full bg-[#0c8756]" />
                  <span>Orlando, FL</span>
                </span>
                <span className="font-bold text-gray-900">32.6%</span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-1.5 text-gray-700">
                  <span className="w-2 h-2 rounded-full bg-[#22c55e]" />
                  <span>Miami, FL</span>
                </span>
                <span className="font-bold text-gray-900">18.9%</span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-1.5 text-gray-700">
                  <span className="w-2 h-2 rounded-full bg-[#86efac]" />
                  <span>Tampa, FL</span>
                </span>
                <span className="font-bold text-gray-900">12.4%</span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-1.5 text-gray-700">
                  <span className="w-2 h-2 rounded-full bg-[#facc15]" />
                  <span>Kissimmee, FL</span>
                </span>
                <span className="font-bold text-gray-900">8.7%</span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-1.5 text-gray-700">
                  <span className="w-2 h-2 rounded-full bg-[#cbd5e1]" />
                  <span>Others</span>
                </span>
                <span className="font-bold text-gray-900">27.4%</span>
              </div>
            </div>
          </div>
        </div>

        {/* Popular Destinations (Visits) (4 cols) */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-gray-200/80 p-4.5 shadow-2xs flex flex-col justify-between">
          <h2 className="text-xs sm:text-sm font-bold text-gray-900 mb-2">
            Popular Destinations (Visits)
          </h2>

          <div className="relative h-36 flex items-end justify-between px-2 pt-4">
            {/* Left Y-axis labels */}
            <div className="absolute left-0 top-0 bottom-4 flex flex-col justify-between text-[9px] text-gray-400">
              <span>40K</span>
              <span>30K</span>
              <span>20K</span>
              <span>10K</span>
              <span>0</span>
            </div>

            {/* Vertical Bars */}
            <div className="w-full flex items-end justify-around pl-6 pb-4 h-full border-b border-gray-100">
              {destinationVisits.map((dest) => (
                <div key={dest.name} className="flex flex-col items-center gap-1 w-10">
                  <span className="text-[10px] font-bold text-gray-800">{dest.count}</span>
                  <div
                    className={`w-7 rounded-t-xs ${dest.color} transition-all`}
                    style={{ height: dest.height }}
                  />
                  <span className="text-[9.5px] text-gray-500 font-medium truncate mt-1">
                    {dest.name}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 4. ROW 3: Query Trends (Line Chart) | Top Hotels by Queries (Table) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Query Trends (7 cols) */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-gray-200/80 p-4.5 shadow-2xs">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs sm:text-sm font-bold text-gray-900">
              Query Trends
            </h2>

            <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1 text-xs text-gray-700">
              <span>{queryMetric}</span>
              <ChevronDown className="w-3 h-3 text-gray-400" />
            </div>
          </div>

          {/* SVG Line Graph */}
          <div className="relative h-44 w-full pt-1">
            <svg viewBox="0 0 520 160" className="w-full h-full overflow-visible">
              <defs>
                <linearGradient id="queryGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {/* Grid Lines */}
              <line x1="30" y1="20" x2="510" y2="20" stroke="#f8fafc" strokeDasharray="3 3" />
              <line x1="30" y1="55" x2="510" y2="55" stroke="#f8fafc" strokeDasharray="3 3" />
              <line x1="30" y1="90" x2="510" y2="90" stroke="#f8fafc" strokeDasharray="3 3" />
              <line x1="30" y1="125" x2="510" y2="125" stroke="#f8fafc" strokeDasharray="3 3" />
              <line x1="30" y1="145" x2="510" y2="145" stroke="#e2e8f0" />

              {/* Y Axis */}
              <text x="22" y="24" textAnchor="end" className="text-[9px] fill-gray-400">2,000</text>
              <text x="22" y="59" textAnchor="end" className="text-[9px] fill-gray-400">1,500</text>
              <text x="22" y="94" textAnchor="end" className="text-[9px] fill-gray-400">1,000</text>
              <text x="22" y="129" textAnchor="end" className="text-[9px] fill-gray-400">500</text>
              <text x="22" y="148" textAnchor="end" className="text-[9px] fill-gray-400">0</text>

              {/* Area path */}
              <path
                d="M 35 140 Q 60 115, 80 120 T 130 95 T 180 115 T 230 110 T 280 90 T 320 28 T 370 78 T 420 95 T 470 85 T 510 98 L 510 145 L 35 145 Z"
                fill="url(#queryGradient)"
              />

              {/* Green Line */}
              <path
                d="M 35 140 Q 60 115, 80 120 T 130 95 T 180 115 T 230 110 T 280 90 T 320 28 T 370 78 T 420 95 T 470 85 T 510 98"
                fill="none"
                stroke="#059669"
                strokeWidth="2.2"
                strokeLinecap="round"
              />

              {/* Peak Tooltip Line & Pin on Oct 21 */}
              <line x1="320" y1="28" x2="320" y2="145" stroke="#10b981" strokeDasharray="2 2" />
              <circle cx="320" cy="28" r="4.5" fill="#059669" stroke="#ffffff" strokeWidth="2" />
            </svg>

            {/* Peak Tooltip popup matching screenshot */}
            <div className="absolute top-0 left-[58%] -translate-x-1/2 bg-white border border-gray-200/90 rounded-lg px-2 py-1 shadow-md text-center pointer-events-none">
              <div className="text-[9.5px] text-gray-500 font-medium">Oct 21, 2026</div>
              <div className="text-[11px] font-bold text-gray-900 leading-tight">1,842 Queries</div>
            </div>

            {/* X Axis dates */}
            <div className="flex justify-between text-[9px] text-gray-400 px-7 mt-1">
              <span>Oct 1</span>
              <span>Oct 5</span>
              <span>Oct 9</span>
              <span>Oct 13</span>
              <span>Oct 17</span>
              <span>Oct 21</span>
              <span>Oct 25</span>
              <span>Oct 29</span>
            </div>
          </div>
        </div>

        {/* Top Hotels by Queries Table (5 cols) */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-gray-200/80 p-4.5 shadow-2xs">
          <h2 className="text-xs sm:text-sm font-bold text-gray-900 mb-2.5">
            Top Hotels by Queries
          </h2>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-gray-100 text-[10px] uppercase font-bold text-gray-400">
                  <th className="pb-2 font-semibold w-6">#</th>
                  <th className="pb-2 font-semibold">Hotel</th>
                  <th className="pb-2 font-semibold text-right">Total Queries</th>
                  <th className="pb-2 font-semibold text-right">% of Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {topHotelsTable.map((h) => (
                  <tr key={h.rank} className="hover:bg-gray-50/70 transition-colors">
                    <td className="py-2 text-gray-400 font-bold text-[11px]">{h.rank}</td>
                    <td className="py-2">
                      <div className="flex items-center gap-2">
                        <div className="w-6 h-5 rounded-xs overflow-hidden bg-gray-100 shrink-0">
                          <img src={h.image} alt={h.name} className="w-full h-full object-cover" />
                        </div>
                        <span className="font-semibold text-gray-800 text-[11.5px] truncate max-w-[130px]">
                          {h.name}
                        </span>
                      </div>
                    </td>
                    <td className="py-2 text-right font-bold text-gray-900 text-[11px]">
                      {h.queries}
                    </td>
                    <td className="py-2 text-right font-medium text-gray-600 text-[11px]">
                      {h.pct}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* 5. ROW 4: Key Insights Banner (EXACT MATCH TO BOTTOM BANNER IN SCREENSHOT) */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-3.5 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        {/* Left Label */}
        <div className="flex items-center gap-1.5 text-[#0c8756] font-bold text-xs shrink-0">
          <span>✦</span>
          <span>Key Insights</span>
        </div>

        {/* Insight 1: Hotel */}
        <div className="flex items-center gap-2 text-xs">
          <div className="w-7 h-7 rounded-lg bg-[#edf8f0] text-[#0c8756] flex items-center justify-center shrink-0">
            <Bed className="w-4 h-4" />
          </div>
          <div>
            <span className="font-bold text-gray-900">Loews Royal Pacific Resort</span>{" "}
            <span className="text-gray-500">is the most preferred hotel (32.6% of queries).</span>
          </div>
        </div>

        {/* Insight 2: Destination */}
        <div className="flex items-center gap-2 text-xs">
          <div className="w-7 h-7 rounded-lg bg-[#edf8f0] text-[#0c8756] flex items-center justify-center shrink-0">
            <MapPin className="w-4 h-4" />
          </div>
          <div>
            <span className="font-bold text-gray-900">Orlando, FL</span>{" "}
            <span className="text-gray-500">received the highest number of queries (32.6%).</span>
          </div>
        </div>

        {/* Insight 3: Trend */}
        <div className="flex items-center gap-2 text-xs">
          <div className="w-7 h-7 rounded-lg bg-[#edf8f0] text-[#0c8756] flex items-center justify-center shrink-0">
            <TrendingUp className="w-4 h-4" />
          </div>
          <div>
            <span className="font-bold text-gray-900">Queries are up by 18.6%</span>{" "}
            <span className="text-gray-500">compared to the previous period.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
