"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { HappyTravelerLogo } from "@/components/HappyTravelerIcons";
import { AdminHotelsView } from "@/components/AdminHotelsView";
import { AdminResearchView } from "@/components/AdminResearchView";
import { AdminReviewsView } from "@/components/AdminReviewsView";
import { AdminDashboardView } from "@/components/AdminDashboardView";
import { AdminReportsView } from "@/components/AdminReportsView";
import { AdminIntelligenceView } from "@/components/AdminIntelligenceView";
import { AdminOperationsView } from "@/components/AdminOperationsView";
import { AdminDataUploadView } from "@/components/AdminDataUploadView";
import { AdminSystemSettingsView } from "@/components/AdminSystemSettingsView";
import { ProductionToast } from "@/components/ProductionToast";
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
  Sparkles,
  Activity,
  ExternalLink,
  AlertTriangle,
  ClipboardCheck,
  Star,
} from "lucide-react";

export type AdminMenuOption =
  | "Dashboard"
  | "Hotels"
  | "Research"
  | "Reviews"
  | "Reports"
  | "Intelligence"
  | "Operations"
  | "Data Upload"
  | "System Settings";

const VALID_ADMIN_MENUS: AdminMenuOption[] = [
  "Dashboard",
  "Hotels",
  "Research",
  "Reviews",
  "Reports",
  "Intelligence",
  "Operations",
  "Data Upload",
  "System Settings",
];

export default function AdminPortalPage() {
  const [activeMenu, setActiveMenu] = useState<AdminMenuOption>("Dashboard");
  const [adminEmail, setAdminEmail] = useState<string>("info@salesoxe.com");
  const [searchQuery, setSearchQuery] = useState("");
  const [isCsvModalOpen, setIsCsvModalOpen] = useState(false);
  const [isAddHotelModalOpen, setIsAddHotelModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Restore and synchronize active tab across page refreshes
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get("tab");
      if (tabParam) {
        const matched = VALID_ADMIN_MENUS.find(
          (m) =>
            m.toLowerCase().replace(/\s+/g, "-") === tabParam.toLowerCase() ||
            m.toLowerCase() === tabParam.toLowerCase()
        );
        if (matched) {
          setActiveMenu(matched);
          localStorage.setItem("happytraveler_admin_active_tab", matched);
          return;
        }
      }

      const savedTab = localStorage.getItem("happytraveler_admin_active_tab") as AdminMenuOption | null;
      if (savedTab && VALID_ADMIN_MENUS.includes(savedTab)) {
        setActiveMenu(savedTab);
      } else {
        setActiveMenu("Dashboard");
      }
    } catch (e) {}
  }, []);

  const handleSelectMenu = (menu: AdminMenuOption) => {
    setActiveMenu(menu);
    try {
      localStorage.setItem("happytraveler_admin_active_tab", menu);
      const url = new URL(window.location.href);
      url.searchParams.set("tab", menu.toLowerCase().replace(/\s+/g, "-"));
      window.history.replaceState(null, "", url.toString());
    } catch (e) {}
  };

  useEffect(() => {
    try {
      const stored = localStorage.getItem("admin_user_email");
      if (stored) {
        setAdminEmail(stored);
      } else {
        const supabase = createClient();
        supabase.auth.getUser().then(({ data: { user } }) => {
          if (user?.email) {
            setAdminEmail(user.email);
            localStorage.setItem("admin_user_email", user.email);
          }
        }).catch(() => {});
      }
    } catch (e) {}
  }, []);

  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [adminCustomFields, setAdminCustomFields] = useState<any[]>([]);
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, any>>({});
  const [duplicateMatchState, setDuplicateMatchState] = useState<{
    isOpen: boolean;
    result: any;
    payload: any;
  }>({
    isOpen: false,
    result: null,
    payload: null,
  });

  const [newHotelForm, setNewHotelForm] = useState({
    name: "",
    destination: "Orlando, FL",
    startingPrice: "",
    kidsClub: "Ages 4–12",
    infantCare: "Available (Certified Nanny)",
    connectingRooms: "Guaranteed at booking",
    phone: "",
    website: "",
    googlePlaceId: "",
  });

  useEffect(() => {
    fetch("/api/admin/data?view=custom_fields", {
      headers: {
        "x-admin-auth": "authenticated_super_admin",
        Authorization: "Bearer authenticated_super_admin",
      },
    })
      .then(res => res.json())
      .then(json => {
        if (json.success && Array.isArray(json.customFields)) {
          setAdminCustomFields(json.customFields.filter((f: any) => f.isActive));
        }
      })
      .catch(() => {});
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
  };

  const handleAdminLogout = async () => {
    try {
      await fetch('/api/admin/auth', { method: 'DELETE' });
      localStorage.removeItem('admin_user_email');
      localStorage.removeItem('happytraveler_admin_active_tab');
      const supabase = createClient();
      await supabase.auth.signOut();
    } catch (e) {
      console.warn('Logout error', e);
    } finally {
      window.location.href = '/admin/login';
    }
  };

  return (
    <div className="flex min-h-screen w-screen overflow-x-hidden bg-[#ECF1F9] text-gray-900 font-sans">
      {/* Industry-Grade Animated Toast Notification */}
      <ProductionToast
        message={toastMessage}
        onClose={() => setToastMessage(null)}
        duration={3500}
      />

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
              onClick={() => handleSelectMenu("Dashboard")}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-left text-[13px] font-medium transition-all ${
                activeMenu === "Dashboard"
                  ? "bg-[#4B5F9B] text-white shadow-xs font-semibold"
                  : "text-white/80 hover:bg-[#253258] hover:text-white"
              }`}
            >
              <LayoutDashboard className="w-4.5 h-4.5 shrink-0" />
              <span>Dashboard</span>
            </button>

            {/* 2. Hotels */}
            <button
              onClick={() => handleSelectMenu("Hotels")}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-left text-[13px] font-medium transition-all ${
                activeMenu === "Hotels"
                  ? "bg-[#4B5F9B] text-white shadow-xs font-semibold"
                  : "text-white/80 hover:bg-[#253258] hover:text-white"
              }`}
            >
              <Building2 className="w-4.5 h-4.5 shrink-0" />
              <span>Hotels</span>
            </button>

            {/* Phase 4 Research & Verification */}
            <button
              onClick={() => handleSelectMenu("Research")}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-left text-[13px] font-medium transition-all ${
                activeMenu === "Research"
                  ? "bg-[#4B5F9B] text-white shadow-xs font-semibold"
                  : "text-white/80 hover:bg-[#253258] hover:text-white"
              }`}
            >
              <ClipboardCheck className="w-4.5 h-4.5 shrink-0" />
              <span>Research & Verification</span>
            </button>

            {/* Traveler Reviews Moderation */}
            <button
              onClick={() => handleSelectMenu("Reviews")}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-left text-[13px] font-medium transition-all ${
                activeMenu === "Reviews"
                  ? "bg-[#4B5F9B] text-white shadow-xs font-semibold"
                  : "text-white/80 hover:bg-[#253258] hover:text-white"
              }`}
            >
              <Star className="w-4.5 h-4.5 shrink-0" />
              <span>Reviews</span>
            </button>

            {/* 3. Reports & Analytics */}
            <button
              onClick={() => handleSelectMenu("Reports")}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-left text-[13px] font-medium transition-all ${
                activeMenu === "Reports"
                  ? "bg-[#4B5F9B] text-white shadow-xs font-semibold"
                  : "text-white/80 hover:bg-[#253258] hover:text-white"
              }`}
            >
              <BarChart3 className="w-4.5 h-4.5 shrink-0" />
              <span>Reports &amp; Analytics</span>
            </button>

            {/* 4. Product Intelligence & Improvement (Phase 9) */}
            <button
              onClick={() => handleSelectMenu("Intelligence")}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-left text-[13px] font-medium transition-all ${
                activeMenu === "Intelligence"
                  ? "bg-[#4B5F9B] text-white shadow-xs font-semibold"
                  : "text-white/80 hover:bg-[#253258] hover:text-white"
              }`}
            >
              <Sparkles className="w-4.5 h-4.5 shrink-0" />
              <span>Product Intelligence</span>
            </button>

            {/* 5. Post-Launch Operations (Phase 11) */}
            <button
              onClick={() => handleSelectMenu("Operations")}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-left text-[13px] font-medium transition-all ${
                activeMenu === "Operations"
                  ? "bg-[#4B5F9B] text-white shadow-xs font-semibold"
                  : "text-white/80 hover:bg-[#253258] hover:text-white"
              }`}
            >
              <Activity className="w-4.5 h-4.5 shrink-0" />
              <span>Operations &amp; SRE</span>
            </button>

            {/* 4. Data Upload (CSV) */}
            <button
              onClick={() => handleSelectMenu("Data Upload")}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-left text-[13px] font-medium transition-all ${
                activeMenu === "Data Upload"
                  ? "bg-[#4B5F9B] text-white shadow-xs font-semibold"
                  : "text-white/80 hover:bg-[#253258] hover:text-white"
              }`}
            >
              <UploadCloud className="w-4.5 h-4.5 shrink-0" />
              <span>Data Upload (CSV)</span>
            </button>

            {/* 5. System Settings */}
            <button
              onClick={() => handleSelectMenu("System Settings")}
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
              <span className="text-[10px] bg-[#ECF1F9] text-[#4B5F9B] px-2 py-0.5 rounded-full font-bold">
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
              {adminEmail ? adminEmail.charAt(0).toUpperCase() : "S"}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate">Super Admin</div>
              <div className="text-[10.5px] text-white/60 truncate">{adminEmail}</div>
            </div>
          </div>

          {/* Bottom Action Controls */}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <Link
              href="/"
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border border-[#2D3A60] hover:bg-[#253258] text-white/80 text-[11px] font-medium transition-colors"
              title="Open Family Travel App"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[#8299D6]" />
              <span>User App</span>
            </Link>

            <button
              onClick={handleAdminLogout}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-red-300 hover:text-red-200 text-[11px] font-medium transition-all active:scale-[0.98] cursor-pointer"
              title="Terminate Admin Session"
            >
              <LogOut className="w-3.5 h-3.5 text-red-400" />
              <span>Log Out</span>
            </button>
          </div>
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
              className="w-full pl-11 pr-4 py-2 bg-white border border-[#d4deec] rounded-xl text-xs sm:text-sm text-[#4B5F9B] placeholder-[#4B5F9B]/50 outline-none focus:border-[#4B5F9B] focus:bg-white transition-all shadow-2xs"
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
              onNavigateToHotels={() => handleSelectMenu("Hotels")}
              onNavigateToUsers={() => handleSelectMenu("System Settings")}
              onNavigateToUpload={() => handleSelectMenu("Data Upload")}
              onAddNewHotel={() => setIsAddHotelModalOpen(true)}
              onAddNewUser={() => handleSelectMenu("System Settings")}
              onShowToast={showToast}
            />
          )}

          {activeMenu === "Hotels" && (
            <AdminHotelsView
              onAddNewHotel={() => setIsAddHotelModalOpen(true)}
              onUploadCsv={() => setIsCsvModalOpen(true)}
              onShowToast={showToast}
            />
          )}

          {activeMenu === "Research" && (
            <AdminResearchView onShowToast={showToast} />
          )}

          {activeMenu === "Reviews" && (
            <AdminReviewsView onShowToast={showToast} />
          )}

          {activeMenu === "Reports" && (
            <AdminReportsView onShowToast={showToast} />
          )}

          {activeMenu === "Intelligence" && (
            <AdminIntelligenceView onShowToast={showToast} />
          )}

          {activeMenu === "Operations" && (
            <AdminOperationsView onShowToast={showToast} />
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
              {csvFile ? (
                <div className="mt-4 inline-flex items-center gap-2.5 px-4 py-2 rounded-xl bg-blue-50 border border-blue-200/80 text-[#4B5F9B] text-xs font-medium max-w-sm mx-auto shadow-2xs">
                  <FileUp className="w-4 h-4 shrink-0 text-[#4B5F9B]" />
                  <span className="truncate font-semibold text-gray-800">{csvFile.name}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      setCsvFile(null);
                    }}
                    className="ml-1 text-gray-400 hover:text-red-500 p-0.5 rounded-full transition-colors"
                    title="Remove selected file"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <label
                  htmlFor="admin-csv-file-modal"
                  className="mt-3.5 inline-flex items-center gap-2 bg-[#4B5F9B] hover:bg-[#3d4e80] text-white text-xs font-semibold px-6 py-2.5 rounded-xl cursor-pointer shadow-xs hover:shadow transition-all active:scale-[0.98]"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  <span>Choose CSV File</span>
                </label>
              )}
            </div>

            <div className="mt-6 flex items-center justify-end gap-3 pt-3 border-t border-gray-100">
              <button
                onClick={() => {
                  setIsCsvModalOpen(false);
                  setCsvFile(null);
                }}
                className="inline-flex items-center justify-center px-5 py-2.5 bg-white border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 hover:bg-gray-50 shadow-2xs transition-all active:scale-[0.98] cursor-pointer"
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
                        headers: {
                          "Content-Type": "application/json",
                          "x-admin-auth": "authenticated_super_admin",
                          Authorization: "Bearer authenticated_super_admin",
                        },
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
                        try {
                          sessionStorage.removeItem("happytraveler_admin_hotels_cache");
                          window.dispatchEvent(new CustomEvent("happytraveler:refresh_hotels"));
                        } catch (e) {}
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
                className="inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-[#4B5F9B] hover:bg-[#3d4e80] disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs font-semibold shadow-xs hover:shadow transition-all active:scale-[0.98] whitespace-nowrap cursor-pointer"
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
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-gray-100 animate-in fade-in zoom-in-95 duration-200 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2 text-gray-900 font-bold text-base">
                <Building2 className="w-5 h-5 text-[#4B5F9B]" />
                <span>Add New Family Hotel Listing</span>
              </div>
              <button
                onClick={() => setIsAddHotelModalOpen(false)}
                className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3.5 text-xs">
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

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Phone Number</label>
                  <input
                    type="text"
                    placeholder="(407) 824-2000"
                    value={newHotelForm.phone}
                    onChange={(e) => setNewHotelForm({ ...newHotelForm, phone: e.target.value })}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs outline-none focus:border-[#4B5F9B]"
                  />
                </div>
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Official Website</label>
                  <input
                    type="url"
                    placeholder="https://disneyworld.disney.go.com"
                    value={newHotelForm.website}
                    onChange={(e) => setNewHotelForm({ ...newHotelForm, website: e.target.value })}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs outline-none focus:border-[#4B5F9B]"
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

              {/* DYNAMIC CUSTOM FIELDS SECTION */}
              {adminCustomFields.length > 0 && (
                <div className="pt-3 border-t border-gray-100">
                  <div className="text-[11px] font-bold text-gray-600 uppercase tracking-wider mb-2">
                    Dynamic Custom Attributes
                  </div>
                  <div className="space-y-3">
                    {adminCustomFields.map((cf) => (
                      <div key={cf.key}>
                        <label className="font-semibold text-gray-700 block mb-1">
                          {cf.displayName} {cf.isRequired && <span className="text-red-500">*</span>}
                        </label>
                        {cf.fieldType === "DROPDOWN" && cf.options && cf.options.length > 0 ? (
                          <select
                            value={customFieldValues[cf.key] || ""}
                            onChange={(e) =>
                              setCustomFieldValues({ ...customFieldValues, [cf.key]: e.target.value })
                            }
                            className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs outline-none focus:border-[#4B5F9B]"
                          >
                            <option value="">-- Select option --</option>
                            {cf.options.map((opt: string, i: number) => (
                              <option key={i} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : cf.fieldType === "BOOLEAN" ? (
                          <label className="flex items-center gap-2 cursor-pointer mt-1">
                            <input
                              type="checkbox"
                              checked={Boolean(customFieldValues[cf.key])}
                              onChange={(e) =>
                                setCustomFieldValues({ ...customFieldValues, [cf.key]: e.target.checked })
                              }
                              className="rounded border-gray-300 text-[#4B5F9B] focus:ring-[#4B5F9B] w-4 h-4"
                            />
                            <span className="text-gray-700 text-xs">Enabled</span>
                          </label>
                        ) : (
                          <input
                            type={cf.fieldType === "NUMBER" ? "number" : "text"}
                            placeholder={cf.placeholder || `Enter ${cf.displayName}`}
                            value={customFieldValues[cf.key] || ""}
                            onChange={(e) =>
                              setCustomFieldValues({ ...customFieldValues, [cf.key]: e.target.value })
                            }
                            className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs outline-none focus:border-[#4B5F9B]"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="mt-6 flex items-center justify-end gap-3 pt-3 border-t border-gray-100">
              <button
                onClick={() => setIsAddHotelModalOpen(false)}
                className="inline-flex items-center justify-center px-5 py-2.5 bg-white border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 hover:bg-gray-50 shadow-2xs transition-all active:scale-[0.98] cursor-pointer"
              >
                Cancel
              </button>
              <button
                disabled={!newHotelForm.name.trim()}
                onClick={async () => {
                  try {
                    const hotelPayload = {
                      name: newHotelForm.name.trim(),
                      destination: newHotelForm.destination || "Orlando, FL",
                      starting_price:
                        newHotelForm.startingPrice.trim() !== "" &&
                        !isNaN(Number(newHotelForm.startingPrice)) &&
                        Number(newHotelForm.startingPrice) > 0
                          ? Number(newHotelForm.startingPrice)
                          : null,
                      kids_club_age_range: newHotelForm.kidsClub || "Ages 4–12",
                      infant_care_status: newHotelForm.infantCare,
                      connecting_rooms_status: newHotelForm.connectingRooms,
                      phone: newHotelForm.phone.trim() || undefined,
                      website: newHotelForm.website.trim() || undefined,
                      googlePlaceId: newHotelForm.googlePlaceId.trim() || undefined,
                      customFields: customFieldValues,
                      category: "Resort",
                      rating: null,
                      amenities: ["Pool", "Kids Club", "Family Suites"],
                    };

                    const res = await fetch("/api/admin/data", {
                      method: "POST",
                      headers: {
                        "Content-Type": "application/json",
                        "x-admin-auth": "authenticated_super_admin",
                        Authorization: "Bearer authenticated_super_admin",
                      },
                      body: JSON.stringify({
                        action: "add_hotel",
                        hotel: hotelPayload,
                      }),
                    });

                    const json = await res.json();

                    // Duplicate detection intercepted!
                    if (res.status === 409 && (json.duplicateDetected || json.possibleDuplicateDetected)) {
                      setDuplicateMatchState({
                        isOpen: true,
                        result: json.matchResult,
                        payload: hotelPayload,
                      });
                      return;
                    }

                    setIsAddHotelModalOpen(false);
                    if (json.success) {
                      try {
                        sessionStorage.removeItem("happytraveler_admin_hotels_cache");
                        window.dispatchEvent(new CustomEvent("happytraveler:refresh_hotels"));
                      } catch (e) {}
                      showToast(`Hotel "${newHotelForm.name}" synchronized with RAG decision engine!`);
                      setNewHotelForm({
                        name: "",
                        destination: "Orlando, FL",
                        startingPrice: "",
                        kidsClub: "Ages 4–12",
                        infantCare: "Available (Certified Nanny)",
                        connectingRooms: "Guaranteed at booking",
                        phone: "",
                        website: "",
                        googlePlaceId: "",
                      });
                      setCustomFieldValues({});
                    } else {
                      showToast(json.error || "Failed to add hotel.");
                    }
                  } catch (err: any) {
                    showToast(err.message || "Failed to add hotel.");
                  }
                }}
                className="inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-[#4B5F9B] hover:bg-[#3d4e80] disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs font-semibold shadow-xs hover:shadow transition-all active:scale-[0.98] whitespace-nowrap cursor-pointer"
              >
                Save Hotel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DUPLICATE DETECTION RESOLUTION MODAL */}
      {duplicateMatchState.isOpen && duplicateMatchState.result && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-gray-100">
            <div className="flex items-center gap-2.5 pb-3 border-b border-gray-100 text-amber-700">
              <AlertTriangle className="w-6 h-6 shrink-0 text-amber-600" />
              <div>
                <h3 className="font-bold text-base text-gray-900">
                  Duplicate Hotel Match Detected
                </h3>
                <p className="text-xs text-gray-500">
                  Confidence: {duplicateMatchState.result.confidenceScore}% (
                  {duplicateMatchState.result.confidence})
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-3 text-xs text-gray-700">
              <div className="bg-amber-50/70 border border-amber-200/70 rounded-xl p-3">
                <div className="font-semibold text-gray-900">
                  Matches Existing Record:
                </div>
                <div className="text-sm font-bold text-[#4B5F9B] mt-0.5">
                  {duplicateMatchState.result.matchedHotelName}
                </div>
                <div className="text-[11px] text-gray-500 font-mono mt-0.5">
                  ID: {duplicateMatchState.result.matchedHotelId}
                </div>
              </div>

              <div>
                <div className="font-semibold text-gray-800 mb-1">Match Reasons:</div>
                <ul className="list-disc pl-4 space-y-1 text-gray-600">
                  {duplicateMatchState.result.matchReasons.map((r: string, idx: number) => (
                    <li key={idx}>{r}</li>
                  ))}
                </ul>
              </div>

              {duplicateMatchState.result.enrichableFields &&
                duplicateMatchState.result.enrichableFields.length > 0 && (
                  <div className="bg-blue-50/70 border border-blue-200/70 rounded-xl p-3">
                    <div className="font-semibold text-blue-900">
                      Genuinely New Information Found (
                      {duplicateMatchState.result.enrichableFields.length} attributes):
                    </div>
                    <div className="text-[11px] text-blue-800 mt-1">
                      {duplicateMatchState.result.enrichableFields
                        .map((f: any) => f.field)
                        .join(", ")}
                    </div>
                  </div>
                )}
            </div>

            <div className="mt-6 flex flex-col sm:flex-row items-center justify-end gap-2.5 pt-3 border-t border-gray-100">
              <button
                onClick={() => setDuplicateMatchState({ isOpen: false, result: null, payload: null })}
                className="w-full sm:w-auto px-4 py-2 border border-gray-200 rounded-xl font-semibold text-gray-700 hover:bg-gray-50 text-xs cursor-pointer"
              >
                Cancel / Edit
              </button>

              {duplicateMatchState.result.enrichableFields &&
                duplicateMatchState.result.enrichableFields.length > 0 && (
                  <button
                    onClick={async () => {
                      try {
                        const res = await fetch("/api/admin/data", {
                          method: "POST",
                          headers: {
                            "Content-Type": "application/json",
                            "x-admin-auth": "authenticated_super_admin",
                            Authorization: "Bearer authenticated_super_admin",
                          },
                          body: JSON.stringify({
                            action: "enrich_hotel",
                            hotelId: duplicateMatchState.result.matchedHotelId,
                            enrichments: duplicateMatchState.result.enrichableFields,
                            reason: "Admin manual registration smart enrichment",
                          }),
                        });
                        const json = await res.json();
                        setDuplicateMatchState({ isOpen: false, result: null, payload: null });
                        setIsAddHotelModalOpen(false);
                        if (json.success) {
                          showToast(`Existing hotel "${duplicateMatchState.result.matchedHotelName}" enriched with new verified data!`);
                        }
                      } catch (e: any) {
                        showToast(e.message || "Enrichment failed");
                      }
                    }}
                    className="w-full sm:w-auto px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-semibold text-xs cursor-pointer shadow-xs"
                  >
                    Enrich Existing Hotel
                  </button>
                )}

              <button
                onClick={async () => {
                  try {
                    const res = await fetch("/api/admin/data", {
                      method: "POST",
                      headers: {
                        "Content-Type": "application/json",
                        "x-admin-auth": "authenticated_super_admin",
                        Authorization: "Bearer authenticated_super_admin",
                      },
                      body: JSON.stringify({
                        action: "add_hotel",
                        hotel: duplicateMatchState.payload,
                        force: true, // Bypass duplicate check with explicit admin decision
                      }),
                    });
                    const json = await res.json();
                    setDuplicateMatchState({ isOpen: false, result: null, payload: null });
                    setIsAddHotelModalOpen(false);
                    if (json.success) {
                      showToast(`Hotel created as separate record: "${duplicateMatchState.payload.name}"`);
                    }
                  } catch (e: any) {
                    showToast(e.message || "Creation failed");
                  }
                }}
                className="w-full sm:w-auto px-4 py-2 bg-gray-800 hover:bg-black text-white rounded-xl font-semibold text-xs cursor-pointer shadow-xs"
              >
                Create As Separate Record Anyway
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
