"use client";

import React, { useState, useEffect } from "react";
import {
  Sliders,
  Plus,
  CheckCircle2,
  AlertCircle,
  ToggleLeft,
  ToggleRight,
  HelpCircle,
  Sparkles,
  Tag,
  Hash,
  Type,
  Calendar,
  Globe,
  Mail,
  List,
  CheckSquare,
  X,
  Save,
} from "lucide-react";
import { CustomFieldDefinition, CustomFieldType } from "@/lib/hotels/types";

interface AdminCustomFieldsManagerProps {
  onShowToast: (msg: string) => void;
  onFieldsUpdated?: (fields: CustomFieldDefinition[]) => void;
}

const TYPE_ICONS: Record<CustomFieldType, any> = {
  TEXT: Type,
  LONG_TEXT: Type,
  NUMBER: Hash,
  BOOLEAN: CheckSquare,
  DATE: Calendar,
  URL: Globe,
  EMAIL: Mail,
  DROPDOWN: List,
  MULTI_SELECT: Tag,
};

export function AdminCustomFieldsManager({
  onShowToast,
  onFieldsUpdated,
}: AdminCustomFieldsManagerProps) {
  const [fields, setFields] = useState<CustomFieldDefinition[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  // New field form state
  const [newField, setNewField] = useState<{
    displayName: string;
    key: string;
    description: string;
    fieldType: CustomFieldType;
    isRequired: boolean;
    defaultValue: string;
    placeholder: string;
    options: string;
  }>({
    displayName: "",
    key: "",
    description: "",
    fieldType: "TEXT",
    isRequired: false,
    defaultValue: "",
    placeholder: "",
    options: "",
  });

  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchFields = async () => {
    try {
      setIsLoading(true);
      const res = await fetch("/api/admin/data?view=custom_fields", {
        headers: {
          "x-admin-auth": "authenticated_super_admin",
          Authorization: "Bearer authenticated_super_admin",
        },
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.customFields)) {
          setFields(json.customFields);
          if (onFieldsUpdated) onFieldsUpdated(json.customFields);
        }
      }
    } catch (e) {
      console.error("[Fetch custom fields error]:", e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchFields();
  }, []);

  const handleToggleActive = async (id: string) => {
    try {
      const res = await fetch("/api/admin/data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-auth": "authenticated_super_admin",
          Authorization: "Bearer authenticated_super_admin",
        },
        body: JSON.stringify({
          action: "toggle_custom_field",
          id,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setFields(prev =>
          prev.map(f => (f.id === id ? { ...f, isActive: json.isActive } : f))
        );
        onShowToast(`Field ${json.isActive ? "activated" : "deactivated"} successfully.`);
      } else {
        onShowToast(json.error || "Failed to update field status.");
      }
    } catch (e: any) {
      onShowToast(e.message || "Failed to toggle field.");
    }
  };

  const handleCreateField = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newField.displayName.trim()) {
      onShowToast("Display Name is required.");
      return;
    }

    setIsSubmitting(true);
    try {
      const parsedOptions =
        newField.fieldType === "DROPDOWN" || newField.fieldType === "MULTI_SELECT"
          ? newField.options
              .split(/[\n,]/)
              .map(s => s.trim())
              .filter(Boolean)
          : [];

      const res = await fetch("/api/admin/data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-auth": "authenticated_super_admin",
          Authorization: "Bearer authenticated_super_admin",
        },
        body: JSON.stringify({
          action: "save_custom_field",
          field: {
            displayName: newField.displayName.trim(),
            key: newField.key.trim() || undefined,
            description: newField.description.trim() || undefined,
            fieldType: newField.fieldType,
            isRequired: newField.isRequired,
            placeholder: newField.placeholder.trim() || undefined,
            defaultValue: newField.defaultValue.trim() || undefined,
            options: parsedOptions,
            sortOrder: fields.length + 1,
            isActive: true,
          },
        }),
      });

      const json = await res.json();
      if (json.success && json.definition) {
        onShowToast(`Custom field "${json.definition.displayName}" created!`);
        setIsAddModalOpen(false);
        setNewField({
          displayName: "",
          key: "",
          description: "",
          fieldType: "TEXT",
          isRequired: false,
          defaultValue: "",
          placeholder: "",
          options: "",
        });
        await fetchFields();
      } else {
        onShowToast(json.error || "Failed to save custom field.");
      }
    } catch (err: any) {
      onShowToast(err.message || "Error creating field.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-gray-200/80 shadow-2xs">
        <div>
          <div className="flex items-center gap-2">
            <Sliders className="w-5 h-5 text-[#4B5F9B]" />
            <h2 className="text-lg font-bold text-gray-900">
              Dynamic Hotel Custom Fields
            </h2>
          </div>
          <p className="text-xs text-gray-500 mt-1">
            Define dynamic attributes that automatically populate hotel registration, CSV/Excel column mapping, filters, and smart data merging.
          </p>
        </div>

        <button
          onClick={() => setIsAddModalOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2 bg-[#4B5F9B] hover:bg-[#3d4e80] text-white rounded-xl text-xs font-semibold shadow-xs transition-all active:scale-[0.98] cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Add Custom Field</span>
        </button>
      </div>

      {/* Fields List Table */}
      <div className="bg-white rounded-2xl border border-gray-200/80 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#ECF1F9]/60 text-gray-600 font-semibold border-b border-gray-200 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="px-5 py-3.5">Field Name &amp; Key</th>
                <th className="px-4 py-3.5">Type</th>
                <th className="px-4 py-3.5">Required</th>
                <th className="px-4 py-3.5">Configuration &amp; Options</th>
                <th className="px-4 py-3.5 text-center">Status</th>
                <th className="px-5 py-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 font-medium text-gray-700">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="text-center py-10 text-gray-400">
                    Loading custom fields...
                  </td>
                </tr>
              ) : fields.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-10 text-gray-400">
                    No custom fields defined yet. Click "Add Custom Field" to create one.
                  </td>
                </tr>
              ) : (
                fields.map((f) => {
                  const Icon = TYPE_ICONS[f.fieldType] || Type;
                  return (
                    <tr
                      key={f.id}
                      className={`hover:bg-[#F8FAFC] transition-colors ${
                        !f.isActive ? "opacity-60 bg-gray-50/50" : ""
                      }`}
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-gray-900">{f.displayName}</div>
                        <div className="text-[11px] text-gray-400 font-mono">
                          key: {f.key}
                        </div>
                        {f.description && (
                          <div className="text-[11px] text-gray-500 mt-0.5 max-w-xs truncate">
                            {f.description}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3.5">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 text-[#4B5F9B] border border-blue-100 text-[11px] font-semibold">
                          <Icon className="w-3.5 h-3.5" />
                          <span>{f.fieldType}</span>
                        </span>
                      </td>

                      <td className="px-4 py-3.5">
                        {f.isRequired ? (
                          <span className="text-amber-700 font-semibold text-[11px] bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                            Required
                          </span>
                        ) : (
                          <span className="text-gray-400 text-[11px]">Optional</span>
                        )}
                      </td>

                      <td className="px-4 py-3.5">
                        {f.options && f.options.length > 0 ? (
                          <div className="flex flex-wrap gap-1 max-w-xs">
                            {f.options.slice(0, 3).map((opt, idx) => (
                              <span
                                key={idx}
                                className="px-2 py-0.5 rounded bg-gray-100 text-gray-700 text-[10px]"
                              >
                                {opt}
                              </span>
                            ))}
                            {f.options.length > 3 && (
                              <span className="text-[10px] text-gray-400 self-center">
                                +{f.options.length - 3} more
                              </span>
                            )}
                          </div>
                        ) : f.placeholder ? (
                          <span className="text-gray-400 italic text-[11px]">
                            "{f.placeholder}"
                          </span>
                        ) : (
                          <span className="text-gray-400 text-[11px]">—</span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 text-center">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                            f.isActive
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : "bg-gray-100 text-gray-500 border border-gray-200"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              f.isActive ? "bg-emerald-500" : "bg-gray-400"
                            }`}
                          />
                          <span>{f.isActive ? "Active" : "Inactive"}</span>
                        </span>
                      </td>

                      <td className="px-5 py-3.5 text-right">
                        <button
                          onClick={() => handleToggleActive(f.id)}
                          className="inline-flex items-center gap-1.5 text-xs text-[#4B5F9B] hover:text-[#3d4e80] font-semibold cursor-pointer"
                        >
                          {f.isActive ? (
                            <>
                              <ToggleRight className="w-5 h-5 text-emerald-600" />
                              <span>Deactivate</span>
                            </>
                          ) : (
                            <>
                              <ToggleLeft className="w-5 h-5 text-gray-400" />
                              <span>Activate</span>
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* CREATE CUSTOM FIELD MODAL */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-gray-100">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2 text-gray-900 font-bold text-base">
                <Sliders className="w-5 h-5 text-[#4B5F9B]" />
                <span>Create New Custom Hotel Field</span>
              </div>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateField} className="mt-4 space-y-3.5 text-xs">
              <div>
                <label className="font-semibold text-gray-700 block mb-1">
                  Field Display Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. EV Charging Stations"
                  value={newField.displayName}
                  onChange={(e) => {
                    const name = e.target.value;
                    const autoKey = name
                      .toLowerCase()
                      .replace(/[^a-z0-9]/g, "_")
                      .replace(/_+/g, "_");
                    setNewField({
                      ...newField,
                      displayName: name,
                      key: newField.key === "" ? autoKey : newField.key,
                    });
                  }}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#4B5F9B]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">
                    Internal Key * (auto-generated)
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="ev_charging"
                    value={newField.key}
                    onChange={(e) => setNewField({ ...newField, key: e.target.value })}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs font-mono outline-none focus:border-[#4B5F9B]"
                  />
                </div>

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">
                    Field Data Type *
                  </label>
                  <select
                    value={newField.fieldType}
                    onChange={(e) =>
                      setNewField({ ...newField, fieldType: e.target.value as CustomFieldType })
                    }
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#4B5F9B]"
                  >
                    <option value="TEXT">TEXT (Single line)</option>
                    <option value="LONG_TEXT">LONG TEXT (Paragraph)</option>
                    <option value="NUMBER">NUMBER</option>
                    <option value="BOOLEAN">BOOLEAN (Yes/No)</option>
                    <option value="DATE">DATE (YYYY-MM-DD)</option>
                    <option value="URL">URL</option>
                    <option value="EMAIL">EMAIL</option>
                    <option value="DROPDOWN">DROPDOWN (Single Select)</option>
                    <option value="MULTI_SELECT">MULTI SELECT</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-semibold text-gray-700 block mb-1">
                  Description / Tooltip
                </label>
                <input
                  type="text"
                  placeholder="Help text for administrators during data entry"
                  value={newField.description}
                  onChange={(e) => setNewField({ ...newField, description: e.target.value })}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs outline-none focus:border-[#4B5F9B]"
                />
              </div>

              {(newField.fieldType === "DROPDOWN" || newField.fieldType === "MULTI_SELECT") && (
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">
                    Dropdown / Selection Options (comma or line separated) *
                  </label>
                  <textarea
                    rows={3}
                    placeholder="Tesla Supercharger, Level 2 J1772, None, Unknown"
                    value={newField.options}
                    onChange={(e) => setNewField({ ...newField, options: e.target.value })}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs outline-none focus:border-[#4B5F9B]"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">
                    Input Placeholder
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Select charging option"
                    value={newField.placeholder}
                    onChange={(e) => setNewField({ ...newField, placeholder: e.target.value })}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs outline-none focus:border-[#4B5F9B]"
                  />
                </div>

                <div className="flex items-center pt-5">
                  <label className="flex items-center gap-2 cursor-pointer font-semibold text-gray-700">
                    <input
                      type="checkbox"
                      checked={newField.isRequired}
                      onChange={(e) => setNewField({ ...newField, isRequired: e.target.checked })}
                      className="rounded border-gray-300 text-[#4B5F9B] focus:ring-[#4B5F9B] w-4 h-4"
                    />
                    <span>Mark as Required Field</span>
                  </label>
                </div>
              </div>

              <div className="mt-6 flex items-center justify-end gap-3 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 border border-gray-200 rounded-xl font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || !newField.displayName.trim()}
                  className="inline-flex items-center gap-2 px-5 py-2 bg-[#4B5F9B] hover:bg-[#3d4e80] disabled:opacity-50 text-white rounded-xl font-semibold cursor-pointer shadow-xs"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSubmitting ? "Saving..." : "Create Field"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
