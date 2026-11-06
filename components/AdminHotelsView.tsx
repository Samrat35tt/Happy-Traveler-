"use client";

import React, { useState } from "react";
import {
  Bed,
  Building2,
  PauseCircle,
  Trash2,
  Plus,
  Upload,
  Search,
  ChevronDown,
  Star,
  MapPin,
  Pencil,
  Eye,
  MoreHorizontal,
  ChevronLeft,
  ChevronRight,
  Filter,
} from "lucide-react";

export interface AdminHotelListing {
  id: string;
  code: string;
  name: string;
  destination: string;
  category: "Resort" | "Hotel";
  rating: number;
  reviews: string;
  queries: string;
  saves: string;
  status: "Active" | "Inactive";
  imageUrl: string;
}

interface AdminHotelsViewProps {
  onAddNewHotel: () => void;
  onUploadCsv: () => void;
  onEditHotel: (hotel: AdminHotelListing) => void;
  onViewHotel: (hotel: AdminHotelListing) => void;
}

export function AdminHotelsView({
  onAddNewHotel,
  onUploadCsv,
  onEditHotel,
  onViewHotel,
}: AdminHotelsViewProps) {
  const [searchName, setSearchName] = useState("");
  const [selectedDestination, setSelectedDestination] = useState("All Destinations");
  const [selectedCategory, setSelectedCategory] = useState("All Categories");
  const [selectedStatus, setSelectedStatus] = useState("All Status");
  const [selectedSort, setSelectedSort] = useState("Most Queries");

  const [selectedRows, setSelectedRows] = useState<string[]>([]);
  const [currentPage, setCurrentPage] = useState(1);

  const [hotelsList, setHotelsList] = useState<AdminHotelListing[]>([
    {
      id: "1",
      code: "ID: HT-0001",
      name: "Loews Royal Pacific Resort",
      destination: "Orlando, FL",
      category: "Resort",
      rating: 4.6,
      reviews: "3,892",
      queries: "5,642",
      saves: "4,128",
      status: "Active",
      imageUrl: "/images/loews.jpg",
    },
    {
      id: "2",
      code: "ID: HT-0002",
      name: "Disney's Grand Floridian Resort",
      destination: "Orlando, FL",
      category: "Resort",
      rating: 4.7,
      reviews: "5,421",
      queries: "4,981",
      saves: "3,976",
      status: "Active",
      imageUrl: "/images/grand-floridian.jpg",
    },
    {
      id: "3",
      code: "ID: HT-0003",
      name: "Hilton Orlando Buena Vista",
      destination: "Orlando, FL",
      category: "Hotel",
      rating: 4.5,
      reviews: "2,804",
      queries: "3,297",
      saves: "2,844",
      status: "Active",
      imageUrl: "/images/hilton.jpg",
    },
    {
      id: "4",
      code: "ID: HT-0004",
      name: "JW Marriott Orlando",
      destination: "Orlando, FL",
      category: "Hotel",
      rating: 4.6,
      reviews: "1,982",
      queries: "2,356",
      saves: "1,982",
      status: "Active",
      imageUrl: "/images/jw-marriott.jpg",
    },
    {
      id: "5",
      code: "ID: HT-0005",
      name: "Hyatt Regency Orlando",
      destination: "Orlando, FL",
      category: "Hotel",
      rating: 4.4,
      reviews: "1,743",
      queries: "2,118",
      saves: "1,743",
      status: "Inactive",
      imageUrl: "/images/hyatt.jpg",
    },
  ]);

  const toggleSelectRow = (id: string) => {
    setSelectedRows((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (selectedRows.length === hotelsList.length) {
      setSelectedRows([]);
    } else {
      setSelectedRows(hotelsList.map((h) => h.id));
    }
  };

  const filteredHotels = hotelsList.filter((hotel) => {
    const matchesName = hotel.name.toLowerCase().includes(searchName.toLowerCase());
    const matchesCategory =
      selectedCategory === "All Categories" || hotel.category === selectedCategory;
    const matchesStatus =
      selectedStatus === "All Status" || hotel.status === selectedStatus;
    return matchesName && matchesCategory && matchesStatus;
  });

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* 1. TOP HEADER: Title, Subtitle & Action Buttons */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold text-gray-900 tracking-tight leading-tight">
            Hotels
          </h1>
          <p className="text-xs sm:text-sm text-gray-500 mt-0.5 font-normal">
            Manage hotel listings, add new hotels, bulk upload, and update hotel information.
          </p>
        </div>

        {/* Action Buttons: + Add New Hotel & ↑ Upload CSV */}
        <div className="flex items-center gap-3 self-start sm:self-auto">
          <button
            onClick={onAddNewHotel}
            className="flex items-center gap-2 rounded-xl bg-[#0c8756] hover:bg-[#096a43] active:scale-95 transition-all text-white font-semibold text-xs sm:text-sm px-4 py-2.5 shadow-sm whitespace-nowrap"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Add New Hotel</span>
          </button>

          <button
            onClick={onUploadCsv}
            className="flex items-center gap-2 rounded-xl border border-[#0c8756] bg-white text-[#0c8756] hover:bg-[#edf8f0] active:scale-95 transition-all font-semibold text-xs sm:text-sm px-4 py-2.5 shadow-2xs whitespace-nowrap"
          >
            <Upload className="w-4 h-4 stroke-[2.2]" />
            <span>Upload CSV</span>
          </button>
        </div>
      </div>

      {/* 2. TOP 4 METRIC KPI CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Total Hotels */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex items-center gap-4">
          <div className="w-11 h-11 rounded-2xl bg-[#edf8f0] text-[#0c8756] flex items-center justify-center shrink-0">
            <Bed className="w-5.5 h-5.5" />
          </div>
          <div>
            <div className="text-2xl font-bold text-gray-900 tracking-tight leading-none">
              8,420
            </div>
            <div className="text-xs text-gray-500 mt-1">Total Hotels</div>
          </div>
        </div>

        {/* Card 2: Active */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex items-center gap-4">
          <div className="w-11 h-11 rounded-2xl bg-[#edf8f0] text-[#0c8756] flex items-center justify-center shrink-0">
            <Building2 className="w-5.5 h-5.5" />
          </div>
          <div>
            <div className="text-2xl font-bold text-gray-900 tracking-tight leading-none">
              6,214
            </div>
            <div className="text-xs text-gray-500 mt-1">Active</div>
          </div>
        </div>

        {/* Card 3: Inactive */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex items-center gap-4">
          <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <PauseCircle className="w-5.5 h-5.5" />
          </div>
          <div>
            <div className="text-2xl font-bold text-gray-900 tracking-tight leading-none">
              521
            </div>
            <div className="text-xs text-gray-500 mt-1">Inactive</div>
          </div>
        </div>

        {/* Card 4: Archived */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex items-center gap-4">
          <div className="w-11 h-11 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
            <Trash2 className="w-5.5 h-5.5" />
          </div>
          <div>
            <div className="text-2xl font-bold text-gray-900 tracking-tight leading-none">
              137
            </div>
            <div className="text-xs text-gray-500 mt-1">Archived</div>
          </div>
        </div>
      </div>

      {/* 3. FILTER & SEARCH CONTROLS BAR */}
      <div className="bg-white rounded-2xl border border-gray-200/90 p-3.5 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        {/* Search by Name */}
        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchName}
            onChange={(e) => setSearchName(e.target.value)}
            placeholder="Search hotels by name..."
            className="w-full pl-9 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 placeholder-gray-400 outline-none focus:border-[#0c8756] focus:bg-white transition-all"
          />
        </div>

        {/* Dropdowns Row */}
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          {/* Destination */}
          <div className="flex items-center gap-1.5">
            <span className="text-gray-500 font-medium">Destination:</span>
            <select
              value={selectedDestination}
              onChange={(e) => setSelectedDestination(e.target.value)}
              className="bg-white border border-gray-200 rounded-xl px-2.5 py-1.5 text-gray-800 font-medium outline-none cursor-pointer focus:border-[#0c8756]"
            >
              <option>All Destinations</option>
              <option>Orlando, FL</option>
              <option>Miami, FL</option>
              <option>New York, NY</option>
            </select>
          </div>

          {/* Category */}
          <div className="flex items-center gap-1.5">
            <span className="text-gray-500 font-medium">Category:</span>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="bg-white border border-gray-200 rounded-xl px-2.5 py-1.5 text-gray-800 font-medium outline-none cursor-pointer focus:border-[#0c8756]"
            >
              <option>All Categories</option>
              <option>Resort</option>
              <option>Hotel</option>
            </select>
          </div>

          {/* Status */}
          <div className="flex items-center gap-1.5">
            <span className="text-gray-500 font-medium">Status:</span>
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="bg-white border border-gray-200 rounded-xl px-2.5 py-1.5 text-gray-800 font-medium outline-none cursor-pointer focus:border-[#0c8756]"
            >
              <option>All Status</option>
              <option>Active</option>
              <option>Inactive</option>
            </select>
          </div>

          {/* Sort By */}
          <div className="flex items-center gap-1.5">
            <span className="text-gray-500 font-medium">Sort by:</span>
            <select
              value={selectedSort}
              onChange={(e) => setSelectedSort(e.target.value)}
              className="bg-white border border-gray-200 rounded-xl px-2.5 py-1.5 text-gray-800 font-medium outline-none cursor-pointer focus:border-[#0c8756]"
            >
              <option>Most Queries</option>
              <option>Highest Rating</option>
              <option>Most Saves</option>
            </select>
          </div>
        </div>
      </div>

      {/* 4. HOTELS DATA TABLE */}
      <div className="bg-white rounded-3xl border border-gray-200/90 shadow-[0_1px_3px_rgba(0,0,0,0.03)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-gray-50/70 border-b border-gray-200 text-gray-600 font-semibold">
                <th className="py-3 px-4 w-10">
                  <input
                    type="checkbox"
                    checked={selectedRows.length === hotelsList.length}
                    onChange={toggleSelectAll}
                    className="rounded border-gray-300 text-[#0c8756] focus:ring-[#0c8756] cursor-pointer"
                  />
                </th>
                <th className="py-3 px-3">Hotel Details</th>
                <th className="py-3 px-3">Destination</th>
                <th className="py-3 px-3">Category</th>
                <th className="py-3 px-3">Rating</th>
                <th className="py-3 px-3">Queries</th>
                <th className="py-3 px-3">Saves</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 font-medium text-gray-700">
              {filteredHotels.map((hotel) => {
                const isChecked = selectedRows.includes(hotel.id);
                return (
                  <tr
                    key={hotel.id}
                    className={`hover:bg-[#fbfdfb] transition-colors ${
                      isChecked ? "bg-[#edf8f0]/40" : ""
                    }`}
                  >
                    {/* Checkbox */}
                    <td className="py-3.5 px-4">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSelectRow(hotel.id)}
                        className="rounded border-gray-300 text-[#0c8756] focus:ring-[#0c8756] cursor-pointer"
                      />
                    </td>

                    {/* Hotel Details with Thumbnail */}
                    <td className="py-3.5 px-3">
                      <div className="flex items-center gap-3">
                        <img
                          src={hotel.imageUrl}
                          alt={hotel.name}
                          className="w-14 h-10 rounded-xl object-cover shrink-0 bg-gray-100 shadow-2xs"
                        />
                        <div className="min-w-0">
                          <div className="font-bold text-gray-900 truncate max-w-[200px]">
                            {hotel.name}
                          </div>
                          <div className="text-[11px] text-gray-400 mt-0.5">{hotel.code}</div>
                        </div>
                      </div>
                    </td>

                    {/* Destination */}
                    <td className="py-3.5 px-3 text-gray-700">
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <MapPin className="w-3.5 h-3.5 text-gray-400" />
                        <span>{hotel.destination}</span>
                      </div>
                    </td>

                    {/* Category Pill */}
                    <td className="py-3.5 px-3">
                      <span className="bg-[#edf8f0] text-[#0a7042] font-semibold text-[11px] px-2.5 py-0.5 rounded-full">
                        {hotel.category}
                      </span>
                    </td>

                    {/* Rating */}
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-1 font-semibold text-gray-800">
                        <Star className="w-3.5 h-3.5 fill-[#f59e0b] text-[#f59e0b]" />
                        <span>{hotel.rating.toFixed(1)}</span>
                        <span className="text-gray-400 font-normal text-[11px]">
                          ({hotel.reviews})
                        </span>
                      </div>
                    </td>

                    {/* Queries */}
                    <td className="py-3.5 px-3 font-semibold text-gray-800">
                      {hotel.queries}
                    </td>

                    {/* Saves */}
                    <td className="py-3.5 px-3 font-semibold text-gray-800">
                      {hotel.saves}
                    </td>

                    {/* Status Badge */}
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      {hotel.status === "Active" ? (
                        <span className="inline-flex items-center gap-1.5 bg-[#e7f5eb] text-emerald-800 font-semibold text-[11px] px-2.5 py-0.5 rounded-full">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#10b981]" />
                          <span>Active</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 bg-[#fef3c7] text-amber-800 font-semibold text-[11px] px-2.5 py-0.5 rounded-full">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#f59e0b]" />
                          <span>Inactive</span>
                        </span>
                      )}
                    </td>

                    {/* Actions */}
                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => onEditHotel(hotel)}
                          title="Edit Hotel Listing"
                          className="w-7 h-7 rounded-lg border border-gray-200 hover:bg-gray-100 text-gray-600 flex items-center justify-center transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => onViewHotel(hotel)}
                          title="View Hotel Profile"
                          className="w-7 h-7 rounded-lg border border-gray-200 hover:bg-gray-100 text-gray-600 flex items-center justify-center transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => alert(`Actions menu for ${hotel.name}: Deactivate, Archive, Export`)}
                          title="More options"
                          className="w-7 h-7 rounded-lg border border-gray-200 hover:bg-gray-100 text-gray-600 flex items-center justify-center transition-colors"
                        >
                          <MoreHorizontal className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* 5. PAGINATION BAR */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-5 py-3.5 border-t border-gray-100 bg-white text-xs text-gray-500">
          <div>Showing 1–5 of 8,420 hotels</div>

          <div className="flex items-center gap-1">
            <button
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="w-7 h-7 rounded-lg border border-gray-200 hover:bg-gray-50 flex items-center justify-center text-gray-600"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>

            <button className="w-7 h-7 rounded-lg bg-[#0c8756] text-white font-bold flex items-center justify-center shadow-xs">
              1
            </button>
            <button className="w-7 h-7 rounded-lg hover:bg-gray-100 text-gray-700 font-semibold flex items-center justify-center">
              2
            </button>
            <button className="w-7 h-7 rounded-lg hover:bg-gray-100 text-gray-700 font-semibold flex items-center justify-center">
              3
            </button>
            <span className="px-1 text-gray-400">...</span>
            <button className="w-8 h-7 rounded-lg hover:bg-gray-100 text-gray-700 font-semibold flex items-center justify-center">
              1,684
            </button>

            <button
              onClick={() => setCurrentPage((p) => p + 1)}
              className="w-7 h-7 rounded-lg border border-gray-200 hover:bg-gray-50 flex items-center justify-center text-gray-600"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
