"use client";

import React, { useState } from "react";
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
  ChevronDown,
  ArrowRight,
  Upload,
  Sliders,
} from "lucide-react";

interface AdminDataUploadViewProps {
  onShowToast: (msg: string) => void;
}

export function AdminDataUploadView({ onShowToast }: AdminDataUploadViewProps) {
  const [activeCategory, setActiveCategory] = useState<
    "Hotels" | "Destinations" | "Amenities" | "Hotel Images" | "Others"
  >("Hotels");

  const [isProcessing, setIsProcessing] = useState(false);

  // Field mapping state conforming strictly to HappyTraveler 19-column family format
  const [fieldMappings, setFieldMappings] = useState([
    { csvField: "Hotel", systemField: "Hotel Name" },
    { csvField: "HappyTraveler Category", systemField: "Category (Resort / Villa / Hotel)" },
    { csvField: "Happy's Best For", systemField: "Best For (Target Audience)" },
    { csvField: "Family Capacity / Room Setup", systemField: "Room Setup & Capacity" },
    { csvField: "Connecting Rooms", systemField: "Connecting Rooms Policy" },
    { csvField: "Kitchen", systemField: "Kitchen (Full / Kitchenette / None)" },
    { csvField: "Laundry", systemField: "Laundry (In-Unit / Shared / None)" },
    { csvField: "Kids Club / Ages", systemField: "Kids Club & Age Eligibility" },
    { csvField: "Teen Activities", systemField: "Teen Activities & Facilities" },
    { csvField: "Baby Gear / Childcare", systemField: "Baby Gear & Childcare Options" },
    { csvField: "Pools / Water Features", systemField: "Pools & Water Features" },
    { csvField: "Accessibility", systemField: "ADA & Accessibility" },
    { csvField: "Theme Park Transportation", systemField: "Theme Park Shuttle / Transit" },
    { csvField: "Airport / Car Seat Info", systemField: "Airport & Car Seat Transit" },
    { csvField: "Dining / Allergy Info", systemField: "Dining & Allergy Accommodations" },
    { csvField: "Must Confirm Before Booking", systemField: "Must Confirm Family Checklist" },
    { csvField: "Primary Official Source", systemField: "Primary Official Source URL" },
    { csvField: "Additional Official Source", systemField: "Additional Source URL" },
    { csvField: "Last Verified", systemField: "Last Verified Date" },
  ]);

  // Recent Uploads matching screenshot
  const [recentUploads, setRecentUploads] = useState([
    {
      id: 1,
      fileName: "hotels_orlando.csv",
      type: "Hotels",
      typeColor: "bg-[#ECF1F9] text-[#4B5F9B]",
      records: "3,200",
      status: "Completed",
      statusBadge: "bg-[#ECF1F9] text-[#4B5F9B]",
      statusDot: "bg-[#4B5F9B]",
      uploadedBy: "Admin",
      dateTime: "Nov 6, 2026, 10:24 AM",
    },
    {
      id: 2,
      fileName: "hotels_miami.csv",
      type: "Hotels",
      typeColor: "bg-[#ECF1F9] text-[#4B5F9B]",
      records: "2,480",
      status: "Completed",
      statusBadge: "bg-[#ECF1F9] text-[#4B5F9B]",
      statusDot: "bg-[#4B5F9B]",
      uploadedBy: "Admin",
      dateTime: "Nov 4, 2026, 4:10 PM",
    },
    {
      id: 3,
      fileName: "destinations_us.csv",
      type: "Destinations",
      typeColor: "bg-[#f3e8ff] text-[#7e22ce]",
      records: "120",
      status: "Completed",
      statusBadge: "bg-[#ECF1F9] text-[#4B5F9B]",
      statusDot: "bg-[#4B5F9B]",
      uploadedBy: "Admin",
      dateTime: "Nov 2, 2026, 11:32 AM",
    },
    {
      id: 4,
      fileName: "hotels_update.csv",
      type: "Hotels",
      typeColor: "bg-[#ECF1F9] text-[#4B5F9B]",
      records: "980",
      status: "Updated",
      statusBadge: "bg-[#fef3c7] text-[#92400e]",
      statusDot: "bg-[#d97706]",
      uploadedBy: "Admin",
      dateTime: "Oct 30, 2026, 2:18 PM",
    },
    {
      id: 5,
      fileName: "hotels_bulk.csv",
      type: "Hotels",
      typeColor: "bg-[#ECF1F9] text-[#4B5F9B]",
      records: "40",
      status: "Failed",
      statusBadge: "bg-[#fee2e2] text-[#b91c1c]",
      statusDot: "bg-[#ef4444]",
      uploadedBy: "Admin",
      dateTime: "Oct 28, 2026, 9:07 AM",
    },
  ]);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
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
              csvContent: csvText,
            }),
          });
          const json = await res.json();
          setIsProcessing(false);

          if (json.success) {
            const newUpload = {
              id: recentUploads.length + 1,
              fileName: file.name,
              type: activeCategory,
              typeColor: "bg-[#ECF1F9] text-[#4B5F9B]",
              records: String(json.count || "1,520"),
              status: "Completed",
              statusBadge: "bg-[#ECF1F9] text-[#4B5F9B]",
              statusDot: "bg-[#4B5F9B]",
              uploadedBy: "Admin",
              dateTime: "Just now",
            };
            setRecentUploads([newUpload, ...recentUploads]);
            onShowToast(`File ${file.name} successfully imported! (${json.count || 0} hotels synchronized with RAG engine)`);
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
    }
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-200 font-sans">
      {/* 1. TOP TITLE */}
      <div>
        <h1 className="text-2xl sm:text-[26px] font-bold text-[#4B5F9B] tracking-tight leading-tight">
          Data Upload (CSV)
        </h1>
        <p className="text-xs sm:text-[13px] text-[#4B5F9B]/75 mt-0.5">
          Bulk upload and manage hotels, destinations, and related data.
        </p>
      </div>

      {/* 2. CATEGORY PILL TABS */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => setActiveCategory("Hotels")}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
            activeCategory === "Hotels"
              ? "bg-[#4B5F9B] text-white shadow-2xs"
              : "bg-white border border-[#d4deec] text-[#4B5F9B] hover:bg-[#F5F3EF]"
          }`}
        >
          <Bed className="w-3.5 h-3.5" />
          <span>Hotels</span>
        </button>

        <button
          onClick={() => setActiveCategory("Destinations")}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
            activeCategory === "Destinations"
              ? "bg-[#4B5F9B] text-white shadow-2xs"
              : "bg-white border border-[#d4deec] text-[#4B5F9B] hover:bg-[#F5F3EF]"
          }`}
        >
          <MapPin className="w-3.5 h-3.5" />
          <span>Destinations</span>
        </button>

        <button
          onClick={() => setActiveCategory("Amenities")}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
            activeCategory === "Amenities"
              ? "bg-[#4B5F9B] text-white shadow-2xs"
              : "bg-white border border-[#d4deec] text-[#4B5F9B] hover:bg-[#F5F3EF]"
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Amenities</span>
        </button>

        <button
          onClick={() => setActiveCategory("Hotel Images")}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
            activeCategory === "Hotel Images"
              ? "bg-[#4B5F9B] text-white shadow-2xs"
              : "bg-white border border-[#d4deec] text-[#4B5F9B] hover:bg-[#F5F3EF]"
          }`}
        >
          <ImageIcon className="w-3.5 h-3.5" />
          <span>Hotel Images</span>
        </button>

        <button
          onClick={() => setActiveCategory("Others")}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
            activeCategory === "Others"
              ? "bg-[#4B5F9B] text-white shadow-2xs"
              : "bg-white border border-[#d4deec] text-[#4B5F9B] hover:bg-[#F5F3EF]"
          }`}
        >
          <LayoutGrid className="w-3.5 h-3.5" />
          <span>Others</span>
        </button>
      </div>

      {/* 3. ROW 1: Upload Box (Left) & CSV Guidelines (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Drag and Drop Upload Card (8 cols) */}
        <div className="lg:col-span-8 bg-white rounded-2xl border-2 border-dashed border-[#d4deec] bg-[#ECF1F9]/30 p-8 text-center flex flex-col items-center justify-center min-h-[220px]">
          {/* Cloud Icon */}
          <div className="w-12 h-12 rounded-full bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center mb-2">
            <UploadCloud className="w-7 h-7 stroke-[1.8]" />
          </div>

          <h3 className="text-sm sm:text-base font-bold text-gray-900">
            Upload Hotel Data (CSV)
          </h3>
          <p className="text-xs text-gray-500 mt-0.5">
            Drag and drop your CSV file here, or click to browse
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
            className={`mt-4 inline-flex items-center gap-2 bg-[#4B5F9B] hover:bg-[#3d4e80] text-white text-xs font-bold px-4.5 py-2.5 rounded-xl cursor-pointer shadow-xs transition-colors ${
              isProcessing ? "opacity-60 pointer-events-none" : ""
            }`}
          >
            <Upload className="w-3.5 h-3.5 stroke-[2.2]" />
            <span>{isProcessing ? "Processing CSV..." : "Choose CSV File"}</span>
          </label>

          <p className="text-[11px] text-gray-400 mt-3 font-medium">
            Supported format: CSV &nbsp;|&nbsp; Max file size: 50 MB
          </p>
        </div>

        {/* Right: CSV Guidelines Card (4 cols) */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-[#d4deec] p-5 shadow-2xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-3 text-xs sm:text-sm font-bold text-gray-900">
              <FileSpreadsheet className="w-4.5 h-4.5 text-[#4B5F9B]" />
              <span>CSV Guidelines</span>
            </div>

            <ul className="space-y-2 text-xs text-gray-600">
              <li className="flex items-start gap-2">
                <span className="text-[#4B5F9B] font-bold text-xs">✔</span>
                <span>Use HappyTraveler 19-column family format (Best For, Kids Club, Kitchen, Laundry, Shuttles, etc.).</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-[#4B5F9B] font-bold text-xs">✔</span>
                <span>Unverified policies must strictly be noted as &quot;Not yet verified&quot;.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-[#4B5F9B] font-bold text-xs">✔</span>
                <span>Editorial footer guide is preserved and automatically halted before row 11.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-[#4B5F9B] font-bold text-xs">✔</span>
                <span>UTF-8 encoding with standard RFC 4180 quotation.</span>
              </li>
            </ul>
          </div>

          <a
            href="/sample-data/HappyTraveler_Family_Hotels_Template.csv"
            download="HappyTraveler_Family_Hotels_Template.csv"
            onClick={() => onShowToast("Downloading HappyTraveler_Family_Hotels_Template.csv")}
            className="mt-4 flex items-center justify-center gap-2 w-full bg-white border border-[#4B5F9B] text-[#4B5F9B] hover:bg-[#ECF1F9] py-2 rounded-xl text-xs font-semibold shadow-2xs transition-colors"
          >
            <Download className="w-3.5 h-3.5 stroke-[2.2]" />
            <span>Download Sample CSV Template</span>
          </a>
        </div>
      </div>

      {/* 4. ROW 2: 5 SUMMARY KPI CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {/* Total Hotels */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-4 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center shrink-0">
            <Bed className="w-5 h-5 stroke-[2]" />
          </div>
          <div>
            <div className="text-[22px] font-bold text-gray-900 tracking-tight leading-none">
              12,480
            </div>
            <div className="text-[11.5px] text-gray-500 mt-1">Total Hotels</div>
          </div>
        </div>

        {/* Upload Batches */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-4 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <Upload className="w-5 h-5 stroke-[2]" />
          </div>
          <div>
            <div className="text-[22px] font-bold text-gray-900 tracking-tight leading-none">
              24
            </div>
            <div className="text-[11.5px] text-gray-500 mt-1">Upload Batches</div>
          </div>
        </div>

        {/* Successfully Added */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-4 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5 stroke-[2]" />
          </div>
          <div>
            <div className="text-[22px] font-bold text-gray-900 tracking-tight leading-none">
              12,120
            </div>
            <div className="text-[11.5px] text-gray-500 mt-1">Successfully Added</div>
          </div>
        </div>

        {/* Updated */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-4 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#fef3c7] text-[#d97706] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5 stroke-[2]" />
          </div>
          <div>
            <div className="text-[22px] font-bold text-gray-900 tracking-tight leading-none">
              320
            </div>
            <div className="text-[11.5px] text-gray-500 mt-1">Updated</div>
          </div>
        </div>

        {/* Failed / Skipped */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-4 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#fee2e2] text-[#ef4444] flex items-center justify-center shrink-0">
            <X className="w-5 h-5 stroke-[2.2]" />
          </div>
          <div>
            <div className="text-[22px] font-bold text-gray-900 tracking-tight leading-none">
              40
            </div>
            <div className="text-[11.5px] text-gray-500 mt-1">Failed / Skipped</div>
          </div>
        </div>
      </div>

      {/* 5. ROW 3: Recent Uploads Table (Left, 8 cols) & Field Mapping (Right, 4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Recent Uploads (8 cols) */}
        <div className="lg:col-span-8 bg-white rounded-2xl border border-[#d4deec] p-4.5 shadow-2xs">
          <h2 className="text-xs sm:text-sm font-bold text-gray-900 mb-3">
            Recent Uploads
          </h2>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[650px]">
              <thead>
                <tr className="border-b border-gray-100 text-[10.5px] uppercase font-bold text-gray-400">
                  <th className="pb-2 font-semibold w-6">#</th>
                  <th className="pb-2 font-semibold">File Name</th>
                  <th className="pb-2 font-semibold">Type</th>
                  <th className="pb-2 font-semibold text-right">Records</th>
                  <th className="pb-2 font-semibold text-center">Status</th>
                  <th className="pb-2 font-semibold">Uploaded By</th>
                  <th className="pb-2 font-semibold">Date & Time</th>
                  <th className="pb-2 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {recentUploads.map((row) => (
                  <tr key={row.id} className="hover:bg-gray-50/70 transition-colors">
                    <td className="py-2.5 text-gray-400 font-bold text-[11px]">{row.id}</td>
                    <td className="py-2.5 font-semibold text-gray-900 text-[11.5px]">
                      {row.fileName}
                    </td>
                    <td className="py-2.5">
                      <span className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold ${row.typeColor}`}>
                        {row.type}
                      </span>
                    </td>
                    <td className="py-2.5 text-right font-bold text-gray-900 text-[11px]">
                      {row.records}
                    </td>
                    <td className="py-2.5 text-center">
                      <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${row.statusBadge}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${row.statusDot}`} />
                        <span>{row.status}</span>
                      </span>
                    </td>
                    <td className="py-2.5 text-gray-600 text-[11px]">{row.uploadedBy}</td>
                    <td className="py-2.5 text-gray-500 text-[11px] whitespace-nowrap">
                      {row.dateTime}
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="flex items-center justify-end gap-1 text-gray-400">
                        <button
                          onClick={() => onShowToast(`Viewing details for ${row.fileName}`)}
                          className="p-1 hover:text-gray-700 rounded-md"
                          title="View Details"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => onShowToast(`Options for ${row.fileName}`)}
                          className="p-1 hover:text-gray-700 rounded-md"
                          title="More options"
                        >
                          <MoreHorizontal className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Field Mapping (Optional) Card (4 cols) */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-[#d4deec] p-4.5 shadow-2xs">
          <div className="flex items-center gap-2 mb-1">
            <Sliders className="w-4 h-4 text-[#4B5F9B]" />
            <h2 className="text-xs sm:text-sm font-bold text-gray-900">
              Field Mapping (Optional)
            </h2>
          </div>
          <p className="text-[11px] text-gray-500 mb-3.5">
            Map your CSV columns to system fields.
          </p>

          <div className="space-y-2.5">
            {fieldMappings.map((item, idx) => (
              <div key={idx} className="flex items-center justify-between gap-2 text-xs">
                {/* Source Field */}
                <div className="flex-1 bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 flex items-center justify-between text-[11px] text-gray-800 font-medium">
                  <span className="truncate">{item.csvField}</span>
                  <ChevronDown className="w-3 h-3 text-gray-400 ml-1 shrink-0" />
                </div>

                {/* Arrow */}
                <ArrowRight className="w-3.5 h-3.5 text-gray-400 shrink-0" />

                {/* Destination Field */}
                <div className="flex-1 bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 flex items-center justify-between text-[11px] text-gray-800 font-medium">
                  <span className="truncate">{item.systemField}</span>
                  <ChevronDown className="w-3 h-3 text-gray-400 ml-1 shrink-0" />
                </div>
              </div>
            ))}
          </div>

          <button
            onClick={() => onShowToast("Field mappings saved successfully!")}
            className="w-full mt-4 bg-[#ECF1F9] text-[#4B5F9B] hover:bg-[#d8e3f5] text-xs font-bold py-2 rounded-xl transition-colors"
          >
            Save Field Mappings
          </button>
        </div>
      </div>
    </div>
  );
}
