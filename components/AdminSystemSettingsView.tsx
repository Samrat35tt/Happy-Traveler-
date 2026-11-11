"use client";

import React, { useState } from "react";
import {
  Users,
  Shield,
  Settings,
  Key,
  Lock,
  Database,
  BellRing,
  CheckCircle2,
  Save,
  Plus,
  Sliders,
} from "lucide-react";
import { AdminUsersManagement } from "./AdminUsersManagement";
import { AdminCustomFieldsManager } from "./AdminCustomFieldsManager";

interface AdminSystemSettingsViewProps {
  onShowToast: (msg: string) => void;
  defaultSubTab?: "users" | "roles" | "security" | "custom_fields";
}

export function AdminSystemSettingsView({
  onShowToast,
  defaultSubTab = "users",
}: AdminSystemSettingsViewProps) {
  const [subTab, setSubTab] = useState<"users" | "roles" | "security" | "custom_fields">(defaultSubTab);

  // Security & platform state toggles
  const [twoFactorEnforced, setTwoFactorEnforced] = useState(true);
  const [sessionTimeoutMinutes, setSessionTimeoutMinutes] = useState("30");
  const [autoVerifyHotels, setAutoVerifyHotels] = useState(false);
  const [dataRetentionDays, setDataRetentionDays] = useState("365");

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* 1. Header with Title & Setting Tabs */}
      <div className="border-b border-gray-200/90 pb-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 tracking-tight">
              System Settings
            </h1>
            <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
              Manage user access permissions, security policies, and administrative credentials.
            </p>
          </div>

          <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-[#ECF1F9] border border-[#d4deec] rounded-full text-xs font-semibold text-[#4B5F9B] self-start sm:self-auto">
            <span className="w-2 h-2 rounded-full bg-[#4B5F9B] animate-pulse" />
            <span>All Systems Healthy</span>
          </span>
        </div>

        {/* 2. Top Sub-Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-2 mt-4">
          <button
            onClick={() => setSubTab("users")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
              subTab === "users"
                ? "bg-[#4B5F9B] text-white shadow-xs"
                : "bg-white text-gray-700 border border-[#d4deec] hover:bg-[#ECF1F9]"
            }`}
          >
            <Users className="w-4 h-4" />
            <span>User Access &amp; Management</span>
          </button>

          <button
            onClick={() => setSubTab("roles")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
              subTab === "roles"
                ? "bg-[#4B5F9B] text-white shadow-xs"
                : "bg-white text-gray-700 border border-[#d4deec] hover:bg-[#ECF1F9]"
            }`}
          >
            <Shield className="w-4 h-4" />
            <span>Roles &amp; Permissions</span>
          </button>

          <button
            onClick={() => setSubTab("security")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
              subTab === "security"
                ? "bg-[#4B5F9B] text-white shadow-xs"
                : "bg-white text-gray-700 border border-[#d4deec] hover:bg-[#ECF1F9]"
            }`}
          >
            <Settings className="w-4 h-4" />
            <span>Security &amp; API Configuration</span>
          </button>

          <button
            onClick={() => setSubTab("custom_fields")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
              subTab === "custom_fields"
                ? "bg-[#4B5F9B] text-white shadow-xs"
                : "bg-white text-gray-700 border border-[#d4deec] hover:bg-[#ECF1F9]"
            }`}
          >
            <Sliders className="w-4 h-4" />
            <span>Custom Hotel Fields</span>
          </button>
        </div>
      </div>

      {/* 3. Sub-Tab 0: CUSTOM HOTEL FIELDS */}
      {subTab === "custom_fields" && (
        <AdminCustomFieldsManager onShowToast={onShowToast} />
      )}

      {/* 3. Sub-Tab 1: USER ACCESS & MANAGEMENT (EXACT SCREEN FROM IMAGE) */}
      {subTab === "users" && (
        <div>
          <AdminUsersManagement />
        </div>
      )}

      {/* 4. Sub-Tab 2: ROLES & PERMISSIONS */}
      {subTab === "roles" && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-[#d4deec] p-6 shadow-2xs">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-bold text-gray-900">
                  Role Permission Matrix
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Define granular access privileges for internal staff and external partners.
                </p>
              </div>

              <button
                onClick={() => onShowToast("Role permissions changes saved successfully")}
                className="flex items-center gap-1.5 bg-[#4B5F9B] hover:bg-[#3d4e80] text-white text-xs font-bold px-4 py-2 rounded-xl transition-colors"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Permissions</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[700px]">
                <thead>
                  <tr className="border-b border-gray-200 bg-gray-50/75 text-gray-500 font-semibold text-[11px] uppercase tracking-wider">
                    <th className="py-3 px-4">Role Name</th>
                    <th className="py-3 px-4 text-center">Manage Hotels</th>
                    <th className="py-3 px-4 text-center">Manage Users</th>
                    <th className="py-3 px-4 text-center">CSV Bulk Upload</th>
                    <th className="py-3 px-4 text-center">View Analytics</th>
                    <th className="py-3 px-4 text-center">System Settings</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {[
                    {
                      role: "Super Admin",
                      desc: "Full administrative governance",
                      manageHotels: true,
                      manageUsers: true,
                      csvUpload: true,
                      viewReports: true,
                      systemSettings: true,
                    },
                    {
                      role: "Hotel Verification Lead",
                      desc: "Verifies hotel specs & kids club policies",
                      manageHotels: true,
                      manageUsers: false,
                      csvUpload: true,
                      viewReports: true,
                      systemSettings: false,
                    },
                    {
                      role: "Support Specialist",
                      desc: "Assists users & reviews search queries",
                      manageHotels: false,
                      manageUsers: true,
                      csvUpload: false,
                      viewReports: false,
                      systemSettings: false,
                    },
                    {
                      role: "Executive Analyst",
                      desc: "Reviews executive reports & market trends",
                      manageHotels: false,
                      manageUsers: false,
                      csvUpload: false,
                      viewReports: true,
                      systemSettings: false,
                    },
                  ].map((item, idx) => (
                    <tr key={idx} className="hover:bg-gray-50/70 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-gray-900 text-xs">{item.role}</div>
                        <div className="text-[11px] text-gray-400 mt-0.5">{item.desc}</div>
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <input
                          type="checkbox"
                          defaultChecked={item.manageHotels}
                          className="w-4 h-4 accent-[#4B5F9B] rounded cursor-pointer"
                        />
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <input
                          type="checkbox"
                          defaultChecked={item.manageUsers}
                          className="w-4 h-4 accent-[#4B5F9B] rounded cursor-pointer"
                        />
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <input
                          type="checkbox"
                          defaultChecked={item.csvUpload}
                          className="w-4 h-4 accent-[#4B5F9B] rounded cursor-pointer"
                        />
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <input
                          type="checkbox"
                          defaultChecked={item.viewReports}
                          className="w-4 h-4 accent-[#4B5F9B] rounded cursor-pointer"
                        />
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <input
                          type="checkbox"
                          defaultChecked={item.systemSettings}
                          className="w-4 h-4 accent-[#4B5F9B] rounded cursor-pointer"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 5. Sub-Tab 3: SECURITY & API CONFIGURATION */}
      {subTab === "security" && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-[#d4deec] p-6 shadow-2xs space-y-6">
            <div>
              <h3 className="text-base font-bold text-gray-900">
                Security & Authentication Policies
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Configure platform security, multi-factor authentication, and data governance.
              </p>
            </div>

            <div className="space-y-4 pt-2 divide-y divide-gray-100">
              {/* 2FA Toggle */}
              <div className="flex items-center justify-between pt-3">
                <div>
                  <div className="text-xs font-bold text-gray-900">
                    Mandatory 2-Factor Authentication (2FA) for Admins
                  </div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    Requires Google Authenticator or SMS token on every staff login.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTwoFactorEnforced(!twoFactorEnforced);
                    onShowToast(`2FA is now ${!twoFactorEnforced ? "Enforced" : "Optional"}`);
                  }}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                    twoFactorEnforced ? "bg-[#4B5F9B]" : "bg-gray-300"
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      twoFactorEnforced ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </button>
              </div>

              {/* Session Timeout */}
              <div className="flex items-center justify-between pt-4">
                <div>
                  <div className="text-xs font-bold text-gray-900">
                    Staff Idle Session Timeout
                  </div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    Automatically logs out inactive admin sessions after inactivity.
                  </div>
                </div>
                <select
                  value={sessionTimeoutMinutes}
                  onChange={(e) => {
                    setSessionTimeoutMinutes(e.target.value);
                    onShowToast(`Idle timeout updated to ${e.target.value} minutes`);
                  }}
                  className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-gray-700 outline-none focus:border-[#4B5F9B]"
                >
                  <option value="15">15 minutes</option>
                  <option value="30">30 minutes</option>
                  <option value="60">60 minutes</option>
                  <option value="120">2 hours</option>
                </select>
              </div>

              {/* Data Retention */}
              <div className="flex items-center justify-between pt-4">
                <div>
                  <div className="text-xs font-bold text-gray-900">
                    User Search Query Retention Period
                  </div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    Retain anonymized family queries for AI recommendation quality.
                  </div>
                </div>
                <select
                  value={dataRetentionDays}
                  onChange={(e) => {
                    setDataRetentionDays(e.target.value);
                    onShowToast(`Retention policy updated to ${e.target.value} days`);
                  }}
                  className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-gray-700 outline-none focus:border-[#4B5F9B]"
                >
                  <option value="90">90 days</option>
                  <option value="180">180 days</option>
                  <option value="365">1 year (Recommended)</option>
                  <option value="730">2 years</option>
                </select>
              </div>
            </div>
          </div>

          {/* API Keys & External Integrations */}
          <div className="bg-white rounded-2xl border border-[#d4deec] p-6 shadow-2xs space-y-4">
            <div>
              <h3 className="text-base font-bold text-gray-900">
                Connected Services & API Keys
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Active credentials powering hotel verification, maps, and travel recommendations.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              <div className="p-4 rounded-2xl border border-gray-200 bg-gray-50/50 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-gray-900">Google Maps Geocoding API</span>
                    <span className="text-[10.5px] font-bold text-[#4B5F9B] bg-[#ECF1F9] px-2 py-0.5 rounded-full">Active</span>
                  </div>
                  <p className="text-[11px] text-gray-500 mt-1 font-mono">
                    AIzaSyD9************************
                  </p>
                </div>
                <button
                  onClick={() => onShowToast("Regenerated Google Maps API Key")}
                  className="mt-3 text-left text-xs font-bold text-[#4B5F9B] hover:underline"
                >
                  Rotate Key
                </button>
              </div>

              <div className="p-4 rounded-2xl border border-gray-200 bg-gray-50/50 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-gray-900">Hotel Bed Bank API (Expedia / Booking)</span>
                    <span className="text-[10.5px] font-bold text-[#4B5F9B] bg-[#ECF1F9] px-2 py-0.5 rounded-full">Active</span>
                  </div>
                  <p className="text-[11px] text-gray-500 mt-1 font-mono">
                    ht_live_8f7b2c99***************
                  </p>
                </div>
                <button
                  onClick={() => onShowToast("Refreshed Hotel Partner API Feed")}
                  className="mt-3 text-left text-xs font-bold text-[#4B5F9B] hover:underline"
                >
                  Test Connection
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
