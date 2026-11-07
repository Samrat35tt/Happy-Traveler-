"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  Bed,
  MapPin,
  Sparkles,
  Image as ImageIcon,
  LayoutGrid,
  UploadCloud,
  CheckCircle2,
  AlertTriangle,
  X,
  FileSpreadsheet,
  Download,
  Eye,
  MoreHorizontal,
  Upload,
  RefreshCw,
  ArrowRight,
  Check,
  HelpCircle,
} from "lucide-react";
import { parseFullCsv } from "@/lib/engine/csv-parser";

interface AdminDataUploadViewProps {
  onShowToast: (msg: string) => void;
}

interface UploadBatch {
  id: string;
  file_name: string;
  file_type?: string;
  records_count?: number;
  success_count?: number;
  error_count?: number;
  status: string;
  created_at: string;
}

interface ColumnPreview {
  rawHeader: string;
  sampleValue: string;
  mappedField: string;
}

interface PendingFileImport {
  file: File;
  name: string;
  csvText: string;
  rawHeaders: string[];
  sampleRow: string[];
  totalRows: number;
}

export const PLATFORM_FIELDS = [
  { key: "name", label: "Hotel Name * (Primary Identifier)", required: true },
  { key: "category", label: "Category (Resort, Villa, Hotel, Boutique)" },
  { key: "destination", label: "Destination (City, State)" },
  { key: "location", label: "Address / Property Location" },
  { key: "best_for", label: "Happy's Best For (Target Family Audience)" },
  { key: "room_setup", label: "Family Capacity / Room Setup (Bedding & Sleeps)" },
  { key: "connecting_rooms_status", label: "Connecting Rooms Policy (Guaranteed / Request)" },
  { key: "kitchen_type", label: "Kitchen Amenities (Full / Kitchenette / None)" },
  { key: "laundry_type", label: "Laundry Facilities (In-Unit / Shared / None)" },
  { key: "kids_club_age_range", label: "Kids Club & Age Eligibility (e.g. 4–12)" },
  { key: "teen_activities", label: "Teen Activities (Arcades, Slides, Sports)" },
  { key: "baby_gear", label: "Baby Gear & Childcare (Cribs, High Chairs, Nanny)" },
  { key: "pool_features", label: "Pools & Water Features (Lazy River, Waterpark)" },
  { key: "accessibility", label: "ADA & Accessibility (Roll-in, Hoists)" },
  { key: "shuttle_transportation", label: "Theme Park Shuttle / Transit" },
  { key: "airport_transportation", label: "Airport & Car Seat Transit" },
  { key: "dining_allergy_info", label: "Dining & Allergy Accommodations" },
  { key: "must_confirm_checklist", label: "Must Confirm Before Booking Checklist" },
  { key: "official_source_url", label: "Primary Official Source URL" },
  { key: "additional_source_url", label: "Additional Source URL" },
  { key: "last_verified_at", label: "Last Verified Date" },
  { key: "starting_price", label: "Nightly Starting Rate / Price" },
  { key: "rating", label: "Rating (1.0 to 5.0)" },
];

function autoMatchHeader(header: string): string {
  const h = header.toLowerCase().replace(/["'\s_\/-]/g, "");
  if (/hotel|property|title|resortname|name/i.test(h)) return "name";
  if (/happytravelercategory|category|type/i.test(h)) return "category";
  if (/happysbestfor|bestfor|audience/i.test(h)) return "best_for";
  if (/familycapacity|roomsetup|capacity|bedrooms/i.test(h)) return "room_setup";
  if (/connectingrooms|connecting/i.test(h)) return "connecting_rooms_status";
  if (/kitchen|cooking/i.test(h)) return "kitchen_type";
  if (/laundry|washer|dryer/i.test(h)) return "laundry_type";
  if (/kidsclub|childrenclub|ages/i.test(h)) return "kids_club_age_range";
  if (/teenactivities|teen|arcade/i.test(h)) return "teen_activities";
  if (/babygear|childcare|infant|babysit|crib/i.test(h)) return "baby_gear";
  if (/pools|waterfeatures|pool|waterpark|splash/i.test(h)) return "pool_features";
  if (/accessibility|ada|wheelchair/i.test(h)) return "accessibility";
  if (/themeparktransportation|shuttle|skyliner|transportation|transit/i.test(h)) return "shuttle_transportation";
  if (/airport|carseat|transfer/i.test(h)) return "airport_transportation";
  if (/dining|allergy|allergies|food/i.test(h)) return "dining_allergy_info";
  if (/mustconfirm|checklist|verification/i.test(h)) return "must_confirm_checklist";
  if (/primaryofficialsource|officialsource|sourceurl|website|url/i.test(h)) return "official_source_url";
  if (/additional|secondary/i.test(h)) return "additional_source_url";
  if (/lastverified|verifieddate|date/i.test(h)) return "last_verified_at";
  if (/price|rate|nightly/i.test(h)) return "starting_price";
  if (/rating|stars|score/i.test(h)) return "rating";
  if (/destination|city|state/i.test(h)) return "destination";
  if (/address|location/i.test(h)) return "location";
  return "";
}

export function AdminDataUploadView({ onShowToast }: AdminDataUploadViewProps) {
  const [activeCategory] = useState<"Hotels">("Hotels");

  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadBatches, setUploadBatches] = useState<UploadBatch[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const cached = sessionStorage.getItem("happytraveler_admin_upload_cache");
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed.batches)) return parsed.batches;
        }
      } catch (e) {}
    }
    return [];
  });
  const [totalHotelsCount, setTotalHotelsCount] = useState<number>(() => {
    if (typeof window !== "undefined") {
      try {
        const cached = sessionStorage.getItem("happytraveler_admin_upload_cache");
        if (cached) {
          const parsed = JSON.parse(cached);
          if (typeof parsed.totalHotels === "number") return parsed.totalHotels;
        }
      } catch (e) {}
    }
    return 0;
  });
  const [isLoading, setIsLoading] = useState(() => {
    if (typeof window !== "undefined") {
      try {
        const cached = sessionStorage.getItem("happytraveler_admin_upload_cache");
        if (cached) return false;
      } catch (e) {}
    }
    return true;
  });

  // Batch Details Inspection Modal
  const [selectedBatch, setSelectedBatch] = useState<UploadBatch | null>(null);

  // Interactive Column Mapping Modal State
  const [pendingFile, setPendingFile] = useState<PendingFileImport | null>(null);
  const [columnMappings, setColumnMappings] = useState<Record<string, string>>({}); // sysField -> rawHeader
  const [isMappingModalOpen, setIsMappingModalOpen] = useState(false);

  // Fetch real data from Supabase via /api/admin/data
  const fetchLiveAdminData = useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await fetch("/api/admin/data", {
        headers: {
          "x-admin-auth": "authenticated_super_admin",
          Authorization: "Bearer authenticated_super_admin",
        },
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          const total = json.data.totalHotels || 0;
          const batches = Array.isArray(json.data.uploadBatches) ? json.data.uploadBatches : [];
          setTotalHotelsCount(total);
          setUploadBatches(batches);
          try {
            sessionStorage.setItem("happytraveler_admin_upload_cache", JSON.stringify({ totalHotels: total, batches }));
          } catch (e) {}
        }
      }
    } catch (err) {
      console.error("[AdminDataUploadView fetch error]:", err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchLiveAdminData();
  }, [fetchLiveAdminData]);

  // Derived real KPI statistics (Zero demo numbers)
  const totalBatches = uploadBatches.length;
  const successfullyAdded =
    uploadBatches.reduce((acc, b) => acc + (Number(b.success_count) || 0), 0) || totalHotelsCount;
  const updatedCount = uploadBatches.reduce(
    (acc, b) => acc + (b.status === "Updated" ? Number(b.records_count) || 0 : 0),
    0
  );
  const failedCount = uploadBatches.reduce(
    (acc, b) =>
      acc + (Number(b.error_count) || (b.status === "Failed" ? Number(b.records_count) || 0 : 0)),
    0
  );

  // Handle file inspection for mapping workflow
  const inspectCsvForMapping = (file: File) => {
    if (!file.name.toLowerCase().endsWith(".csv")) {
      onShowToast("Please select a valid .csv file.");
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const csvText = e.target?.result as string;
        const parsed = parseFullCsv(csvText);

        if (parsed.length < 2) {
          onShowToast("CSV file is empty or missing headers.");
          return;
        }

        const rawHeaders = parsed[0];
        const sampleRow = parsed[1] || [];
        const totalRows = parsed.slice(1).filter(
          (r) =>
            r.length > 0 &&
            r[0].trim() !== "" &&
            !r[0].includes("Data Guide") &&
            !r[0].startsWith("Purpose")
        ).length;

        // Auto-match headers to platform fields
        const initialMapping: Record<string, string> = {};
        rawHeaders.forEach((rawH) => {
          const sysField = autoMatchHeader(rawH);
          if (sysField) {
            initialMapping[sysField] = rawH;
          }
        });

        setColumnMappings(initialMapping);
        setPendingFile({
          file,
          name: file.name,
          csvText,
          rawHeaders,
          sampleRow,
          totalRows,
        });
        setIsMappingModalOpen(true);
      } catch (err: any) {
        onShowToast(err.message || "Failed to read CSV file.");
      }
    };

    reader.onerror = () => onShowToast("Failed to read CSV file.");
    reader.readAsText(file);
  };

  // Execute confirmed import with user-approved mappings
  const executeConfirmedImport = async () => {
    if (!pendingFile) return;

    setIsProcessing(true);
    try {
      const res = await fetch("/api/admin/data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-auth": "authenticated_super_admin",
          Authorization: "Bearer authenticated_super_admin",
        },
        body: JSON.stringify({
          action: "upload_csv",
          fileName: pendingFile.name,
          category: activeCategory,
          csvContent: pendingFile.csvText,
          columnMapping: columnMappings,
        }),
      });

      const json = await res.json();
      setIsProcessing(false);

      if (json.success) {
        try {
          sessionStorage.removeItem("happytraveler_admin_hotels_cache");
          window.dispatchEvent(new CustomEvent("happytraveler:refresh_hotels"));
        } catch (e) {}
        onShowToast(
          `File ${pendingFile.name} imported! (${json.count || 0} hotels synchronized with Supabase & RAG engine)`
        );
        setIsMappingModalOpen(false);
        setPendingFile(null);
        await fetchLiveAdminData();
      } else {
        onShowToast(json.error || "Failed to process CSV file.");
      }
    } catch (err: any) {
      setIsProcessing(false);
      onShowToast(err.message || "Network error while uploading CSV.");
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      inspectCsvForMapping(e.target.files[0]);
      e.target.value = "";
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      inspectCsvForMapping(e.dataTransfer.files[0]);
    }
  };

  // Filter batches by category if selected
  const filteredBatches = uploadBatches.filter((b) => {
    if (activeCategory === "Hotels") {
      return !b.file_type || b.file_type === "Hotels" || b.file_type === "CSV";
    }
    return b.file_type === activeCategory;
  });

  return (
    <div className="space-y-6 animate-in fade-in duration-200 font-sans pb-10">
      {/* 1. TOP TITLE */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-[26px] font-bold text-[#4B5F9B] tracking-tight leading-tight">
            Data Upload (CSV)
          </h1>
          <p className="text-xs sm:text-[13px] text-[#4B5F9B]/75 mt-0.5">
            Bulk upload and manage verified hotels, destinations, and inventory with Supabase.
          </p>
        </div>

        <button
          onClick={fetchLiveAdminData}
          disabled={isLoading}
          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#d4deec] hover:bg-[#ECF1F9] text-[#4B5F9B] rounded-xl text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
          title="Refresh Supabase data"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
          <span>Refresh Data</span>
        </button>
      </div>

      {/* 2. CATEGORY: HOTELS ONLY */}
      <div className="flex items-center gap-2">
        <div className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-[#4B5F9B] text-white shadow-2xs">
          <Bed className="w-3.5 h-3.5" />
          <span>Hotels Inventory</span>
        </div>
      </div>

      {/* 3. ROW 1: Upload Box (Left) & CSV Guidelines (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left: Drag and Drop Upload Card (8 cols) */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`lg:col-span-8 bg-white rounded-2xl border-2 border-dashed ${
            isDragging ? "border-[#4B5F9B] bg-[#ECF1F9]/70" : "border-[#c2d3ea] bg-[#F7FAFD]"
          } p-8 sm:p-10 text-center flex flex-col items-center justify-center min-h-[250px] transition-all`}
        >
          {/* Cloud Icon container */}
          <div className="w-14 h-14 rounded-2xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center mb-3 shadow-2xs">
            <UploadCloud className="w-7 h-7 stroke-[2]" />
          </div>

          <h3 className="text-base font-bold text-gray-900">
            Upload {activeCategory} Data (CSV)
          </h3>
          <p className="text-xs text-gray-500 mt-1 max-w-md">
            Drag and drop your CSV file here, or click below to inspect and map columns to platform fields.
          </p>

          {/* Hidden input & Choose CSV File button */}
          <input
            type="file"
            accept=".csv"
            id="csv-file-upload-input"
            className="hidden"
            onChange={handleFileSelect}
          />
          <label
            htmlFor="csv-file-upload-input"
            className={`mt-4 inline-flex items-center justify-center gap-2 bg-[#4B5F9B] hover:bg-[#3d4e80] text-white text-xs font-bold px-6 py-2.5 rounded-xl cursor-pointer shadow-sm transition-all active:scale-[0.98] ${
              isProcessing ? "opacity-60 pointer-events-none" : ""
            }`}
          >
            <Upload className="w-3.5 h-3.5 stroke-[2.2]" />
            <span>{isProcessing ? "Processing CSV..." : "Choose CSV File & Map Fields"}</span>
          </label>

          <p className="text-[11px] text-gray-400 mt-3 font-medium">
            Supported format: CSV &nbsp;|&nbsp; Max file size: 50 MB &nbsp;|&nbsp; Automatic column mapping available
          </p>
        </div>

        {/* Right: CSV Guidelines Card (4 cols) */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-[#d4deec] p-6 shadow-2xs flex flex-col justify-between min-h-[250px]">
          <div>
            <div className="flex items-center gap-2 mb-3.5 text-sm font-bold text-gray-900">
              <FileSpreadsheet className="w-4.5 h-4.5 text-[#4B5F9B]" />
              <span>CSV Guidelines</span>
            </div>

            <ul className="space-y-2.5 text-xs text-gray-600">
              <li className="flex items-start gap-2">
                <span className="text-[#4B5F9B] font-bold text-xs mt-0.5">✔</span>
                <span>Supports any CSV file with customizable column-to-field mapping.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-[#4B5F9B] font-bold text-xs mt-0.5">✔</span>
                <span>Official 19-column HappyTraveler format auto-matches automatically.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-[#4B5F9B] font-bold text-xs mt-0.5">✔</span>
                <span>Unverified policies should be marked as &quot;Not yet verified&quot;.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-[#4B5F9B] font-bold text-xs mt-0.5">✔</span>
                <span>Editorial footer guide is preserved and halted before row 11.</span>
              </li>
            </ul>
          </div>

          <a
            href="/sample-data/HappyTraveler_Family_Hotels_Template.csv"
            download="HappyTraveler_Family_Hotels_Template.csv"
            onClick={() => onShowToast("Downloading HappyTraveler_Family_Hotels_Template.csv")}
            className="mt-4 flex items-center justify-center gap-2 w-full bg-[#ECF1F9] text-[#4B5F9B] hover:bg-[#d8e3f5] py-2.5 rounded-xl text-xs font-bold shadow-2xs transition-colors"
          >
            <Download className="w-3.5 h-3.5 stroke-[2.2]" />
            <span>Download Standard CSV Template</span>
          </a>
        </div>
      </div>

      {/* 4. ROW 2: 5 SUMMARY KPI CARDS (Real Supabase Metrics, Zero Overlap) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
        {/* Total Hotels */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-3.5 sm:p-4 shadow-2xs flex items-center gap-3 min-w-0 overflow-hidden">
          <div className="w-10 h-10 rounded-xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center shrink-0">
            <Bed className="w-5 h-5 stroke-[2]" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-lg sm:text-xl font-bold text-gray-900 tracking-tight leading-tight truncate">
              {totalHotelsCount.toLocaleString()}
            </div>
            <div className="text-[11px] sm:text-xs text-gray-500 font-medium truncate mt-0.5">
              Total Hotels
            </div>
          </div>
        </div>

        {/* Upload Batches */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-3.5 sm:p-4 shadow-2xs flex items-center gap-3 min-w-0 overflow-hidden">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <Upload className="w-5 h-5 stroke-[2]" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-lg sm:text-xl font-bold text-gray-900 tracking-tight leading-tight truncate">
              {totalBatches.toLocaleString()}
            </div>
            <div className="text-[11px] sm:text-xs text-gray-500 font-medium truncate mt-0.5">
              Upload Batches
            </div>
          </div>
        </div>

        {/* Successfully Added */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-3.5 sm:p-4 shadow-2xs flex items-center gap-3 min-w-0 overflow-hidden">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5 stroke-[2]" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-lg sm:text-xl font-bold text-gray-900 tracking-tight leading-tight truncate">
              {successfullyAdded.toLocaleString()}
            </div>
            <div className="text-[11px] sm:text-xs text-gray-500 font-medium truncate mt-0.5">
              Successfully Added
            </div>
          </div>
        </div>

        {/* Updated */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-3.5 sm:p-4 shadow-2xs flex items-center gap-3 min-w-0 overflow-hidden">
          <div className="w-10 h-10 rounded-xl bg-[#fef3c7] text-[#d97706] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5 stroke-[2]" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-lg sm:text-xl font-bold text-gray-900 tracking-tight leading-tight truncate">
              {updatedCount.toLocaleString()}
            </div>
            <div className="text-[11px] sm:text-xs text-gray-500 font-medium truncate mt-0.5">
              Updated
            </div>
          </div>
        </div>

        {/* Failed / Skipped */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-3.5 sm:p-4 shadow-2xs flex items-center gap-3 min-w-0 overflow-hidden col-span-2 sm:col-span-1">
          <div className="w-10 h-10 rounded-xl bg-[#fee2e2] text-[#ef4444] flex items-center justify-center shrink-0">
            <X className="w-5 h-5 stroke-[2.2]" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-lg sm:text-xl font-bold text-gray-900 tracking-tight leading-tight truncate">
              {failedCount.toLocaleString()}
            </div>
            <div className="text-[11px] sm:text-xs text-gray-500 font-medium truncate mt-0.5">
              Failed / Skipped
            </div>
          </div>
        </div>
      </div>

      {/* 5. ROW 3: Recent Uploads Table (Clean Full Width) */}
      <div className="bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-gray-900">
              Recent Uploads History
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Live batch execution log recorded and synchronized with Supabase.
            </p>
          </div>

          <span className="text-xs font-semibold text-gray-500">
            Total records logged: <strong className="text-gray-900">{filteredBatches.length}</strong>
          </span>
        </div>

        {filteredBatches.length === 0 ? (
          <div className="py-14 text-center border border-dashed border-[#d4deec] rounded-xl bg-gray-50/50">
            <div className="w-12 h-12 rounded-2xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center mx-auto mb-3">
              <FileSpreadsheet className="w-6 h-6 stroke-[1.8]" />
            </div>
            <p className="text-sm font-bold text-gray-800">No Upload Batches Recorded</p>
            <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
              Upload your CSV file above to ingest hotel inventory and view live sync history.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[700px]">
              <thead>
                <tr className="border-b border-gray-100 text-[10.5px] uppercase font-bold text-gray-400">
                  <th className="pb-3 font-semibold w-10">#</th>
                  <th className="pb-3 font-semibold">File Name</th>
                  <th className="pb-3 font-semibold">Category</th>
                  <th className="pb-3 font-semibold text-right">Records</th>
                  <th className="pb-3 font-semibold text-center">Status</th>
                  <th className="pb-3 font-semibold">Uploaded By</th>
                  <th className="pb-3 font-semibold">Date &amp; Time</th>
                  <th className="pb-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {filteredBatches.map((batch, idx) => {
                  const status = batch.status || "Completed";
                  const statusBadge =
                    status === "Completed"
                      ? "bg-[#ECF1F9] text-[#4B5F9B]"
                      : status === "Failed"
                      ? "bg-[#fee2e2] text-[#b91c1c]"
                      : "bg-[#fef3c7] text-[#92400e]";
                  const statusDot =
                    status === "Completed"
                      ? "bg-[#4B5F9B]"
                      : status === "Failed"
                      ? "bg-[#ef4444]"
                      : "bg-[#d97706]";

                  const formattedDate = batch.created_at
                    ? new Date(batch.created_at).toLocaleString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })
                    : "Recently";

                  return (
                    <tr key={batch.id || idx} className="hover:bg-gray-50/70 transition-colors">
                      <td className="py-3 text-gray-400 font-bold text-[11px]">{idx + 1}</td>
                      <td className="py-3 font-semibold text-gray-900 text-[12px]">
                        {batch.file_name}
                      </td>
                      <td className="py-3">
                        <span className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[#ECF1F9] text-[#4B5F9B]">
                          {batch.file_type || "Hotels"}
                        </span>
                      </td>
                      <td className="py-3 text-right font-bold text-gray-900 text-[11.5px]">
                        {(batch.records_count || batch.success_count || 0).toLocaleString()}
                      </td>
                      <td className="py-3 text-center">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${statusBadge}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${statusDot}`} />
                          <span>{status}</span>
                        </span>
                      </td>
                      <td className="py-3 text-gray-600 text-[11.5px]">Admin</td>
                      <td className="py-3 text-gray-500 text-[11.5px] whitespace-nowrap">
                        {formattedDate}
                      </td>
                      <td className="py-3 text-right">
                        <div className="flex items-center justify-end gap-1 text-gray-400">
                          <button
                            onClick={() => setSelectedBatch(batch)}
                            className="p-1.5 hover:text-[#4B5F9B] hover:bg-[#ECF1F9] rounded-lg transition-colors cursor-pointer"
                            title="View Batch Details"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 6. INTERACTIVE CSV COLUMN MAPPING MODAL */}
      {isMappingModalOpen && pendingFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl shadow-2xl max-w-4xl w-full max-h-[90vh] flex flex-col border border-[#d4deec] overflow-hidden">
            {/* Modal Header */}
            <div className="px-6 py-5 border-b border-gray-100 flex items-center justify-between bg-[#F8FAFD]">
              <div>
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="w-5 h-5 text-[#4B5F9B]" />
                  <h2 className="text-base sm:text-lg font-bold text-gray-900">
                    Map CSV Columns to Platform Fields
                  </h2>
                </div>
                <p className="text-xs text-gray-500 mt-0.5">
                  File: <strong className="text-gray-800">{pendingFile.name}</strong> •{" "}
                  <span className="text-[#4B5F9B] font-semibold">
                    {pendingFile.totalRows} records detected
                  </span>
                  . Verify how your CSV columns map to our database.
                </p>
              </div>

              <button
                onClick={() => {
                  setIsMappingModalOpen(false);
                  setPendingFile(null);
                }}
                className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-full transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body: Column Mapping Table */}
            <div className="p-6 overflow-y-auto space-y-4">
              <div className="bg-[#ECF1F9]/50 border border-[#4B5F9B]/20 rounded-2xl p-4 flex items-start gap-3">
                <Sparkles className="w-5 h-5 text-[#4B5F9B] shrink-0 mt-0.5" />
                <div className="text-xs text-[#2A3756] leading-relaxed">
                  <strong>Smart Column Auto-Detection:</strong> We evaluated the column headers in your file and pre-mapped matching platform fields. You can review, reassign, or skip any column before importing.
                </div>
              </div>

              <div className="border border-gray-200 rounded-2xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-gray-50 border-b border-gray-200 text-gray-600 font-semibold">
                    <tr>
                      <th className="py-3 px-4 w-[35%]">Your CSV Column</th>
                      <th className="py-3 px-3 w-[25%]">Sample Data (Row 1)</th>
                      <th className="py-3 px-2 w-[5%] text-center"></th>
                      <th className="py-3 px-4 w-[35%]">Platform Database Field</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {pendingFile.rawHeaders.map((rawHeader, idx) => {
                      const sampleVal = pendingFile.sampleRow[idx] || "—";
                      // Find which system field is currently mapped to this rawHeader
                      const currentSysField = Object.keys(columnMappings).find(
                        (k) => columnMappings[k] === rawHeader
                      ) || "";

                      return (
                        <tr key={idx} className="hover:bg-gray-50/60 transition-colors">
                          <td className="py-3 px-4">
                            <div className="font-bold text-gray-900 text-[12.5px]">
                              {rawHeader}
                            </div>
                            <div className="text-[10.5px] text-gray-400">Column #{idx + 1}</div>
                          </td>

                          <td className="py-3 px-3">
                            <div
                              className="text-gray-600 font-medium text-[11px] truncate max-w-[200px]"
                              title={sampleVal}
                            >
                              {sampleVal}
                            </div>
                          </td>

                          <td className="py-3 px-2 text-center text-gray-400">
                            <ArrowRight className="w-3.5 h-3.5 mx-auto text-[#4B5F9B]" />
                          </td>

                          <td className="py-3 px-4">
                            <select
                              value={currentSysField}
                              onChange={(e) => {
                                const newSys = e.target.value;
                                setColumnMappings((prev) => {
                                  const updated = { ...prev };
                                  // Remove any old mapping pointing to rawHeader
                                  Object.keys(updated).forEach((k) => {
                                    if (updated[k] === rawHeader) delete updated[k];
                                  });
                                  if (newSys) {
                                    updated[newSys] = rawHeader;
                                  }
                                  return updated;
                                });
                              }}
                              className={`w-full text-xs font-semibold rounded-xl border px-3 py-2 transition-all cursor-pointer ${
                                currentSysField
                                  ? "border-[#4B5F9B] bg-white text-gray-900 focus:ring-2 focus:ring-[#4B5F9B]/30"
                                  : "border-gray-300 bg-gray-50 text-gray-500"
                              }`}
                            >
                              <option value="">[ Do Not Import / Skip ]</option>
                              {PLATFORM_FIELDS.map((f) => (
                                <option key={f.key} value={f.key}>
                                  {f.label}
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-4 bg-gray-50 border-t border-gray-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="text-xs text-gray-500">
                Mapped fields:{" "}
                <strong className="text-[#4B5F9B]">
                  {Object.keys(columnMappings).length} of {PLATFORM_FIELDS.length} platform fields
                </strong>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsMappingModalOpen(false);
                    setPendingFile(null);
                  }}
                  className="px-4 py-2 text-xs font-semibold text-gray-700 bg-white border border-gray-300 rounded-xl hover:bg-gray-100 transition-colors cursor-pointer"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  onClick={executeConfirmedImport}
                  disabled={isProcessing}
                  className="px-5 py-2 text-xs font-bold text-white bg-[#4B5F9B] hover:bg-[#3d4e80] rounded-xl shadow-xs transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {isProcessing ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Ingesting &amp; Synchronizing...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>Confirm &amp; Import ({pendingFile.totalRows} Hotels)</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 7. BATCH DETAILS MODAL (Real batch inspection, zero dummy toast popups) */}
      {selectedBatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 border border-[#d4deec] animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-4 border-b border-gray-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-gray-900 truncate">{selectedBatch.file_name}</h3>
                  <p className="text-[11px] text-gray-500">Batch ID: {selectedBatch.id}</p>
                </div>
              </div>
              <button
                onClick={() => setSelectedBatch(null)}
                className="w-8 h-8 rounded-lg hover:bg-gray-100 flex items-center justify-center text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="py-4 space-y-3 text-xs">
              <div className="flex justify-between py-1.5 border-b border-gray-50">
                <span className="text-gray-500">Category</span>
                <span className="font-semibold text-gray-900">{selectedBatch.file_type || "Hotels"}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-gray-50">
                <span className="text-gray-500">Processed Records</span>
                <span className="font-bold text-gray-900">
                  {(selectedBatch.records_count || selectedBatch.success_count || 0).toLocaleString()} hotels
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-gray-50">
                <span className="text-gray-500">Execution Status</span>
                <span className="font-semibold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full text-[11px]">
                  {selectedBatch.status || "Completed"}
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-gray-50">
                <span className="text-gray-500">Execution Timestamp</span>
                <span className="text-gray-700 font-medium">
                  {selectedBatch.created_at ? new Date(selectedBatch.created_at).toLocaleString() : "Recently"}
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-gray-50">
                <span className="text-gray-500">Decision Engine Cache</span>
                <span className="font-semibold text-[#4B5F9B] bg-[#ECF1F9] px-2 py-0.5 rounded-full text-[11px]">
                  Active &amp; Queryable
                </span>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                onClick={() => setSelectedBatch(null)}
                className="px-4 py-2 bg-[#4B5F9B] text-white rounded-xl text-xs font-semibold hover:bg-[#3d4e80] transition-colors cursor-pointer"
              >
                Close Details
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
