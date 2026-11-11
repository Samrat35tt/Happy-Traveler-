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
  ChevronLeft,
  ChevronRight,
  Filter,
  X,
  ExternalLink,
  ShieldAlert,
  CheckCircle2,
  Sparkles,
  Users,
  Baby,
  Utensils,
  Shirt,
  Waves,
  Car,
  Plane,
  AlertCircle,
  HelpCircle,
  Save,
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
  raw?: any;
}

interface AdminHotelsViewProps {
  onAddNewHotel: () => void;
  onUploadCsv: () => void;
  onShowToast?: (msg: string) => void;
}

export function AdminHotelsView({
  onAddNewHotel,
  onUploadCsv,
  onShowToast,
}: AdminHotelsViewProps) {
  const [searchName, setSearchName] = useState("");
  const [selectedDestination, setSelectedDestination] = useState("All Destinations");
  const [selectedCategory, setSelectedCategory] = useState("All Categories");
  const [selectedStatus, setSelectedStatus] = useState("All Status");

  const [selectedRows, setSelectedRows] = useState<string[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [hotelsList, setHotelsList] = useState<AdminHotelListing[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const cached = sessionStorage.getItem("happytraveler_admin_hotels_cache");
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch (e) {}
    }
    return [];
  });
  const [isLoading, setIsLoading] = useState(() => {
    if (typeof window !== "undefined") {
      try {
        const cached = sessionStorage.getItem("happytraveler_admin_hotels_cache");
        if (cached && JSON.parse(cached)?.length > 0) return false;
      } catch (e) {}
    }
    return true;
  });

  // Modals state
  const [selectedHotelForView, setSelectedHotelForView] = useState<any | null>(null);
  const [hotelToDelete, setHotelToDelete] = useState<AdminHotelListing | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Edit Hotel State
  const [editingHotel, setEditingHotel] = useState<any | null>(null);
  const [editFormData, setEditFormData] = useState<{
    name: string;
    destination: string;
    category: string;
    startingPrice: string | number;
    rating: string | number;
    status: string;
    kidsClub: string;
    infantCare: string;
    connectingRooms: string;
    bestFor: string;
    roomSetup: string;
    poolFeatures: string;
    officialUrl: string;
  }>({
    name: "",
    destination: "Orlando, FL",
    category: "Resort",
    startingPrice: "",
    rating: "",
    status: "Active",
    kidsClub: "Ages 4–12",
    infantCare: "Not yet verified",
    connectingRooms: "Not yet verified",
    bestFor: "",
    roomSetup: "",
    poolFeatures: "",
    officialUrl: "",
  });
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const fetchHotels = async () => {
    try {
      const res = await fetch(`/api/admin/data?t=${Date.now()}`, {
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" },
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data && Array.isArray(json.data.hotels)) {
          const mapped: AdminHotelListing[] = json.data.hotels.map((h: any, idx: number) => ({
            id: String(h.id || idx + 1),
            code: `ID: ${h.id || `HT-${(idx + 1).toString().padStart(4, "0")}`}`,
            name: h.name || "Untitled Hotel",
            destination: h.destination || "Orlando, FL",
            category: (h.category === "Hotel" ? "Hotel" : "Resort") as "Resort" | "Hotel",
            rating: Number(h.rating) || 0,
            reviews: (h.review_count ?? h.reviews ?? 0).toLocaleString(),
            queries: (h.queries_count ?? h.queries ?? 0).toLocaleString(),
            saves: (h.saves_count ?? h.saves ?? 0).toLocaleString(),
            status: (h.status === "Inactive" ? "Inactive" : "Active") as "Active" | "Inactive",
            imageUrl: h.image_url || h.imageUrl || "",
            raw: h,
          }));
          setHotelsList(mapped);
          try {
            sessionStorage.setItem("happytraveler_admin_hotels_cache", JSON.stringify(mapped));
          } catch (e) {}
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

    const handleRefresh = () => {
      fetchHotels();
    };
    window.addEventListener("happytraveler:refresh_hotels", handleRefresh);
    return () => {
      window.removeEventListener("happytraveler:refresh_hotels", handleRefresh);
    };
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
    if (selectedRows.length === hotelsList.length && hotelsList.length > 0) {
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
    const matchesDest =
      selectedDestination === "All Destinations" ||
      hotel.destination.toLowerCase().includes(selectedDestination.toLowerCase());
    return matchesName && matchesCategory && matchesStatus && matchesDest;
  });

  const PAGE_SIZE = 10;
  const totalPages = Math.max(1, Math.ceil(filteredHotels.length / PAGE_SIZE));

  useEffect(() => {
    setCurrentPage(1);
  }, [searchName, selectedDestination, selectedCategory, selectedStatus]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [totalPages, currentPage]);

  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (safeCurrentPage - 1) * PAGE_SIZE;
  const endIndex = Math.min(startIndex + PAGE_SIZE, filteredHotels.length);
  const paginatedHotels = filteredHotels.slice(startIndex, startIndex + PAGE_SIZE);

  // 1. Toggle Active / Inactive Status directly
  const handleToggleStatus = async (hotel: AdminHotelListing) => {
    try {
      const res = await fetch("/api/admin/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle_status", id: hotel.id, currentStatus: hotel.status }),
      });
      const data = await res.json();
      if (data.success) {
        const newStatus = data.newStatus as "Active" | "Inactive";
        setHotelsList((prev) =>
          prev.map((h) => (h.id === hotel.id ? { ...h, status: newStatus } : h))
        );
        if (selectedHotelForView?.id === hotel.id) {
          setSelectedHotelForView({ ...selectedHotelForView, status: newStatus });
        }
        onShowToast?.(
          newStatus === "Active"
            ? `"${hotel.name}" is now Active (Visible to Travelers).`
            : `"${hotel.name}" is now Inactive (Hidden from Travelers).`
        );
      }
    } catch (e: any) {
      onShowToast?.(`Status toggle failed: ${e.message}`);
    }
  };

  // 2. Open Edit Hotel Modal with pre-filled details
  const openEditModal = (hotel: any) => {
    const raw = hotel.raw || hotel;
    setEditingHotel(raw);
    const rawPrice = raw.starting_price !== undefined && raw.starting_price !== null ? raw.starting_price : raw.startingPrice;
    const formattedPrice = rawPrice !== null && rawPrice !== undefined && rawPrice !== "" && !isNaN(Number(rawPrice)) && Number(rawPrice) > 0 ? Number(rawPrice) : "";
    const rawRating = raw.rating !== undefined && raw.rating !== null ? raw.rating : "";
    const formattedRating = rawRating !== null && rawRating !== undefined && rawRating !== "" && !isNaN(Number(rawRating)) && Number(rawRating) > 0 ? Number(rawRating) : "";

    setEditFormData({
      name: raw.name || "",
      destination: raw.destination || "Orlando, FL",
      category: raw.category || "Resort",
      startingPrice: formattedPrice,
      rating: formattedRating,
      status: raw.status || "Active",
      kidsClub: raw.kids_club_age_range || "Ages 4–12",
      infantCare: raw.infant_care_status || "Not yet verified",
      connectingRooms: raw.connecting_rooms_status || "Not yet verified",
      bestFor: raw.best_for || "",
      roomSetup: raw.room_setup || "",
      poolFeatures: raw.pool_features || "",
      officialUrl: raw.official_source_url || "",
    });
  };

  // 3. Save Edited Hotel
  const handleSaveEdit = async () => {
    if (!editingHotel || !editFormData.name.trim()) return;
    setIsSavingEdit(true);
    try {
      const priceNum = typeof editFormData.startingPrice === "string"
        ? (editFormData.startingPrice.trim() !== "" && !isNaN(Number(editFormData.startingPrice)) && Number(editFormData.startingPrice) > 0 ? Number(editFormData.startingPrice) : null)
        : (typeof editFormData.startingPrice === "number" && editFormData.startingPrice > 0 ? editFormData.startingPrice : null);

      const ratingNum = typeof editFormData.rating === "string"
        ? (editFormData.rating.trim() !== "" && !isNaN(Number(editFormData.rating)) && Number(editFormData.rating) > 0 ? Number(editFormData.rating) : null)
        : (typeof editFormData.rating === "number" && editFormData.rating > 0 ? editFormData.rating : null);

      const updatePayload = {
        id: editingHotel.id,
        name: editFormData.name.trim(),
        destination: editFormData.destination,
        category: editFormData.category,
        starting_price: priceNum,
        rating: ratingNum,
        status: editFormData.status,
        kids_club_age_range: editFormData.kidsClub,
        infant_care_status: editFormData.infantCare,
        connecting_rooms_status: editFormData.connectingRooms,
        best_for: editFormData.bestFor,
        room_setup: editFormData.roomSetup,
        pool_features: editFormData.poolFeatures,
        official_source_url: editFormData.officialUrl,
        custom_fields: editingHotel.raw?.custom_fields || {},
      };

      const res = await fetch("/api/admin/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_hotel", hotel: updatePayload }),
      });
      const data = await res.json();
      if (data.success) {
        try {
          sessionStorage.removeItem("happytraveler_admin_hotels_cache");
        } catch (e) {}
        setHotelsList((prev) =>
          prev.map((h) =>
            h.id === editingHotel.id
              ? {
                  ...h,
                  name: updatePayload.name,
                  destination: updatePayload.destination,
                  category: updatePayload.category as any,
                  rating: updatePayload.rating || 0,
                  status: updatePayload.status as any,
                  raw: { ...(h.raw || {}), ...updatePayload },
                }
              : h
          )
        );
        if (selectedHotelForView?.id === editingHotel.id) {
          setSelectedHotelForView({ ...selectedHotelForView, ...updatePayload });
        }
        onShowToast?.(`"${updatePayload.name}" was updated successfully in Supabase!`);
        setEditingHotel(null);
      } else {
        onShowToast?.(`Update failed: ${data.error || "Unknown error"}`);
      }
    } catch (e: any) {
      onShowToast?.(`Error updating hotel: ${e.message}`);
    } finally {
      setIsSavingEdit(false);
    }
  };

  // 4. Handle Delete Hotel from Supabase & state
  const handleConfirmDelete = async () => {
    if (!hotelToDelete) return;
    setIsDeleting(true);
    try {
      const res = await fetch("/api/admin/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete_hotel", id: hotelToDelete.id }),
      });
      const data = await res.json();
      if (data.success) {
        setHotelsList((prev) => prev.filter((h) => h.id !== hotelToDelete.id));
        if (selectedHotelForView?.id === hotelToDelete.id) {
          setSelectedHotelForView(null);
        }
        onShowToast?.(`Successfully deleted "${hotelToDelete.name}" from database.`);
      } else {
        onShowToast?.(`Delete failed: ${data.error || "Unknown error"}`);
      }
    } catch (e: any) {
      onShowToast?.(`Error deleting hotel: ${e.message}`);
    } finally {
      setIsDeleting(false);
      setHotelToDelete(null);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* 1. TOP HEADER: Title, Subtitle & Action Buttons */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold text-gray-900 tracking-tight leading-tight">
            Hotels
          </h1>
          <p className="text-xs sm:text-sm text-gray-500 mt-0.5 font-normal">
            Manage live hotel listings, inspect verified family details, toggle active/inactive status, and edit or remove listings.
          </p>
        </div>

        {/* Action Buttons: + Add New Hotel & ↑ Upload CSV */}
        <div className="flex items-center gap-3 self-start sm:self-auto">
          <button
            onClick={onAddNewHotel}
            className="inline-flex items-center gap-2 rounded-xl bg-[#4B5F9B] hover:bg-[#3d4e80] active:scale-[0.98] transition-all text-white font-semibold text-xs sm:text-sm px-5 py-2.5 shadow-sm whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Add New Hotel</span>
          </button>

          <button
            onClick={onUploadCsv}
            className="inline-flex items-center gap-2 rounded-xl bg-white border border-[#4B5F9B] hover:bg-[#ECF1F9] active:scale-[0.98] transition-all text-[#4B5F9B] font-semibold text-xs sm:text-sm px-5 py-2.5 shadow-2xs whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-4 h-4 stroke-[2.5]" />
            <span>Upload CSV</span>
          </button>
        </div>
      </div>

      {/* 2. 4 KPI STATS CARDS ROW */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Hotels */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs flex items-center gap-4">
          <div className="w-11 h-11 rounded-2xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center shrink-0">
            <Bed className="w-5.5 h-5.5 stroke-[2]" />
          </div>
          <div>
            <div className="text-2xl font-bold text-gray-900 tracking-tight leading-none">
              {isLoading ? "..." : totalCount.toLocaleString()}
            </div>
            <div className="text-xs text-gray-500 mt-1">Total Hotels</div>
          </div>
        </div>

        {/* Active (Visible to Travelers) */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs flex items-center gap-4">
          <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <Building2 className="w-5.5 h-5.5" />
          </div>
          <div>
            <div className="text-2xl font-bold text-gray-900 tracking-tight leading-none">
              {isLoading ? "..." : activeCount.toLocaleString()}
            </div>
            <div className="text-xs text-gray-500 mt-1">Active (Shown to Travelers)</div>
          </div>
        </div>

        {/* Inactive (Hidden) */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs flex items-center gap-4">
          <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <PauseCircle className="w-5.5 h-5.5" />
          </div>
          <div>
            <div className="text-2xl font-bold text-gray-900 tracking-tight leading-none">
              {isLoading ? "..." : inactiveCount.toLocaleString()}
            </div>
            <div className="text-xs text-gray-500 mt-1">Inactive (Hidden)</div>
          </div>
        </div>

        {/* Verified Family Ready */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs flex items-center gap-4">
          <div className="w-11 h-11 rounded-2xl bg-blue-50 text-[#4B5F9B] flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5.5 h-5.5" />
          </div>
          <div>
            <div className="text-2xl font-bold text-gray-900 tracking-tight leading-none">
              {isLoading ? "..." : activeCount.toLocaleString()}
            </div>
            <div className="text-xs text-gray-500 mt-1">Verified Family Ready</div>
          </div>
        </div>
      </div>

      {/* 3. SEARCH & FILTERS BAR */}
      <div className="bg-white rounded-2xl border border-[#d4deec] p-4 shadow-2xs">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          {/* Search Input */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchName}
              onChange={(e) => setSearchName(e.target.value)}
              placeholder="Search hotels by name..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 text-xs sm:text-sm text-gray-900 placeholder:text-gray-400 focus:outline-hidden focus:border-[#4B5F9B] focus:ring-1 focus:ring-[#4B5F9B] transition-all bg-gray-50/50"
            />
          </div>

          {/* Filters Row */}
          <div className="flex items-center flex-wrap gap-2.5">
            {/* Destination Filter */}
            <div className="relative">
              <select
                value={selectedDestination}
                onChange={(e) => setSelectedDestination(e.target.value)}
                className="appearance-none bg-white border border-gray-200 rounded-xl px-3 py-2 pr-8 text-xs font-medium text-gray-700 hover:bg-gray-50 focus:outline-hidden cursor-pointer shadow-2xs"
              >
                <option>All Destinations</option>
                <option>Orlando, FL</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-gray-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            {/* Category Filter */}
            <div className="relative">
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="appearance-none bg-white border border-gray-200 rounded-xl px-3 py-2 pr-8 text-xs font-medium text-gray-700 hover:bg-gray-50 focus:outline-hidden cursor-pointer shadow-2xs"
              >
                <option>All Categories</option>
                <option>Resort</option>
                <option>Hotel</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-gray-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            {/* Status Filter */}
            <div className="relative">
              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                className="appearance-none bg-white border border-gray-200 rounded-xl px-3 py-2 pr-8 text-xs font-medium text-gray-700 hover:bg-gray-50 focus:outline-hidden cursor-pointer shadow-2xs"
              >
                <option>All Status</option>
                <option>Active</option>
                <option>Inactive</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-gray-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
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
                    checked={selectedRows.length === hotelsList.length && hotelsList.length > 0}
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
                <th className="py-3 px-3">Status (Click to Toggle)</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 font-medium text-gray-700">
              {paginatedHotels.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-gray-400">
                    No hotels match the selected criteria.
                  </td>
                </tr>
              ) : (
                paginatedHotels.map((hotel) => {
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
                              className="w-12 h-9 rounded-xl object-cover shrink-0 bg-gray-100 shadow-2xs"
                            />
                          ) : (
                            <div className="w-12 h-9 rounded-xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center shrink-0 border border-[#d4deec]/60 shadow-2xs">
                              <Building2 className="w-4 h-4 stroke-[1.8]" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="font-bold text-gray-900 truncate max-w-[220px]" title={hotel.name}>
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
                          {Number(hotel.reviews?.replace(/,/g, '')) > 0 && (
                            <span className="text-gray-400 font-normal text-[11px]">
                              ({hotel.reviews})
                            </span>
                          )}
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

                      {/* Interactive Status Toggle Button */}
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <button
                          onClick={() => handleToggleStatus(hotel)}
                          title={`Click to switch to ${hotel.status === "Active" ? "Inactive (Hide from Travelers)" : "Active (Show to Travelers)"}`}
                          className={`inline-flex items-center gap-1.5 font-semibold text-[11px] px-3 py-1 rounded-full transition-all cursor-pointer shadow-2xs ${
                            hotel.status === "Active"
                              ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200"
                              : "bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200"
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${hotel.status === "Active" ? "bg-emerald-500 animate-pulse" : "bg-amber-500"}`} />
                          <span>{hotel.status}</span>
                        </button>
                      </td>

                      {/* Actions: View, Edit, Delete */}
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {/* 1. View Full Details */}
                          <button
                            onClick={() => setSelectedHotelForView(hotel.raw || hotel)}
                            title="View Hotel Profile & Family Details"
                            className="w-7 h-7 rounded-lg border border-gray-200 hover:bg-[#ECF1F9] text-[#4B5F9B] hover:border-[#4B5F9B] flex items-center justify-center transition-all cursor-pointer shadow-2xs"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>

                          {/* 2. Edit Hotel Details */}
                          <button
                            onClick={() => openEditModal(hotel)}
                            title="Edit Hotel Listing"
                            className="w-7 h-7 rounded-lg border border-gray-200 hover:bg-gray-100 text-gray-600 flex items-center justify-center transition-all cursor-pointer shadow-2xs"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>

                          {/* 3. Delete Hotel */}
                          <button
                            onClick={() => setHotelToDelete(hotel)}
                            title="Delete Hotel from Catalog"
                            className="w-7 h-7 rounded-lg border border-red-200 hover:bg-red-50 text-red-600 hover:border-red-400 flex items-center justify-center transition-all cursor-pointer shadow-2xs"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* 5. PAGINATION BAR */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-5 py-3.5 border-t border-gray-100 bg-white text-xs text-gray-500">
          <div>
            Showing {filteredHotels.length > 0 ? startIndex + 1 : 0}–{endIndex} of {filteredHotels.length.toLocaleString()} hotels
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={safeCurrentPage <= 1}
              aria-label="Previous Page"
              className="w-7 h-7 rounded-lg border border-gray-200 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center text-gray-600 cursor-pointer transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>

            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter((p) => {
                if (totalPages <= 7) return true;
                if (p === 1 || p === totalPages) return true;
                return Math.abs(p - safeCurrentPage) <= 1;
              })
              .reduce<(number | string)[]>((acc, p, idx, arr) => {
                if (idx > 0 && typeof p === "number" && typeof arr[idx - 1] === "number") {
                  if ((p as number) - (arr[idx - 1] as number) > 1) {
                    acc.push("...");
                  }
                }
                acc.push(p);
                return acc;
              }, [])
              .map((item, idx) =>
                item === "..." ? (
                  <span key={`ellipsis-${idx}`} className="w-7 h-7 flex items-center justify-center text-gray-400 text-xs">
                    ...
                  </span>
                ) : (
                  <button
                    key={`page-${item}`}
                    onClick={() => setCurrentPage(Number(item))}
                    className={`w-7 h-7 rounded-lg text-xs font-semibold flex items-center justify-center transition-all cursor-pointer ${
                      safeCurrentPage === item
                        ? "bg-[#4B5F9B] text-white shadow-xs font-bold"
                        : "border border-gray-200 hover:bg-gray-50 text-gray-700"
                    }`}
                  >
                    {item}
                  </button>
                )
              )}

            <button
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={safeCurrentPage >= totalPages}
              aria-label="Next Page"
              className="w-7 h-7 rounded-lg border border-gray-200 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center text-gray-600 cursor-pointer transition-colors"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* 6. MODAL: VIEW HOTEL FULL PROFILE */}
      {/* ==================================================================== */}
      {selectedHotelForView && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-gray-200 animate-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="p-5 border-b border-gray-100 flex items-start justify-between bg-gradient-to-r from-blue-50/50 to-white">
              <div className="flex items-start gap-3">
                <div className="w-12 h-12 rounded-xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center shrink-0 border border-blue-100 shadow-2xs">
                  <Building2 className="w-6 h-6 stroke-[2]" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold text-[#4B5F9B] bg-blue-100/60 px-2 py-0.5 rounded-md">
                      {selectedHotelForView.id}
                    </span>
                    <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                      {selectedHotelForView.status || "Active"}
                    </span>
                    <span className="text-[11px] font-medium text-gray-500">
                      ★ {selectedHotelForView.rating ? selectedHotelForView.rating : "Not available in our database"}
                    </span>
                  </div>
                  <h3 className="text-lg font-bold text-gray-900 mt-1">
                    {selectedHotelForView.name}
                  </h3>
                  <p className="text-xs text-gray-500 flex items-center gap-1 mt-0.5">
                    <MapPin className="w-3.5 h-3.5 text-gray-400" />
                    <span>{selectedHotelForView.destination || selectedHotelForView.location || "Orlando, FL"}</span>
                    <span>·</span>
                    <span>{selectedHotelForView.category || "Resort"}</span>
                  </p>
                </div>
              </div>

              <button
                onClick={() => setSelectedHotelForView(null)}
                className="w-8 h-8 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body - Scrollable */}
            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              {/* Best For Highlight */}
              {selectedHotelForView.best_for && (
                <div className="bg-[#ECF1F9]/50 border border-[#d4deec] rounded-xl p-3.5 text-[#1B2544]">
                  <div className="font-bold flex items-center gap-1.5 mb-1 text-[#4B5F9B]">
                    <Sparkles className="w-4 h-4" />
                    <span>Best For:</span>
                  </div>
                  <p className="text-gray-700 leading-relaxed">{selectedHotelForView.best_for}</p>
                </div>
              )}

              {/* Family Attributes Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Kids Club */}
                <div className="bg-gray-50 rounded-xl p-3 border border-gray-100">
                  <div className="font-semibold text-gray-500 flex items-center gap-1.5 mb-1">
                    <Users className="w-3.5 h-3.5 text-[#4B5F9B]" />
                    <span>Kids Club Age Range</span>
                  </div>
                  <div className="font-medium text-gray-900">
                    {selectedHotelForView.kids_club_age_range || "Not yet verified"}
                  </div>
                </div>

                {/* Infant Care */}
                <div className="bg-gray-50 rounded-xl p-3 border border-gray-100">
                  <div className="font-semibold text-gray-500 flex items-center gap-1.5 mb-1">
                    <Baby className="w-3.5 h-3.5 text-[#4B5F9B]" />
                    <span>Infant Care</span>
                  </div>
                  <div className="font-medium text-gray-900">
                    {selectedHotelForView.infant_care_status || "Not yet verified"}
                  </div>
                </div>

                {/* Connecting Rooms */}
                <div className="bg-gray-50 rounded-xl p-3 border border-gray-100">
                  <div className="font-semibold text-gray-500 flex items-center gap-1.5 mb-1">
                    <Bed className="w-3.5 h-3.5 text-[#4B5F9B]" />
                    <span>Connecting Rooms</span>
                  </div>
                  <div className="font-medium text-gray-900">
                    {selectedHotelForView.connecting_rooms_status || "Not yet verified"}
                  </div>
                </div>

                {/* Room Setup */}
                <div className="bg-gray-50 rounded-xl p-3 border border-gray-100">
                  <div className="font-semibold text-gray-500 flex items-center gap-1.5 mb-1">
                    <Building2 className="w-3.5 h-3.5 text-[#4B5F9B]" />
                    <span>Room Setup</span>
                  </div>
                  <div className="font-medium text-gray-900">
                    {selectedHotelForView.room_setup || "Standard family accommodations"}
                  </div>
                </div>

                {/* Kitchen */}
                <div className="bg-gray-50 rounded-xl p-3 border border-gray-100">
                  <div className="font-semibold text-gray-500 flex items-center gap-1.5 mb-1">
                    <Utensils className="w-3.5 h-3.5 text-[#4B5F9B]" />
                    <span>Kitchen Type</span>
                  </div>
                  <div className="font-medium text-gray-900">
                    {selectedHotelForView.kitchen_type || "Not yet verified"}
                  </div>
                </div>

                {/* Laundry */}
                <div className="bg-gray-50 rounded-xl p-3 border border-gray-100">
                  <div className="font-semibold text-gray-500 flex items-center gap-1.5 mb-1">
                    <Shirt className="w-3.5 h-3.5 text-[#4B5F9B]" />
                    <span>Laundry</span>
                  </div>
                  <div className="font-medium text-gray-900">
                    {selectedHotelForView.laundry_type || "Not yet verified"}
                  </div>
                </div>

                {/* Pool & Water Features */}
                <div className="bg-gray-50 rounded-xl p-3 border border-gray-100 sm:col-span-2">
                  <div className="font-semibold text-gray-500 flex items-center gap-1.5 mb-1">
                    <Waves className="w-3.5 h-3.5 text-[#4B5F9B]" />
                    <span>Pool & Waterpark Features</span>
                  </div>
                  <div className="font-medium text-gray-900 leading-relaxed">
                    {selectedHotelForView.pool_features || "Resort pool facilities available"}
                  </div>
                </div>

                {/* Transportation */}
                <div className="bg-gray-50 rounded-xl p-3 border border-gray-100 sm:col-span-2">
                  <div className="font-semibold text-gray-500 flex items-center gap-1.5 mb-1">
                    <Car className="w-3.5 h-3.5 text-[#4B5F9B]" />
                    <span>Transportation & Theme Park Shuttles</span>
                  </div>
                  <div className="font-medium text-gray-900 leading-relaxed">
                    {selectedHotelForView.shuttle_transportation || "Theme park shuttle information pending verification"}
                  </div>
                </div>
              </div>

              {/* Location & Map Preview */}
              <div className="pt-2 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-gray-700">
                  <span className="flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#4B5F9B]" />
                    <span>Location & Map</span>
                  </span>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${selectedHotelForView.name} ${selectedHotelForView.location || selectedHotelForView.destination || "Orlando, FL"}`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] text-[#4B5F9B] hover:underline flex items-center gap-1 font-semibold"
                  >
                    <span>Open in Google Maps</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <div className="w-full h-44 rounded-xl overflow-hidden border border-gray-200 bg-gray-100 shadow-2xs">
                  <iframe
                    title={`${selectedHotelForView.name} Map`}
                    width="100%"
                    height="100%"
                    style={{ border: 0 }}
                    loading="lazy"
                    allowFullScreen
                    referrerPolicy="no-referrer-when-downgrade"
                    src={`https://maps.google.com/maps?q=${encodeURIComponent(`${selectedHotelForView.name}, ${selectedHotelForView.location || selectedHotelForView.destination || "Orlando, FL"}`)}&t=&z=14&ie=UTF8&iwloc=&output=embed`}
                  />
                </div>
              </div>

              {/* Official Source Link */}
              {selectedHotelForView.official_source_url && (
                <div className="pt-2">
                  <a
                    href={selectedHotelForView.official_source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[#4B5F9B] hover:underline font-semibold"
                  >
                    <span>View Official Hotel Website</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-gray-50 border-t border-gray-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    const hotel = selectedHotelForView;
                    setSelectedHotelForView(null);
                    openEditModal(hotel);
                  }}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 text-gray-700 hover:bg-gray-100 font-semibold text-xs transition-colors cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit Info</span>
                </button>

                <button
                  onClick={() => {
                    const listing = hotelsList.find((h) => h.id === selectedHotelForView.id) || selectedHotelForView;
                    setHotelToDelete(listing);
                  }}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 font-semibold text-xs transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Hotel</span>
                </button>
              </div>

              <button
                onClick={() => setSelectedHotelForView(null)}
                className="px-4 py-2 rounded-xl bg-gray-200 hover:bg-gray-300 text-gray-800 font-semibold text-xs transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* 7. MODAL: EDIT HOTEL INFORMATION (PRE-POPULATED) */}
      {/* ==================================================================== */}
      {editingHotel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-gray-200 animate-in zoom-in-95 duration-150">
            {/* Edit Header */}
            <div className="p-5 border-b border-gray-100 flex items-center justify-between bg-gradient-to-r from-blue-50/50 to-white">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center shrink-0">
                  <Pencil className="w-5 h-5 stroke-[2]" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-gray-900">
                    Edit Hotel: {editingHotel.name}
                  </h3>
                  <p className="text-xs text-gray-500">ID: {editingHotel.id} · Update Supabase Listing</p>
                </div>
              </div>

              <button
                onClick={() => setEditingHotel(null)}
                className="w-8 h-8 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Edit Body */}
            <div className="p-6 overflow-y-auto space-y-3.5 text-xs">
              <div>
                <label className="font-semibold text-gray-700 block mb-1">Hotel Property Name *</label>
                <input
                  type="text"
                  value={editFormData.name}
                  onChange={(e) => setEditFormData({ ...editFormData, name: e.target.value })}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs focus:border-[#4B5F9B] outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Destination</label>
                  <input
                    type="text"
                    value={editFormData.destination}
                    onChange={(e) => setEditFormData({ ...editFormData, destination: e.target.value })}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs focus:border-[#4B5F9B] outline-none"
                  />
                </div>
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Category</label>
                  <select
                    value={editFormData.category}
                    onChange={(e) => setEditFormData({ ...editFormData, category: e.target.value })}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs focus:border-[#4B5F9B] outline-none"
                  >
                    <option value="Resort">Resort</option>
                    <option value="Hotel">Hotel</option>
                    <option value="Villa">Villa</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Starting Price ($)</label>
                  <input
                    type="number"
                    value={editFormData.startingPrice ?? ""}
                    onChange={(e) => setEditFormData({ ...editFormData, startingPrice: e.target.value })}
                    placeholder="Leave blank if unknown"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs focus:border-[#4B5F9B] outline-none"
                  />
                </div>
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Rating</label>
                  <input
                    type="number"
                    step="0.1"
                    min="1"
                    max="5"
                    value={editFormData.rating ?? ""}
                    onChange={(e) => setEditFormData({ ...editFormData, rating: e.target.value })}
                    placeholder="Leave blank if unrated"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs focus:border-[#4B5F9B] outline-none"
                  />
                </div>
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Status</label>
                  <select
                    value={editFormData.status}
                    onChange={(e) => setEditFormData({ ...editFormData, status: e.target.value })}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs focus:border-[#4B5F9B] outline-none font-semibold text-[#4B5F9B]"
                  >
                    <option value="Active">Active (Shown to Travelers)</option>
                    <option value="Inactive">Inactive (Hidden)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-semibold text-gray-700 block mb-1">Best For</label>
                <input
                  type="text"
                  value={editFormData.bestFor}
                  onChange={(e) => setEditFormData({ ...editFormData, bestFor: e.target.value })}
                  placeholder="e.g. Families wanting Disney proximity and luxury amenities"
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs focus:border-[#4B5F9B] outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Kids Club</label>
                  <input
                    type="text"
                    value={editFormData.kidsClub}
                    onChange={(e) => setEditFormData({ ...editFormData, kidsClub: e.target.value })}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs focus:border-[#4B5F9B] outline-none"
                  />
                </div>
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Infant Care</label>
                  <input
                    type="text"
                    value={editFormData.infantCare}
                    onChange={(e) => setEditFormData({ ...editFormData, infantCare: e.target.value })}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs focus:border-[#4B5F9B] outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="font-semibold text-gray-700 block mb-1">Pool & Water Features</label>
                <input
                  type="text"
                  value={editFormData.poolFeatures}
                  onChange={(e) => setEditFormData({ ...editFormData, poolFeatures: e.target.value })}
                  placeholder="e.g. Zero-entry pool, lazy river, waterslides"
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs focus:border-[#4B5F9B] outline-none"
                />
              </div>

              <div>
                <label className="font-semibold text-gray-700 block mb-1">Official Website URL</label>
                <input
                  type="text"
                  value={editFormData.officialUrl}
                  onChange={(e) => setEditFormData({ ...editFormData, officialUrl: e.target.value })}
                  placeholder="https://..."
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs focus:border-[#4B5F9B] outline-none"
                />
              </div>
            </div>

            {/* Edit Footer */}
            <div className="p-4 bg-gray-50 border-t border-gray-100 flex items-center justify-end gap-3">
              <button
                onClick={() => setEditingHotel(null)}
                className="inline-flex items-center justify-center px-5 py-2.5 bg-white border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 hover:bg-gray-100 shadow-2xs transition-all active:scale-[0.98] cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveEdit}
                disabled={isSavingEdit || !editFormData.name.trim()}
                className="inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-[#4B5F9B] hover:bg-[#3d4e80] text-white rounded-xl text-xs font-semibold shadow-xs hover:shadow transition-all active:scale-[0.98] cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isSavingEdit ? "Saving..." : "Save Changes"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* 8. MODAL: DELETE CONFIRMATION */}
      {/* ==================================================================== */}
      {hotelToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 border border-gray-200 animate-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5 stroke-[2]" />
              </div>
              <div>
                <h3 className="text-base font-bold text-gray-900">Delete Hotel Listing</h3>
                <p className="text-xs text-gray-500">Permanently remove from Supabase database</p>
              </div>
            </div>

            <p className="text-xs text-gray-600 leading-relaxed mb-6">
              Are you sure you want to permanently delete <span className="font-bold text-gray-900">"{hotelToDelete.name}"</span> (
              <span className="font-mono text-gray-700">{hotelToDelete.code}</span>)? This will remove the hotel from the Supabase database and the AI Decision Engine.
            </p>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                onClick={() => setHotelToDelete(null)}
                disabled={isDeleting}
                className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 shadow-2xs text-xs font-semibold transition-all active:scale-[0.98] cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold shadow-xs hover:shadow transition-all active:scale-[0.98] cursor-pointer disabled:opacity-50"
              >
                {isDeleting ? (
                  <span>Deleting...</span>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Permanently</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
