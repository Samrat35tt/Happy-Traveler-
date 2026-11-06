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
} from "lucide-react";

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

export function AdminDataUploadView({ onShowToast }: AdminDataUploadViewProps) {
  const [activeCategory, setActiveCategory] = useState<
    "Hotels" | "Destinations" | "Amenities" | "Hotel Images" | "Others"
  >("Hotels");

  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  // Real data state connected to Supabase
  const [uploadBatches, setUploadBatches] = useState<UploadBatch[]>([]);
  const [totalHotelsCount, setTotalHotelsCount] = useState<number>(0);

  // Fetch real data from Supabase via /api/admin/data
  const fetchLiveAdminData = useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await fetch("/api/admin/data");
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          setTotalHotelsCount(json.data.totalHotels || 0);
          if (Array.isArray(json.data.uploadBatches)) {
            setUploadBatches(json.data.uploadBatches);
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

  const processCsvFile = async (file: File) => {
    if (!file.name.endsWith(".csv")) {
      onShowToast("Please select a valid .csv file.");
      return;
    }

    setIsProcessing(true);
    const reader = new FileReader();

    reader.onload = async (event) => {
      try {
        const csvText = event.target?.result as string;
        const res = await fetch("/api/admin/data", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "upload_csv",
            fileName: file.name,
            category: activeCategory,
            csvContent: csvText,
          }),
        });

        const json = await res.json();
        setIsProcessing(false);

        if (json.success) {
          onShowToast(
            `File ${file.name} successfully imported! (${json.count || 0} hotels synchronized with Supabase & RAG engine)`
          );
          // Immediately refresh real Supabase records and batches
          await fetchLiveAdminData();
        } else {
          onShowToast(json.error || "Failed to process CSV file.");
        }
      } catch (err: any) {
        setIsProcessing(false);
        onShowToast(err.message || "Network error while uploading CSV.");
      }
    };

    reader.onerror = () => {
      setIsProcessing(false);
      onShowToast("Failed to read CSV file.");
    };

    reader.readAsText(file);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      processCsvFile(e.target.files[0]);
      e.target.value = ""; // Reset file input
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      processCsvFile(e.dataTransfer.files[0]);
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
          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#d4deec] hover:bg-[#ECF1F9] text-[#4B5F9B] rounded-xl text-xs font-semibold shadow-2xs transition-colors"
          title="Refresh Supabase data"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
          <span>Refresh Data</span>
        </button>
      </div>

      {/* 2. CATEGORY PILL TABS */}
      <div className="flex flex-wrap items-center gap-2">
        {(["Hotels", "Destinations", "Amenities", "Hotel Images", "Others"] as const).map((cat) => {
          const Icon =
            cat === "Hotels"
              ? Bed
              : cat === "Destinations"
              ? MapPin
              : cat === "Amenities"
              ? Sparkles
              : cat === "Hotel Images"
              ? ImageIcon
              : LayoutGrid;

          const isActive = activeCategory === cat;

          return (
            <button
              key={cat}
              onClick={() => setActiveCategory(cat)}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
                isActive
                  ? "bg-[#4B5F9B] text-white shadow-2xs"
                  : "bg-white border border-[#d4deec] text-[#4B5F9B] hover:bg-[#F5F3EF]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{cat}</span>
            </button>
          );
        })}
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
          {/* Cloud Icon in clean container */}
          <div className="w-14 h-14 rounded-2xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center mb-3 shadow-2xs">
            <UploadCloud className="w-7 h-7 stroke-[2]" />
          </div>

          <h3 className="text-base font-bold text-gray-900">
            Upload {activeCategory} Data (CSV)
          </h3>
          <p className="text-xs text-gray-500 mt-1 max-w-md">
            Drag and drop your HappyTraveler 19-column CSV file here, or click below to browse your computer.
          </p>

          {/* Hidden input & Choose CSV File button with generous padding and no overlap */}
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
            <span>{isProcessing ? "Processing CSV Import..." : "Choose CSV File"}</span>
          </label>

          <p className="text-[11px] text-gray-400 mt-3 font-medium">
            Supported format: CSV &nbsp;|&nbsp; Max file size: 50 MB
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
                <span>Use the official 19-column HappyTraveler format.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-[#4B5F9B] font-bold text-xs mt-0.5">✔</span>
                <span>Unverified policies must strictly be noted as &quot;Not yet verified&quot;.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-[#4B5F9B] font-bold text-xs mt-0.5">✔</span>
                <span>Editorial footer guide is preserved and halted before row 11.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-[#4B5F9B] font-bold text-xs mt-0.5">✔</span>
                <span>UTF-8 encoding with standard RFC 4180 quotation.</span>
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
            <span>Download Sample CSV Template</span>
          </a>
        </div>
      </div>

      {/* 4. ROW 2: 5 SUMMARY KPI CARDS (Real Supabase Metrics, Zero Overlap) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5 sm:gap-4">
        {/* Total Hotels */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-4.5 shadow-2xs flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center shrink-0">
            <Bed className="w-5 h-5 stroke-[2]" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xl sm:text-2xl font-bold text-gray-900 tracking-tight leading-none truncate">
              {totalHotelsCount.toLocaleString()}
            </div>
            <div className="text-[11.5px] text-gray-500 font-medium truncate mt-1">
              Total Hotels
            </div>
          </div>
        </div>

        {/* Upload Batches */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-4.5 shadow-2xs flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <Upload className="w-5 h-5 stroke-[2]" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xl sm:text-2xl font-bold text-gray-900 tracking-tight leading-none truncate">
              {totalBatches.toLocaleString()}
            </div>
            <div className="text-[11.5px] text-gray-500 font-medium truncate mt-1">
              Upload Batches
            </div>
          </div>
        </div>

        {/* Successfully Added */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-4.5 shadow-2xs flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5 stroke-[2]" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xl sm:text-2xl font-bold text-gray-900 tracking-tight leading-none truncate">
              {successfullyAdded.toLocaleString()}
            </div>
            <div className="text-[11.5px] text-gray-500 font-medium truncate mt-1">
              Successfully Added
            </div>
          </div>
        </div>

        {/* Updated */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-4.5 shadow-2xs flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-[#fef3c7] text-[#d97706] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5 stroke-[2]" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xl sm:text-2xl font-bold text-gray-900 tracking-tight leading-none truncate">
              {updatedCount.toLocaleString()}
            </div>
            <div className="text-[11.5px] text-gray-500 font-medium truncate mt-1">
              Updated
            </div>
          </div>
        </div>

        {/* Failed / Skipped */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-4.5 shadow-2xs flex items-center gap-3.5 min-w-0 col-span-2 sm:col-span-1">
          <div className="w-11 h-11 rounded-xl bg-[#fee2e2] text-[#ef4444] flex items-center justify-center shrink-0">
            <X className="w-5 h-5 stroke-[2.2]" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xl sm:text-2xl font-bold text-gray-900 tracking-tight leading-none truncate">
              {failedCount.toLocaleString()}
            </div>
            <div className="text-[11.5px] text-gray-500 font-medium truncate mt-1">
              Failed / Skipped
            </div>
          </div>
        </div>
      </div>

      {/* 5. ROW 3: Recent Uploads Table (Clean Full Width, Field Mapping Removed) */}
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
              Upload your 19-column HappyTraveler CSV file above to ingest hotel inventory and view live sync history.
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
                            onClick={() => onShowToast(`Viewing details for ${batch.file_name}`)}
                            className="p-1.5 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
                            title="View Details"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => onShowToast(`Options for ${batch.file_name}`)}
                            className="p-1.5 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
                            title="More options"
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
        )}
      </div>
    </div>
  );
}
