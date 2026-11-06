"use client";

import React, { useState } from "react";
import Link from "next/link";
import { HappyTravelerLogo } from "@/components/HappyTravelerIcons";
import { AdminHotelsView } from "@/components/AdminHotelsView";
import { AdminDashboardView } from "@/components/AdminDashboardView";
import { AdminReportsView } from "@/components/AdminReportsView";
import { AdminDataUploadView } from "@/components/AdminDataUploadView";
import { AdminSystemSettingsView } from "@/components/AdminSystemSettingsView";
import {
  LayoutDashboard,
  Building2,
  BarChart3,
  UploadCloud,
  Settings,
  LogOut,
  Search,
  Bell,
  ChevronDown,
  X,
  FileUp,
} from "lucide-react";

export type AdminMenuOption =
  | "Dashboard"
  | "Hotels"
  | "Reports"
  | "Data Upload"
  | "System Settings";

export default function AdminPortalPage() {
  // STRICTLY 5 NAVIGATION OPTIONS:
  // 1. Dashboard, 2. Hotels, 3. Reports, 4. Data Upload, 5. System Settings
  const [activeMenu, setActiveMenu] = useState<AdminMenuOption>("Reports");
  const [activeSubMenu, setActiveSubMenu] = useState<string>("Overview");

  // Submenu collapse states
  const [isHotelsOpen, setIsHotelsOpen] = useState(false);
  const [isReportsOpen, setIsReportsOpen] = useState(true);
  const [isUploadOpen, setIsUploadOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [isCsvModalOpen, setIsCsvModalOpen] = useState(false);
  const [isAddHotelModalOpen, setIsAddHotelModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [newHotelForm, setNewHotelForm] = useState({
    name: "",
    destination: "Orlando, FL",
    startingPrice: "320",
    kidsClub: "Ages 4–12",
    infantCare: "Available (Certified Nanny)",
    connectingRooms: "Guaranteed at booking",
  });

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  return (
    <div className="flex min-h-screen w-screen overflow-x-hidden bg-[#ECF1F9] text-gray-900 font-sans">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-6 right-6 z-50 bg-[#4B5F9B] text-white px-4.5 py-3 rounded-2xl shadow-xl text-sm font-semibold animate-in fade-in slide-in-from-top-2">
          {toastMessage}
        </div>
      )}

      {/* 1. LEFT ADMIN SIDEBAR (BRAND DEEP NAVY THEME) */}
      <aside className="w-[260px] bg-[#1B2544] text-white flex flex-col justify-between p-4.5 shrink-0 select-none">
        <div className="overflow-y-auto">
          {/* Logo Centered at Top of Sidebar - No text as requested */}
          <div className="flex flex-col items-center justify-center pt-2 pb-4 border-b border-[#2D3A60]/80">
            <div className="w-12 h-12 flex items-center justify-center bg-white/10 rounded-2xl shadow-sm">
              <HappyTravelerLogo size={36} />
            </div>
            <div className="mt-2.5 px-3 py-0.5 rounded-full bg-[#4B5F9B]/30 border border-[#4B5F9B]/50 text-[11px] font-semibold text-white/90 tracking-wide">
              Admin Portal
            </div>
          </div>

          {/* SIMPLIFIED NAVIGATION MENU: STRICTLY 5 ITEMS */}
          <nav className="mt-4 space-y-1.5">
            {/* 1. Dashboard */}
            <button
              onClick={() => {
                setActiveMenu("Dashboard");
                setIsHotelsOpen(false);
                setIsReportsOpen(false);
                setIsUploadOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-left text-[13px] font-medium transition-all ${
                activeMenu === "Dashboard"
                  ? "bg-[#4B5F9B] text-white shadow-xs font-semibold"
                  : "text-white/80 hover:bg-[#253258] hover:text-white"
              }`}
            >
              <LayoutDashboard className="w-4.5 h-4.5 shrink-0" />
              <span>Dashboard</span>
            </button>

            {/* 2. Hotels (Expandable) */}
            <div>
              <button
                onClick={() => {
                  setActiveMenu("Hotels");
                  setIsHotelsOpen(!isHotelsOpen);
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl text-left text-[13px] font-medium transition-all ${
                  activeMenu === "Hotels"
                    ? "bg-[#4B5F9B] text-white shadow-xs font-semibold"
                    : "text-white/80 hover:bg-[#253258] hover:text-white"
                }`}
              >
                <div className="flex items-center gap-3">
                  <Building2 className="w-4.5 h-4.5 shrink-0" />
                  <span>Hotels</span>
                </div>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-white/70 transition-transform ${
                    isHotelsOpen ? "rotate-0" : "-rotate-90"
                  }`}
                />
              </button>

              {isHotelsOpen && (
                <div className="ml-7 pl-3 border-l border-[#2D3A60] mt-1 space-y-1 text-xs">
                  {["All Hotels", "Add New Hotel", "Bulk Upload (CSV)", "Hotel Categories", "Amenities"].map(
                    (sub) => (
                      <button
                        key={sub}
                        onClick={() => {
                          setActiveMenu("Hotels");
                          setActiveSubMenu(sub);
                          if (sub === "Add New Hotel") setIsAddHotelModalOpen(true);
                          if (sub === "Bulk Upload (CSV)") setIsCsvModalOpen(true);
                        }}
                        className={`w-full text-left py-1.5 px-2 rounded-xl transition-colors flex items-center gap-2 ${
                          activeMenu === "Hotels" && activeSubMenu === sub
                            ? "text-[#8299D6] font-bold"
                            : "text-white/70 hover:text-white"
                        }`}
                      >
                        <span className="text-[10px]">•</span>
                        <span>{sub}</span>
                      </button>
                    )
                  )}
                </div>
              )}
            </div>

            {/* 3. Reports (Expandable matching image 1) */}
            <div>
              <button
                onClick={() => {
                  setActiveMenu("Reports");
                  setIsReportsOpen(!isReportsOpen);
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl text-left text-[13px] font-medium transition-all ${
                  activeMenu === "Reports"
                    ? "bg-[#4B5F9B] text-white shadow-xs font-semibold"
                    : "text-white/80 hover:bg-[#253258] hover:text-white"
                }`}
              >
                <div className="flex items-center gap-3">
                  <BarChart3 className="w-4.5 h-4.5 shrink-0" />
                  <span>Reports & Analytics</span>
                </div>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-white/70 transition-transform ${
                    isReportsOpen ? "rotate-0" : "-rotate-90"
                  }`}
                />
              </button>

              {isReportsOpen && (
                <div className="ml-7 pl-3 border-l border-[#2D3A60] mt-1 space-y-1 text-xs">
                  {[
                    "Overview",
                    "Hotel Reports",
                    "Query Reports",
                    "Destination Reports",
                    "User Reports",
                    "Trends & Insights",
                  ].map((sub) => (
                    <button
                      key={sub}
                      onClick={() => {
                        setActiveMenu("Reports");
                        setActiveSubMenu(sub);
                      }}
                      className={`w-full text-left py-1.5 px-2 rounded-xl transition-colors flex items-center gap-2 ${
                        activeMenu === "Reports" && activeSubMenu === sub
                          ? "text-[#8299D6] font-bold"
                          : "text-white/70 hover:text-white"
                      }`}
                    >
                      <span className="text-[10px]">•</span>
                      <span>{sub}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 4. Data Upload (Expandable matching image 2) */}
            <div>
              <button
                onClick={() => {
                  setActiveMenu("Data Upload");
                  setIsUploadOpen(!isUploadOpen);
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl text-left text-[13px] font-medium transition-all ${
                  activeMenu === "Data Upload"
                    ? "bg-[#4B5F9B] text-white shadow-xs font-semibold"
                    : "text-white/80 hover:bg-[#253258] hover:text-white"
                }`}
              >
                <div className="flex items-center gap-3">
                  <UploadCloud className="w-4.5 h-4.5 shrink-0" />
                  <span>Data Upload (CSV)</span>
                </div>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-white/70 transition-transform ${
                    isUploadOpen ? "rotate-0" : "-rotate-90"
                  }`}
                />
              </button>

              {isUploadOpen && (
                <div className="ml-7 pl-3 border-l border-[#2D3A60] mt-1 space-y-1 text-xs">
                  {[
                    "Upload Hotels",
                    "Upload Destinations",
                    "Upload Amenities",
                    "Upload Others",
                  ].map((sub) => (
                    <button
                      key={sub}
                      onClick={() => {
                        setActiveMenu("Data Upload");
                        setActiveSubMenu(sub);
                      }}
                      className={`w-full text-left py-1.5 px-2 rounded-xl transition-colors flex items-center gap-2 ${
                        activeMenu === "Data Upload" && activeSubMenu === sub
                          ? "text-[#8299D6] font-bold"
                          : "text-white/70 hover:text-white"
                      }`}
                    >
                      <span className="text-[10px]">•</span>
                      <span>{sub}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 5. System Settings (Contains User Access & Permissions) */}
            <button
              onClick={() => {
                setActiveMenu("System Settings");
                setIsHotelsOpen(false);
                setIsReportsOpen(false);
                setIsUploadOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl text-left text-[13px] font-medium transition-all ${
                activeMenu === "System Settings"
                  ? "bg-[#4B5F9B] text-white shadow-xs font-semibold"
                  : "text-white/80 hover:bg-[#253258] hover:text-white"
              }`}
            >
              <div className="flex items-center gap-3">
                <Settings className="w-4.5 h-4.5 shrink-0" />
                <span>System Settings</span>
              </div>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                  activeMenu === "System Settings"
                    ? "bg-white/20 text-white"
                    : "bg-[#253258] text-[#8299D6]"
                }`}
              >
                Users
              </span>
            </button>
          </nav>
        </div>

        {/* Bottom Super Admin Profile & Segregated Back to App Link */}
        <div className="pt-3 border-t border-[#2D3A60] space-y-2">
          {/* Admin Identity */}
          <div className="flex items-center gap-2.5 px-1 py-1">
            <div className="w-8 h-8 rounded-full bg-[#4B5F9B] text-white font-bold text-xs flex items-center justify-center shrink-0">
              S
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate">Super Admin</div>
              <div className="text-[10.5px] text-white/60 truncate">superadmin@happytraveler.com</div>
            </div>
          </div>

          {/* Strictly separate Back to User App Link */}
          <Link
            href="/"
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl border border-[#2D3A60] hover:bg-[#253258] text-white/80 text-xs font-medium transition-colors"
          >
            <LogOut className="w-3.5 h-3.5 text-[#8299D6] rotate-180" />
            <span>Back to User App</span>
          </Link>
        </div>
      </aside>

      {/* 2. MAIN ADMIN CONTENT AREA */}
      <main className="flex-1 flex flex-col min-w-0 overflow-y-auto bg-[#ECF1F9]">
        {/* Top Header Bar */}
        <header className="bg-[#ECF1F9]/90 backdrop-blur-md border-b border-[#d4deec] px-8 py-3.5 flex items-center justify-between gap-4 sticky top-0 z-30 shadow-2xs">
          {/* Search Bar */}
          <div className="relative w-96">
            <Search className="w-4 h-4 text-[#4B5F9B]/50 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search reports, hotels, users..."
              className="w-full pl-9.5 pr-4 py-2 bg-white border border-[#d4deec] rounded-xl text-xs sm:text-sm text-[#4B5F9B] placeholder-[#4B5F9B]/50 outline-none focus:border-[#4B5F9B] focus:bg-white transition-all shadow-2xs"
            />
          </div>

          {/* Right Profile & Alert Section */}
          <div className="flex items-center gap-4">
            {/* Notification Bell with red alert dot */}
            <button
              onClick={() => showToast("Admin Alert: 3 new hotel partners submitted verification proofs")}
              className="relative p-2 rounded-xl text-[#4B5F9B] hover:bg-[#F5F3EF] transition-colors"
              aria-label="Admin notifications"
            >
              <Bell className="w-5 h-5" />
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-red-500" />
            </button>

            {/* Super Admin User Dropdown */}
            <div className="flex items-center gap-2 pl-2 border-l border-[#d4deec]">
              <div className="w-8.5 h-8.5 rounded-full bg-[#4B5F9B]/15 text-[#4B5F9B] font-bold text-xs flex items-center justify-center">
                S
              </div>
              <span className="text-xs sm:text-sm font-semibold text-[#4B5F9B]">
                Super Admin
              </span>
              <ChevronDown className="w-4 h-4 text-[#4B5F9B]/60" />
            </div>
          </div>
        </header>

        {/* Dynamic Admin View: strictly rendering based on the 5 options */}
        <div className="p-6 sm:p-8 space-y-6 max-w-[1600px] w-full">
          {activeMenu === "Dashboard" && (
            <AdminDashboardView
              onNavigateToHotels={() => setActiveMenu("Hotels")}
              onNavigateToUsers={() => setActiveMenu("System Settings")}
              onNavigateToUpload={() => setActiveMenu("Data Upload")}
              onAddNewHotel={() => setIsAddHotelModalOpen(true)}
              onAddNewUser={() => setActiveMenu("System Settings")}
              onShowToast={showToast}
            />
          )}

          {activeMenu === "Hotels" && (
            <AdminHotelsView
              onAddNewHotel={() => setIsAddHotelModalOpen(true)}
              onUploadCsv={() => setIsCsvModalOpen(true)}
              onEditHotel={(hotel) => {
                showToast(`Opening editor for ${hotel.name}`);
                setIsAddHotelModalOpen(true);
              }}
              onViewHotel={(hotel) => {
                showToast(`Viewing live public listing for ${hotel.name}`);
              }}
            />
          )}

          {activeMenu === "Reports" && (
            <AdminReportsView onShowToast={showToast} />
          )}

          {activeMenu === "Data Upload" && (
            <AdminDataUploadView onShowToast={showToast} />
          )}

          {activeMenu === "System Settings" && (
            <AdminSystemSettingsView
              onShowToast={showToast}
              defaultSubTab="users"
            />
          )}
        </div>
      </main>

      {/* CSV UPLOAD MODAL */}
      {isCsvModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-gray-100 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2 text-gray-900 font-bold text-base">
                <FileUp className="w-5 h-5 text-[#4B5F9B]" />
                <span>Bulk Upload Hotel Inventory (CSV)</span>
              </div>
              <button
                onClick={() => setIsCsvModalOpen(false)}
                className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 border-2 border-dashed border-[#d4deec] rounded-2xl p-6 text-center bg-[#ECF1F9]/50">
              <UploadCloud className="w-10 h-10 text-[#4B5F9B] mx-auto" />
              <p className="font-semibold text-xs text-gray-800 mt-2">
                Drag and drop your hotel CSV file here, or click to browse
              </p>
              <p className="text-[11px] text-gray-500 mt-1">
                Supports .csv files in the official 19-column HappyTraveler format (room setups, kids club, kitchen, laundry, shuttles).
              </p>
              <div className="mt-2 text-[11px]">
                <a
                  href="/sample-data/HappyTraveler_Family_Hotels_Template.csv"
                  download="HappyTraveler_Family_Hotels_Template.csv"
                  className="text-[#4B5F9B] hover:underline font-semibold"
                >
                  ↓ Download Official Sample CSV Template
                </a>
              </div>
              <input
                type="file"
                accept=".csv"
                className="hidden"
                id="admin-csv-file-modal"
                onChange={(e) => {
                  if (e.target.files && e.target.files[0]) {
                    setCsvFile(e.target.files[0]);
                  }
                }}
              />
              <label
                htmlFor="admin-csv-file-modal"
                className="mt-3 inline-block bg-[#4B5F9B] text-white text-xs font-semibold px-4 py-2 rounded-xl cursor-pointer hover:bg-[#3d4e80] transition-colors"
              >
                {csvFile ? `Selected: ${csvFile.name}` : "Select File"}
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2.5">
              <button
                onClick={() => {
                  setIsCsvModalOpen(false);
                  setCsvFile(null);
                }}
                className="px-4 py-2 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                disabled={!csvFile}
                onClick={async () => {
                  if (!csvFile) return;
                  const reader = new FileReader();
                  reader.onload = async (event) => {
                    try {
                      const csvText = event.target?.result as string;
                      const res = await fetch("/api/admin/data", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          action: "upload_csv",
                          fileName: csvFile.name,
                          csvContent: csvText,
                        }),
                      });
                      const json = await res.json();
                      setIsCsvModalOpen(false);
                      setCsvFile(null);
                      if (json.success) {
                        showToast(`Bulk import completed: ${json.count || 0} hotels synchronized with the RAG engine!`);
                      } else {
                        showToast(json.error || "Failed to process CSV import.");
                      }
                    } catch (err: any) {
                      showToast(err.message || "Failed to process CSV import.");
                    }
                  };
                  reader.readAsText(csvFile);
                }}
                className="px-4.5 py-2 bg-[#4B5F9B] disabled:opacity-50 text-white rounded-xl text-xs font-semibold hover:bg-[#3d4e80] transition-colors"
              >
                Process CSV Import
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADD NEW HOTEL MODAL */}
      {isAddHotelModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-gray-100 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2 text-gray-900 font-bold text-base">
                <Building2 className="w-5 h-5 text-[#4B5F9B]" />
                <span>Add New Family Hotel Listing</span>
              </div>
              <button
                onClick={() => setIsAddHotelModalOpen(false)}
                className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="font-semibold text-gray-700 block mb-1">Hotel Property Name *</label>
                <input
                  type="text"
                  placeholder="e.g. Disney's Polynesian Village Resort"
                  value={newHotelForm.name}
                  onChange={(e) => setNewHotelForm({ ...newHotelForm, name: e.target.value })}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#4B5F9B]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Location / City</label>
                  <input
                    type="text"
                    placeholder="Orlando, FL"
                    value={newHotelForm.destination}
                    onChange={(e) => setNewHotelForm({ ...newHotelForm, destination: e.target.value })}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#4B5F9B]"
                  />
                </div>
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Starting Rate / Night ($)</label>
                  <input
                    type="number"
                    placeholder="320"
                    value={newHotelForm.startingPrice}
                    onChange={(e) => setNewHotelForm({ ...newHotelForm, startingPrice: e.target.value })}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#4B5F9B]"
                  />
                </div>
              </div>
              <div>
                <label className="font-semibold text-gray-700 block mb-1">Kids Club Ages</label>
                <input
                  type="text"
                  placeholder="Ages 4–12 (CPR Certified)"
                  value={newHotelForm.kidsClub}
                  onChange={(e) => setNewHotelForm({ ...newHotelForm, kidsClub: e.target.value })}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#4B5F9B]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Infant Care Status</label>
                  <select
                    value={newHotelForm.infantCare}
                    onChange={(e) => setNewHotelForm({ ...newHotelForm, infantCare: e.target.value })}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#4B5F9B]"
                  >
                    <option value="Available (Certified Nanny)">Available (Certified Nanny)</option>
                    <option value="Available upon request">Available upon request</option>
                    <option value="In-room Babysitting">In-room Babysitting</option>
                    <option value="Not Available">Not Available</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Connecting Rooms</label>
                  <select
                    value={newHotelForm.connectingRooms}
                    onChange={(e) => setNewHotelForm({ ...newHotelForm, connectingRooms: e.target.value })}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#4B5F9B]"
                  >
                    <option value="Guaranteed at booking">Guaranteed at booking</option>
                    <option value="Available">Available</option>
                    <option value="On request">On request</option>
                    <option value="Not Available">Not Available</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2.5">
              <button
                onClick={() => setIsAddHotelModalOpen(false)}
                className="px-4 py-2 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                disabled={!newHotelForm.name.trim()}
                onClick={async () => {
                  try {
                    const res = await fetch("/api/admin/data", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        action: "add_hotel",
                        hotel: {
                          name: newHotelForm.name.trim(),
                          destination: newHotelForm.destination || "Orlando, FL",
                          starting_price: Number(newHotelForm.startingPrice) || 250,
                          kids_club_age_range: newHotelForm.kidsClub || "Ages 4–12",
                          infant_care_status: newHotelForm.infantCare,
                          connecting_rooms_status: newHotelForm.connectingRooms,
                          category: "Resort",
                          rating: 4.8,
                          amenities: ["Pool", "Kids Club", "Family Suites"],
                        },
                      }),
                    });
                    const json = await res.json();
                    setIsAddHotelModalOpen(false);
                    if (json.success) {
                      showToast(`Hotel "${newHotelForm.name}" synchronized with RAG decision engine!`);
                      setNewHotelForm({
                        name: "",
                        destination: "Orlando, FL",
                        startingPrice: "320",
                        kidsClub: "Ages 4–12",
                        infantCare: "Available (Certified Nanny)",
                        connectingRooms: "Guaranteed at booking",
                      });
                    } else {
                      showToast(json.error || "Failed to add hotel.");
                    }
                  } catch (err: any) {
                    showToast(err.message || "Failed to add hotel.");
                  }
                }}
                className="px-4.5 py-2 bg-[#4B5F9B] disabled:opacity-50 text-white rounded-xl text-xs font-semibold hover:bg-[#3d4e80] transition-colors"
              >
                Save Hotel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
