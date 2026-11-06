"use client";

import React, { useState, useEffect } from "react";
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
  const [hotelsList, setHotelsList] = useState<AdminHotelListing[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const fetchHotels = async () => {
    try {
      const res = await fetch("/api/admin/data");
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data && Array.isArray(json.data.hotels)) {
          const mapped: AdminHotelListing[] = json.data.hotels.map((h: any, idx: number) => ({
            id: String(h.id || idx + 1),
            code: `ID: ${h.id || `HT-${(idx + 1).toString().padStart(4, "0")}`}`,
            name: h.name || "Untitled Hotel",
            destination: h.destination || "Orlando, FL",
            category: (h.category === "Hotel" ? "Hotel" : "Resort") as "Resort" | "Hotel",
            rating: Number(h.rating) || 4.5,
            reviews: (h.review_count ?? h.reviews ?? 0).toLocaleString(),
            queries: (h.queries_count ?? h.queries ?? 0).toLocaleString(),
            saves: (h.saves_count ?? h.saves ?? 0).toLocaleString(),
            status: (h.status === "Inactive" ? "Inactive" : "Active") as "Active" | "Inactive",
            imageUrl: h.image_url || h.imageUrl || "",
          }));
          setHotelsList(mapped);
        }
      }
    } catch (e) {
      console.error("Failed to fetch hotels from Supabase:", e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchHotels();
  }, []);

  const totalCount = hotelsList.length;
  const activeCount = hotelsList.filter((h) => h.status === "Active").length;
  const inactiveCount = hotelsList.filter((h) => h.status === "Inactive").length;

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
            className="flex items-center gap-2 rounded-xl bg-[#4B5F9B] hover:bg-[#3d4e80] active:scale-95 transition-all text-white font-semibold text-xs sm:text-sm px-4 py-2.5 shadow-sm whitespace-nowrap"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Add New Hotel</span>
          </button>

          <button
            onClick={onUploadCsv}
            className="flex items-center gap-2 rounded-xl border border-[#4B5F9B] bg-white text-[#4B5F9B] hover:bg-[#ECF1F9] active:scale-95 transition-all font-semibold text-xs sm:text-sm px-4 py-2.5 shadow-2xs whitespace-nowrap"
          >
            <Upload className="w-4 h-4 stroke-[2.2]" />
            <span>Upload CSV</span>
          </button>
        </div>
      </div>

      {/* 2. TOP 4 METRIC KPI CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Total Hotels */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs flex items-center gap-4">
          <div className="w-11 h-11 rounded-2xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center shrink-0">
            <Bed className="w-5.5 h-5.5" />
          </div>
          <div>
            <div className="text-2xl font-bold text-gray-900 tracking-tight leading-none">
              {isLoading ? "..." : totalCount.toLocaleString()}
            </div>
            <div className="text-xs text-gray-500 mt-1">Total Hotels</div>
          </div>
        </div>

        {/* Card 2: Active */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs flex items-center gap-4">
          <div className="w-11 h-11 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <Building2 className="w-5.5 h-5.5" />
          </div>
          <div>
            <div className="text-2xl font-bold text-gray-900 tracking-tight leading-none">
              {isLoading ? "..." : activeCount.toLocaleString()}
            </div>
            <div className="text-xs text-gray-500 mt-1">Active</div>
          </div>
        </div>

        {/* Card 3: Inactive */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs flex items-center gap-4">
          <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <PauseCircle className="w-5.5 h-5.5" />
          </div>
          <div>
            <div className="text-2xl font-bold text-gray-900 tracking-tight leading-none">
              {isLoading ? "..." : inactiveCount.toLocaleString()}
            </div>
            <div className="text-xs text-gray-500 mt-1">Inactive</div>
          </div>
        </div>

        {/* Card 4: Archived */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs flex items-center gap-4">
          <div className="w-11 h-11 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
            <Trash2 className="w-5.5 h-5.5" />
          </div>
          <div>
            <div className="text-2xl font-bold text-gray-900 tracking-tight leading-none">
              0
            </div>
            <div className="text-xs text-gray-500 mt-1">Archived</div>
          </div>
        </div>
      </div>

      {/* 3. FILTER & SEARCH CONTROLS BAR */}
      <div className="bg-white rounded-2xl border border-[#d4deec] p-3.5 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        {/* Search by Name */}
        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchName}
            onChange={(e) => setSearchName(e.target.value)}
            placeholder="Search hotels by name..."
            className="w-full pl-9 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 placeholder-gray-400 outline-none focus:border-[#4B5F9B] focus:bg-white transition-all"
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
              className="bg-white border border-gray-200 rounded-xl px-2.5 py-1.5 text-gray-800 font-medium outline-none cursor-pointer focus:border-[#4B5F9B]"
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
              className="bg-white border border-gray-200 rounded-xl px-2.5 py-1.5 text-gray-800 font-medium outline-none cursor-pointer focus:border-[#4B5F9B]"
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
              className="bg-white border border-gray-200 rounded-xl px-2.5 py-1.5 text-gray-800 font-medium outline-none cursor-pointer focus:border-[#4B5F9B]"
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
              className="bg-white border border-gray-200 rounded-xl px-2.5 py-1.5 text-gray-800 font-medium outline-none cursor-pointer focus:border-[#4B5F9B]"
            >
              <option>Most Queries</option>
              <option>Highest Rating</option>
              <option>Most Saves</option>
            </select>
          </div>
        </div>
      </div>

      {/* 4. HOTELS DATA TABLE */}
      <div className="bg-white rounded-2xl border border-[#d4deec] shadow-2xs overflow-hidden">
        <div className="overflow-x-auto min-w-full">
          <table className="w-full text-left text-xs min-w-[800px]">
            <thead>
              <tr className="bg-gray-50/70 border-b border-gray-200 text-gray-600 font-semibold">
                <th className="py-3 px-4 w-10">
                  <input
                    type="checkbox"
                    checked={selectedRows.length === hotelsList.length}
                    onChange={toggleSelectAll}
                    className="rounded border-gray-300 text-[#4B5F9B] focus:ring-[#4B5F9B] cursor-pointer"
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
                    className={`hover:bg-[#ECF1F9]/30 transition-colors ${
                      isChecked ? "bg-[#ECF1F9]/60" : ""
                    }`}
                  >
                    {/* Checkbox */}
                    <td className="py-3.5 px-4">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSelectRow(hotel.id)}
                        className="rounded border-gray-300 text-[#4B5F9B] focus:ring-[#4B5F9B] cursor-pointer"
                      />
                    </td>

                    {/* Hotel Details with Thumbnail */}
                    <td className="py-3.5 px-3">
                      <div className="flex items-center gap-3">
                        {hotel.imageUrl && !hotel.imageUrl.includes("loews.jpg") ? (
                          <img
                            src={hotel.imageUrl}
                            alt={hotel.name}
                            className="w-14 h-10 rounded-xl object-cover shrink-0 bg-gray-100 shadow-2xs"
                          />
                        ) : (
                          <div className="w-14 h-10 rounded-xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center shrink-0 border border-[#d4deec]/60 shadow-2xs">
                            <Building2 className="w-5 h-5 stroke-[1.8]" />
                          </div>
                        )}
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
                      <span className="bg-[#ECF1F9] text-[#4B5F9B] font-semibold text-[11px] px-2.5 py-0.5 rounded-full">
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
                        <span className="inline-flex items-center gap-1.5 bg-blue-50 text-blue-700 font-semibold text-[11px] px-2.5 py-0.5 rounded-full">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#4B5F9B]" />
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
          <div>
            Showing {filteredHotels.length > 0 ? (currentPage - 1) * 5 + 1 : 0}–{Math.min(currentPage * 5, filteredHotels.length)} of {filteredHotels.length.toLocaleString()} hotels
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="w-7 h-7 rounded-lg border border-gray-200 hover:bg-gray-50 flex items-center justify-center text-gray-600"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>

            <button className="w-7 h-7 rounded-lg bg-[#4B5F9B] text-white font-bold flex items-center justify-center shadow-xs">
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
              {Math.max(1, Math.ceil(filteredHotels.length / 5))}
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
