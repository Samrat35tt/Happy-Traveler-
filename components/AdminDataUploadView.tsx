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
  Search,
  Filter,
  CheckSquare,
  AlertCircle,
  Sliders,
  ChevronDown,
  Layers,
  ArrowUpRight,
  UserCheck,
} from "lucide-react";
import * as XLSX from "xlsx";
import { parseFullCsv } from "@/lib/engine/csv-parser";
import { AdminCustomFieldsManager } from "./AdminCustomFieldsManager";
import { CustomFieldDefinition } from "@/lib/hotels/types";

interface AdminDataUploadViewProps {
  onShowToast: (msg: string) => void;
}

interface UploadBatch {
  id: string;
  file_name: string;
  file_type?: string;
  total_rows?: number;
  processed_rows?: number;
  created_hotels_count?: number;
  updated_hotels_count?: number;
  duplicate_skipped_count?: number;
  needs_review_count?: number;
  failed_count?: number;
  records_count?: number;
  success_count?: number;
  error_count?: number;
  status: string;
  created_at: string;
  column_mapping?: Record<string, string>;
}

interface BatchRowResult {
  id?: string;
  batch_id: string;
  row_index: number;
  hotel_name: string;
  destination: string;
  status: "CREATED" | "UPDATED" | "DUPLICATE_SKIPPED" | "NEEDS_REVIEW" | "FAILED";
  matched_hotel_id?: string;
  match_confidence?: string;
  match_score?: number;
  match_reasons?: string[];
  conflicting_fields?: any[];
  enrichment_fields?: any[];
  error_message?: string;
  review_decision?: string;
}

interface PendingFileImport {
  file: File;
  name: string;
  rawContent: string;
  rawHeaders: string[];
  sampleRow: string[];
  totalRows: number;
  parsedMatrix: string[][];
}

const CORE_PLATFORM_FIELDS = [
  { key: "name", label: "Hotel Name * (Primary Identifier)", required: true },
  { key: "category", label: "Category (Resort, Villa, Hotel, Boutique)" },
  { key: "destination", label: "Destination (City, State)" },
  { key: "location", label: "Address / Property Location" },
  { key: "starting_price", label: "Nightly Starting Rate / Price ($)" },
  { key: "rating", label: "Rating (1.0 to 5.0)" },
  { key: "phone", label: "Direct Hotel Phone Number" },
  { key: "website", label: "Official Website / Source URL" },
  { key: "google_place_id", label: "Google Place ID (Exact Match)" },
  { key: "latitude", label: "Geographic Latitude" },
  { key: "longitude", label: "Geographic Longitude" },
  { key: "room_setup", label: "Family Capacity / Room Setup (Bedding & Sleeps)" },
  { key: "connecting_rooms_status", label: "Connecting Rooms Policy (Guaranteed / Request)" },
  { key: "kitchen_type", label: "Kitchen Amenities (Full / Kitchenette / None)" },
  { key: "laundry_type", label: "Laundry Facilities (In-Unit / Shared / None)" },
  { key: "kids_club_age_range", label: "Kids Club & Age Eligibility (e.g. 4–12)" },
  { key: "infant_care_status", label: "Infant Care / Babysitting Status" },
  { key: "pool_features", label: "Pools & Water Features (Lazy River, Waterpark)" },
  { key: "shuttle_transportation", label: "Theme Park Shuttle / Transit" },
];

function autoMatchHeader(header: string, customKeys: string[] = []): string {
  const h = header.toLowerCase().replace(/["'\s_\/-]/g, "");

  // Check custom fields first
  for (const ck of customKeys) {
    if (h === ck.toLowerCase().replace(/["'\s_\/-]/g, "")) {
      return `cf_${ck}`;
    }
  }

  if (/hotel|property|title|resortname|name/i.test(h)) return "name";
  if (/happytravelercategory|category|type/i.test(h)) return "category";
  if (/familycapacity|roomsetup|capacity|bedrooms/i.test(h)) return "room_setup";
  if (/connectingrooms|connecting/i.test(h)) return "connecting_rooms_status";
  if (/kitchen|cooking/i.test(h)) return "kitchen_type";
  if (/laundry|washer|dryer/i.test(h)) return "laundry_type";
  if (/kidsclub|childrenclub|ages/i.test(h)) return "kids_club_age_range";
  if (/infant|babygear|childcare/i.test(h)) return "infant_care_status";
  if (/pools|waterfeatures|pool|waterpark|splash/i.test(h)) return "pool_features";
  if (/themeparktransportation|shuttle|skyliner|transportation|transit/i.test(h)) return "shuttle_transportation";
  if (/primaryofficialsource|officialsource|sourceurl|website|url/i.test(h)) return "website";
  if (/googleplaceid|placeid/i.test(h)) return "google_place_id";
  if (/latitude|lat/i.test(h)) return "latitude";
  if (/longitude|lon|lng/i.test(h)) return "longitude";
  if (/phone|telephone|contact/i.test(h)) return "phone";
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
  const [uploadBatches, setUploadBatches] = useState<UploadBatch[]>([]);
  const [customFields, setCustomFields] = useState<CustomFieldDefinition[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Batch Details Inspection Modal
  const [selectedBatch, setSelectedBatch] = useState<UploadBatch | null>(null);
  const [batchRows, setBatchRows] = useState<BatchRowResult[]>([]);
  const [batchRowsLoading, setBatchRowsLoading] = useState(false);
  const [rowStatusFilter, setRowStatusFilter] = useState<string>("ALL");
  const [rowSearchTerm, setRowSearchTerm] = useState("");

  // Interactive Column Mapping & Preview State
  const [pendingFile, setPendingFile] = useState<PendingFileImport | null>(null);
  const [columnMappings, setColumnMappings] = useState<Record<string, string>>({});
  const [isMappingModalOpen, setIsMappingModalOpen] = useState(false);
  const [importPreview, setImportPreview] = useState<any | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);

  // Custom Fields Manager Modal
  const [isCustomFieldsModalOpen, setIsCustomFieldsModalOpen] = useState(false);

  // Fetch live admin data
  const fetchLiveAdminData = useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await fetch("/api/admin/data?t=" + Date.now(), {
        headers: {
          "x-admin-auth": "authenticated_super_admin",
          Authorization: "Bearer authenticated_super_admin",
        },
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          const batches = Array.isArray(json.data.uploadBatches) ? json.data.uploadBatches : [];
          setUploadBatches(batches);
          if (Array.isArray(json.data.customFields)) {
            setCustomFields(json.data.customFields);
          }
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

  // Derived KPI statistics
  const totalBatches = uploadBatches.length;
  const createdCount = uploadBatches.reduce((acc, b) => acc + (b.created_hotels_count ?? b.success_count ?? 0), 0);
  const updatedCount = uploadBatches.reduce((acc, b) => acc + (b.updated_hotels_count ?? 0), 0);
  const skippedCount = uploadBatches.reduce((acc, b) => acc + (b.duplicate_skipped_count ?? 0), 0);
  const needsReviewCount = uploadBatches.reduce((acc, b) => acc + (b.needs_review_count ?? 0), 0);
  const failedCount = uploadBatches.reduce((acc, b) => acc + (b.failed_count ?? b.error_count ?? 0), 0);

  // File parsing for mapping
  const inspectFileForMapping = async (file: File) => {
    const ext = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
    if (ext !== ".csv" && ext !== ".xlsx" && ext !== ".xls") {
      onShowToast("Please upload a valid .csv, .xlsx, or .xls file.");
      return;
    }

    try {
      let rawHeaders: string[] = [];
      let parsedMatrix: string[][] = [];
      let rawContent = "";

      if (ext === ".csv") {
        const text = await file.text();
        rawContent = text;
        parsedMatrix = parseFullCsv(text.replace(/^\uFEFF/, ""));
        if (parsedMatrix.length < 2) {
          onShowToast("CSV file is empty or missing headers.");
          return;
        }
        rawHeaders = parsedMatrix[0];
      } else {
        const buffer = await file.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: "array" });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const sheetData: string[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });
        if (sheetData.length < 2) {
          onShowToast("Excel sheet is empty or missing headers.");
          return;
        }
        rawHeaders = sheetData[0].map(h => String(h || "").trim());
        parsedMatrix = sheetData;
        // Convert sheet to csv string for backend transmission
        rawContent = XLSX.utils.sheet_to_csv(sheet);
      }

      const sampleRow = parsedMatrix[1] || [];
      const totalRows = parsedMatrix.slice(1).filter(
        r => r.length > 0 && r[0] && !r[0].includes("Data Guide") && !r[0].startsWith("Purpose")
      ).length;

      // Auto-match headers to platform fields and active custom fields
      const activeCustomKeys = customFields.filter(f => f.isActive).map(f => f.key);
      const initialMapping: Record<string, string> = {};

      rawHeaders.forEach(rawH => {
        const sysField = autoMatchHeader(rawH, activeCustomKeys);
        if (sysField) {
          initialMapping[sysField] = rawH;
        }
      });

      setColumnMappings(initialMapping);
      setPendingFile({
        file,
        name: file.name,
        rawContent,
        rawHeaders,
        sampleRow,
        totalRows,
        parsedMatrix,
      });

      // Fetch pre-import duplicate preview
      fetchImportPreview(file.name, rawContent, initialMapping);
      setIsMappingModalOpen(true);
    } catch (err: any) {
      onShowToast(err.message || "Failed to inspect file.");
    }
  };

  const fetchImportPreview = async (fileName: string, fileContent: string, mapping: Record<string, string>) => {
    try {
      setIsPreviewLoading(true);
      const res = await fetch("/api/admin/data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-auth": "authenticated_super_admin",
          Authorization: "Bearer authenticated_super_admin",
        },
        body: JSON.stringify({
          action: "import_preview",
          fileName,
          fileContent,
          columnMapping: mapping,
        }),
      });
      const json = await res.json();
      if (json.success && json.preview) {
        setImportPreview(json.preview);
      }
    } catch (e) {
      console.warn("Preview warning:", e);
    } finally {
      setIsPreviewLoading(false);
    }
  };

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
          action: "upload_import",
          fileName: pendingFile.name,
          fileContent: pendingFile.rawContent,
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
        onShowToast(json.message || `File ${pendingFile.name} processed successfully!`);
        setIsMappingModalOpen(false);
        setPendingFile(null);
        setImportPreview(null);
        await fetchLiveAdminData();
      } else {
        onShowToast(json.error || "Failed to process import.");
      }
    } catch (err: any) {
      setIsProcessing(false);
      onShowToast(err.message || "Network error while uploading file.");
    }
  };

  // Inspect batch rows for granular review
  const openBatchDetails = async (batch: UploadBatch) => {
    setSelectedBatch(batch);
    setRowStatusFilter("ALL");
    setRowSearchTerm("");
    setBatchRowsLoading(true);
    try {
      const res = await fetch(`/api/admin/data?view=batch_rows&batch_id=${batch.id}`, {
        headers: {
          "x-admin-auth": "authenticated_super_admin",
          Authorization: "Bearer authenticated_super_admin",
        },
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.rows)) {
          setBatchRows(json.rows);
        }
      }
    } catch (e) {
      console.error("[openBatchDetails error]:", e);
    } finally {
      setBatchRowsLoading(false);
    }
  };

  const handleResolveReview = async (rowIndex: number, decision: "APPROVED_NEW" | "APPROVED_MERGE" | "REJECTED") => {
    if (!selectedBatch) return;
    try {
      const res = await fetch("/api/admin/data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-auth": "authenticated_super_admin",
          Authorization: "Bearer authenticated_super_admin",
        },
        body: JSON.stringify({
          action: "resolve_review",
          batchId: selectedBatch.id,
          rowIndex,
          decision,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setBatchRows(prev =>
          prev.map(r =>
            r.row_index === rowIndex
              ? {
                  ...r,
                  status: decision === "APPROVED_NEW" ? "CREATED" : decision === "APPROVED_MERGE" ? "UPDATED" : "DUPLICATE_SKIPPED",
                  review_decision: decision,
                }
              : r
          )
        );
        onShowToast(`Review resolved: ${decision}`);
        fetchLiveAdminData();
      } else {
        onShowToast(json.error || "Failed to resolve review.");
      }
    } catch (e: any) {
      onShowToast(e.message || "Error resolving review.");
    }
  };

  const exportErrorReportCsv = () => {
    if (!selectedBatch || batchRows.length === 0) return;
    const header = "Row Index,Hotel Name,Destination,Status,Match Score,Error / Conflict Message\n";
    const body = batchRows
      .map(
        r =>
          `${r.row_index},"${(r.hotel_name || "").replace(/"/g, '""')}","${(r.destination || "").replace(/"/g, '""')}",${r.status},${r.match_score || 0},"${(r.error_message || r.match_reasons?.join("; ") || "").replace(/"/g, '""')}"`
      )
      .join("\n");
    const blob = new Blob([header + body], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `import_report_${selectedBatch.id}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Combine core platform fields with active custom fields for mapping
  const allMappableFields = [
    ...CORE_PLATFORM_FIELDS,
    ...customFields
      .filter(f => f.isActive)
      .map(f => ({
        key: `cf_${f.key}`,
        label: `[Custom] ${f.displayName} (${f.fieldType})`,
        required: f.isRequired,
      })),
  ];

  // Filter batch rows
  const filteredRows = batchRows.filter(r => {
    if (rowStatusFilter !== "ALL" && r.status !== rowStatusFilter) return false;
    if (rowSearchTerm && !r.hotel_name.toLowerCase().includes(rowSearchTerm.toLowerCase())) {
      return false;
    }
    return true;
  });

  return (
    <div className="space-y-6 font-sans pb-10">
      {/* 1. TOP TITLE & ACTION BAR */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-5 rounded-2xl border border-gray-200/80 shadow-2xs">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 tracking-tight">
            Hotel Import Management &amp; Deduplication Dashboard
          </h1>
          <p className="text-xs text-gray-500 mt-1">
            Bulk upload CSV/Excel files, map custom fields, inspect duplicate matches, and resolve records requiring review.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            onClick={() => setIsCustomFieldsModalOpen(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-[#ECF1F9] hover:bg-[#d8e3f5] text-[#4B5F9B] rounded-xl text-xs font-semibold shadow-2xs transition-all cursor-pointer"
          >
            <Sliders className="w-4 h-4" />
            <span>Manage Custom Fields ({customFields.filter(f => f.isActive).length})</span>
          </button>

          <button
            onClick={fetchLiveAdminData}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#d4deec] hover:bg-[#ECF1F9] text-[#4B5F9B] rounded-xl text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* 2. ROW 1: Upload Box & Guidelines */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left: Drag and Drop Upload Card */}
        <div
          onDragOver={e => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={e => {
            e.preventDefault();
            setIsDragging(false);
            if (e.dataTransfer.files && e.dataTransfer.files[0]) {
              inspectFileForMapping(e.dataTransfer.files[0]);
            }
          }}
          className={`lg:col-span-8 bg-white rounded-2xl border-2 border-dashed ${
            isDragging ? "border-[#4B5F9B] bg-[#ECF1F9]/70" : "border-[#c2d3ea] bg-[#F7FAFD]"
          } p-8 text-center flex flex-col items-center justify-center min-h-[230px] transition-all`}
        >
          <div className="w-12 h-12 rounded-2xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center mb-2 shadow-2xs">
            <UploadCloud className="w-6 h-6 stroke-[2]" />
          </div>

          <h3 className="text-base font-bold text-gray-900">
            Upload Hotel Inventory (CSV or Excel)
          </h3>
          <p className="text-xs text-gray-500 mt-1 max-w-md">
            Drag and drop your .csv, .xlsx, or .xls file here to run duplicate detection and field mapping.
          </p>

          <input
            type="file"
            accept=".csv, .xlsx, .xls"
            id="csv-file-upload-input"
            className="hidden"
            onChange={e => {
              if (e.target.files && e.target.files[0]) {
                inspectFileForMapping(e.target.files[0]);
                e.target.value = "";
              }
            }}
          />
          <label
            htmlFor="csv-file-upload-input"
            className="mt-3.5 inline-flex items-center justify-center gap-2 bg-[#4B5F9B] hover:bg-[#3d4e80] text-white text-xs font-bold px-6 py-2.5 rounded-xl cursor-pointer shadow-sm transition-all active:scale-[0.98]"
          >
            <Upload className="w-3.5 h-3.5 stroke-[2.2]" />
            <span>Select File to Preview &amp; Map</span>
          </label>

          <p className="text-[11px] text-gray-400 mt-2.5 font-medium">
            Supported: .csv, .xlsx, .xls &nbsp;|&nbsp; Smart Duplicate Detection &nbsp;|&nbsp; Dynamic Custom Fields
          </p>
        </div>

        {/* Right: Smart Deduplication Rules Card */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-3 text-sm font-bold text-gray-900">
              <Sparkles className="w-4 h-4 text-[#4B5F9B]" />
              <span>Smart Deduplication Rules</span>
            </div>

            <ul className="space-y-2 text-xs text-gray-600">
              <li className="flex items-start gap-2">
                <span className="text-emerald-600 font-bold text-xs mt-0.5">✔</span>
                <span><strong>New Hotels:</strong> Verified &amp; inserted with unique IDs.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-blue-600 font-bold text-xs mt-0.5">✔</span>
                <span><strong>Exact Match:</strong> Enriched with new non-empty verified data.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-amber-600 font-bold text-xs mt-0.5">✔</span>
                <span><strong>Possible Match:</strong> Held in review to prevent duplicate records.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-purple-600 font-bold text-xs mt-0.5">✔</span>
                <span><strong>Custom Fields:</strong> Auto-mapped and populated into database.</span>
              </li>
            </ul>
          </div>

          <a
            href="/sample-data/HappyTraveler_Family_Hotels_Template.csv"
            download="HappyTraveler_Family_Hotels_Template.csv"
            onClick={() => onShowToast("Downloading template...")}
            className="mt-3.5 flex items-center justify-center gap-2 w-full bg-[#ECF1F9] text-[#4B5F9B] hover:bg-[#d8e3f5] py-2 rounded-xl text-xs font-bold shadow-2xs transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Sample CSV Template</span>
          </a>
        </div>
      </div>

      {/* 3. ROW 2: 6 SUMMARY KPI CARDS */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
        <div className="bg-white rounded-xl border border-gray-200/80 p-4 shadow-2xs">
          <div className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">Total Batches</div>
          <div className="text-xl font-bold text-gray-900 mt-1">{totalBatches}</div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200/80 p-4 shadow-2xs">
          <div className="text-[11px] font-semibold text-emerald-700 uppercase tracking-wider">Created New</div>
          <div className="text-xl font-bold text-emerald-600 mt-1">{createdCount}</div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200/80 p-4 shadow-2xs">
          <div className="text-[11px] font-semibold text-blue-700 uppercase tracking-wider">Updated / Enriched</div>
          <div className="text-xl font-bold text-blue-600 mt-1">{updatedCount}</div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200/80 p-4 shadow-2xs">
          <div className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">Skipped Duplicates</div>
          <div className="text-xl font-bold text-gray-600 mt-1">{skippedCount}</div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200/80 p-4 shadow-2xs">
          <div className="text-[11px] font-semibold text-amber-700 uppercase tracking-wider">Needs Review</div>
          <div className="text-xl font-bold text-amber-600 mt-1">{needsReviewCount}</div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200/80 p-4 shadow-2xs">
          <div className="text-[11px] font-semibold text-red-700 uppercase tracking-wider">Failed Rows</div>
          <div className="text-xl font-bold text-red-600 mt-1">{failedCount}</div>
        </div>
      </div>

      {/* 4. ROW 3: UPLOAD BATCHES HISTORY TABLE */}
      <div className="bg-white rounded-2xl border border-gray-200/80 shadow-2xs overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-gray-900">Upload History &amp; Batches</h3>
            <p className="text-xs text-gray-500">Click any batch to inspect row-level outcomes and resolve duplicate reviews.</p>
          </div>
          <span className="text-xs text-gray-400 font-semibold">{uploadBatches.length} Total Uploads</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#ECF1F9]/60 text-gray-600 font-semibold border-b border-gray-200 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="px-5 py-3">File Name</th>
                <th className="px-4 py-3">Format</th>
                <th className="px-4 py-3">Uploaded</th>
                <th className="px-4 py-3 text-center">Status</th>
                <th className="px-4 py-3 text-right">Rows</th>
                <th className="px-4 py-3 text-right">Created</th>
                <th className="px-4 py-3 text-right">Enriched</th>
                <th className="px-4 py-3 text-right">Review</th>
                <th className="px-5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 font-medium text-gray-700">
              {isLoading ? (
                <tr>
                  <td colSpan={9} className="text-center py-10 text-gray-400">Loading batch history...</td>
                </tr>
              ) : uploadBatches.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center py-10 text-gray-400">No upload batches yet. Upload your first hotel file above.</td>
                </tr>
              ) : (
                uploadBatches.map(b => (
                  <tr key={b.id} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-gray-900 flex items-center gap-2">
                        <FileSpreadsheet className="w-4 h-4 text-[#4B5F9B] shrink-0" />
                        <span className="truncate max-w-xs">{b.file_name}</span>
                      </div>
                      <div className="text-[10px] text-gray-400 font-mono mt-0.5">ID: {b.id.slice(0, 18)}</div>
                    </td>

                    <td className="px-4 py-3.5">
                      <span className="px-2 py-0.5 rounded bg-gray-100 text-gray-700 font-semibold text-[10px]">
                        {b.file_type || "CSV"}
                      </span>
                    </td>

                    <td className="px-4 py-3.5 text-gray-500 whitespace-nowrap">
                      {new Date(b.created_at).toLocaleDateString()} {new Date(b.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </td>

                    <td className="px-4 py-3.5 text-center">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${
                          b.status === "Completed" || b.status === "COMPLETED"
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : b.status === "COMPLETED_WITH_ERRORS"
                            ? "bg-amber-50 text-amber-700 border border-amber-200"
                            : b.status === "Failed" || b.status === "FAILED"
                            ? "bg-red-50 text-red-700 border border-red-200"
                            : "bg-blue-50 text-blue-700 border border-blue-200"
                        }`}
                      >
                        {b.status}
                      </span>
                    </td>

                    <td className="px-4 py-3.5 text-right font-bold text-gray-900">
                      {b.total_rows ?? b.records_count ?? 0}
                    </td>

                    <td className="px-4 py-3.5 text-right font-bold text-emerald-600">
                      {b.created_hotels_count ?? b.success_count ?? 0}
                    </td>

                    <td className="px-4 py-3.5 text-right font-bold text-blue-600">
                      {b.updated_hotels_count ?? 0}
                    </td>

                    <td className="px-4 py-3.5 text-right font-bold text-amber-600">
                      {b.needs_review_count ?? 0}
                    </td>

                    <td className="px-5 py-3.5 text-right">
                      <button
                        onClick={() => openBatchDetails(b)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#ECF1F9] hover:bg-[#d8e3f5] text-[#4B5F9B] rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Inspect Rows</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 5. INTERACTIVE COLUMN MAPPING & PREVIEW MODAL */}
      {isMappingModalOpen && pendingFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-4xl w-full p-6 shadow-2xl border border-gray-100 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 shrink-0">
              <div className="flex items-center gap-2 text-gray-900 font-bold text-base">
                <FileSpreadsheet className="w-5 h-5 text-[#4B5F9B]" />
                <span>Map Columns &amp; Preview: {pendingFile.name}</span>
              </div>
              <button
                onClick={() => {
                  setIsMappingModalOpen(false);
                  setPendingFile(null);
                  setImportPreview(null);
                }}
                className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto py-4 space-y-5 flex-1 pr-1">
              {/* Pre-import Duplicate Detection Summary */}
              {importPreview && (
                <div className="bg-[#ECF1F9]/70 rounded-2xl p-4 border border-[#d4deec]">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[#4B5F9B]" />
                      <span className="font-bold text-xs text-gray-900">Pre-Import Deduplication Analysis</span>
                    </div>
                    <span className="text-[11px] font-semibold text-gray-600">
                      Total Rows: {pendingFile.totalRows}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-3 mt-3">
                    <div className="bg-white rounded-xl p-3 border border-gray-200">
                      <div className="text-[10px] text-gray-500 font-semibold uppercase">New Hotels Detected</div>
                      <div className="text-lg font-bold text-emerald-600 mt-0.5">{importPreview.newHotelsCount}</div>
                    </div>
                    <div className="bg-white rounded-xl p-3 border border-gray-200">
                      <div className="text-[10px] text-gray-500 font-semibold uppercase">Existing Matches / Duplicates</div>
                      <div className="text-lg font-bold text-blue-600 mt-0.5">{importPreview.detectedDuplicatesCount}</div>
                    </div>
                    <div className="bg-white rounded-xl p-3 border border-gray-200">
                      <div className="text-[10px] text-gray-500 font-semibold uppercase">Action Strategy</div>
                      <div className="text-xs font-semibold text-gray-800 mt-1">Smart Merge &amp; Review</div>
                    </div>
                  </div>
                </div>
              )}

              {/* Column Mapping Table */}
              <div>
                <h4 className="font-bold text-xs text-gray-900 uppercase tracking-wider mb-2">
                  Map Platform &amp; Custom Fields
                </h4>
                <div className="border border-gray-200 rounded-xl overflow-hidden">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-gray-50 text-gray-600 font-semibold border-b border-gray-200 text-[11px]">
                      <tr>
                        <th className="px-4 py-2.5">Platform Field</th>
                        <th className="px-4 py-2.5">Mapped File Column</th>
                        <th className="px-4 py-2.5">Sample Value (Row 1)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 text-gray-700">
                      {allMappableFields.map(f => {
                        const currentMapped = columnMappings[f.key] || "";
                        const sampleIdx = pendingFile.rawHeaders.indexOf(currentMapped);
                        const sampleVal = sampleIdx >= 0 ? pendingFile.sampleRow[sampleIdx] : "—";
                        return (
                          <tr key={f.key} className="hover:bg-gray-50/60">
                            <td className="px-4 py-2.5 font-semibold text-gray-800">
                              {f.label}
                            </td>
                            <td className="px-4 py-2.5">
                              <select
                                value={currentMapped}
                                onChange={e => {
                                  const updated = { ...columnMappings, [f.key]: e.target.value };
                                  setColumnMappings(updated);
                                }}
                                className="w-full border border-gray-200 rounded-lg px-2.5 py-1 text-xs outline-none focus:border-[#4B5F9B]"
                              >
                                <option value="">-- Do not import --</option>
                                {pendingFile.rawHeaders.map((rh, idx) => (
                                  <option key={idx} value={rh}>
                                    {rh}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-4 py-2.5 text-gray-500 font-mono text-[11px] truncate max-w-xs">
                              {sampleVal || "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-gray-100 flex items-center justify-between shrink-0">
              <button
                type="button"
                onClick={() => {
                  setIsMappingModalOpen(false);
                  setPendingFile(null);
                  setImportPreview(null);
                }}
                className="px-4 py-2 border border-gray-200 rounded-xl font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer text-xs"
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={isProcessing}
                onClick={executeConfirmedImport}
                className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#4B5F9B] hover:bg-[#3d4e80] text-white rounded-xl font-semibold cursor-pointer shadow-xs text-xs disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{isProcessing ? "Processing Import..." : "Execute Smart Import"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 6. BATCH DETAILS & ROW-LEVEL INSPECTION MODAL */}
      {selectedBatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-5xl w-full p-6 shadow-2xl border border-gray-100 max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 shrink-0">
              <div>
                <div className="flex items-center gap-2 text-gray-900 font-bold text-base">
                  <FileSpreadsheet className="w-5 h-5 text-[#4B5F9B]" />
                  <span>Row-Level Inspection: {selectedBatch.file_name}</span>
                </div>
                <div className="text-xs text-gray-400 font-mono mt-0.5">Batch ID: {selectedBatch.id}</div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={exportErrorReportCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Report (CSV)</span>
                </button>
                <button
                  onClick={() => setSelectedBatch(null)}
                  className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Filter & Search Bar */}
            <div className="py-3 flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 shrink-0">
              <div className="flex items-center gap-2">
                <Filter className="w-4 h-4 text-gray-400" />
                <span className="text-xs font-semibold text-gray-600">Filter Status:</span>
                <select
                  value={rowStatusFilter}
                  onChange={e => setRowStatusFilter(e.target.value)}
                  className="border border-gray-200 rounded-lg px-2.5 py-1 text-xs outline-none focus:border-[#4B5F9B]"
                >
                  <option value="ALL">All Statuses ({batchRows.length})</option>
                  <option value="CREATED">CREATED</option>
                  <option value="UPDATED">UPDATED (Enriched)</option>
                  <option value="DUPLICATE_SKIPPED">DUPLICATE_SKIPPED</option>
                  <option value="NEEDS_REVIEW">NEEDS_REVIEW</option>
                  <option value="FAILED">FAILED</option>
                </select>
              </div>

              <div className="relative w-64">
                <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-gray-400" />
                <input
                  type="text"
                  placeholder="Search hotel name..."
                  value={rowSearchTerm}
                  onChange={e => setRowSearchTerm(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 border border-gray-200 rounded-lg text-xs outline-none focus:border-[#4B5F9B]"
                />
              </div>
            </div>

            {/* Rows Table */}
            <div className="overflow-y-auto py-2 flex-1">
              <table className="w-full text-left text-xs">
                <thead className="bg-gray-50 text-gray-600 font-semibold border-b border-gray-200 text-[11px] sticky top-0">
                  <tr>
                    <th className="px-4 py-2.5">Row</th>
                    <th className="px-4 py-2.5">Hotel Property</th>
                    <th className="px-4 py-2.5">Destination</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Match &amp; Details</th>
                    <th className="px-4 py-2.5 text-right">Review Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-gray-700 font-medium">
                  {batchRowsLoading ? (
                    <tr>
                      <td colSpan={6} className="text-center py-10 text-gray-400">Loading rows...</td>
                    </tr>
                  ) : filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="text-center py-10 text-gray-400">No rows matching the filter.</td>
                    </tr>
                  ) : (
                    filteredRows.map(r => (
                      <tr key={r.row_index} className="hover:bg-gray-50/70">
                        <td className="px-4 py-3 font-mono text-gray-400">#{r.row_index}</td>
                        <td className="px-4 py-3 font-semibold text-gray-900">{r.hotel_name}</td>
                        <td className="px-4 py-3 text-gray-500">{r.destination || "—"}</td>

                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              r.status === "CREATED"
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                : r.status === "UPDATED"
                                ? "bg-blue-50 text-blue-700 border border-blue-200"
                                : r.status === "DUPLICATE_SKIPPED"
                                ? "bg-gray-100 text-gray-600 border border-gray-200"
                                : r.status === "NEEDS_REVIEW"
                                ? "bg-amber-50 text-amber-700 border border-amber-200"
                                : "bg-red-50 text-red-700 border border-red-200"
                            }`}
                          >
                            {r.status}
                          </span>
                        </td>

                        <td className="px-4 py-3 max-w-sm">
                          {r.error_message ? (
                            <div className="text-red-600 text-[11px] font-medium">{r.error_message}</div>
                          ) : r.match_reasons && r.match_reasons.length > 0 ? (
                            <div className="space-y-0.5">
                              <div className="text-[11px] text-gray-700 font-medium">
                                Score: {r.match_score || 0}% ({r.match_confidence || "MODERATE"})
                              </div>
                              <div className="text-[10px] text-gray-400 truncate">
                                {r.match_reasons.join(" • ")}
                              </div>
                            </div>
                          ) : (
                            <span className="text-gray-400 text-[11px]">New Property</span>
                          )}
                        </td>

                        <td className="px-4 py-3 text-right">
                          {r.status === "NEEDS_REVIEW" ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                onClick={() => handleResolveReview(r.row_index, "APPROVED_NEW")}
                                className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] font-semibold cursor-pointer"
                                title="Approve as distinct new property"
                              >
                                Approve New
                              </button>
                              <button
                                onClick={() => handleResolveReview(r.row_index, "APPROVED_MERGE")}
                                className="px-2 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded text-[10px] font-semibold cursor-pointer"
                                title="Enrich existing hotel"
                              >
                                Merge
                              </button>
                              <button
                                onClick={() => handleResolveReview(r.row_index, "REJECTED")}
                                className="px-2 py-1 bg-gray-200 hover:bg-gray-300 text-gray-700 rounded text-[10px] font-semibold cursor-pointer"
                                title="Reject and skip duplicate"
                              >
                                Skip
                              </button>
                            </div>
                          ) : (
                            <span className="text-gray-400 text-[11px]">Settled</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 7. CUSTOM FIELDS MANAGER MODAL */}
      {isCustomFieldsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-4xl w-full p-6 shadow-2xl border border-gray-100 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
              <div className="flex items-center gap-2 text-gray-900 font-bold text-base">
                <Sliders className="w-5 h-5 text-[#4B5F9B]" />
                <span>Custom Hotel Fields Configuration</span>
              </div>
              <button
                onClick={() => {
                  setIsCustomFieldsModalOpen(false);
                  fetchLiveAdminData();
                }}
                className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <AdminCustomFieldsManager
              onShowToast={onShowToast}
              onFieldsUpdated={updated => setCustomFields(updated)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
