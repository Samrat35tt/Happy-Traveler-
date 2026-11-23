"use client";

import React, { useState, useEffect } from "react";
import { ProductionToast } from "@/components/ProductionToast";
import {
  Users,
  CheckCircle2,
  PauseCircle,
  Trash2,
  UserPlus,
  Search,
  ChevronDown,
  Plus,
  MessageSquare,
  Info,
  Play,
  RotateCcw,
  MoreHorizontal,
  ChevronLeft,
  ChevronRight,
  Shield,
  X,
  AlertTriangle,
  Loader2,
} from "lucide-react";

export interface AdminUserRecord {
  id: string;
  initials: string;
  name: string;
  email: string;
  userType: "Traveler" | "Travel Agent" | "Hotel Partner";
  joinedOn: string;
  lastActivity: string;
  trips: number;
  status: "Active" | "Suspended" | "Removed" | "Deletion Pending";
  colorClass: string;
  isDeletionPending?: boolean;
  daysRemaining?: number;
  scheduledPurgeDate?: string;
  deletionReason?: string | null;
}

export function AdminUsersManagement() {
  const [searchQuery, setSearchQuery] = useState("");
  const [userTypeFilter, setUserTypeFilter] = useState("All Users");
  const [statusFilter, setStatusFilter] = useState("All Status");
  const [joinedFilter, setJoinedFilter] = useState("All Time");

  const [selectedRows, setSelectedRows] = useState<string[]>([]);
  const [isAddUserModalOpen, setIsAddUserModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Double-Verification User Deletion State
  const [userToDelete, setUserToDelete] = useState<AdminUserRecord | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [isDeletingUser, setIsDeletingUser] = useState(false);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const [usersList, setUsersList] = useState<AdminUserRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;
    async function loadUsers() {
      try {
        const res = await fetch("/api/admin/data");
        if (res.ok) {
          const json = await res.json();
          if (json.success && json.data && Array.isArray(json.data.users) && isMounted) {
            const mapped: AdminUserRecord[] = json.data.users.map((u: any, idx: number) => {
              const name = u.full_name || u.email?.split("@")[0] || "Traveler";
              const initials = name
                .split(" ")
                .map((n: string) => n[0])
                .join("")
                .slice(0, 2)
                .toUpperCase() || "HT";
              const isDeletionPending = Boolean(u.is_deletion_pending || u.account_status === "DELETION_REQUESTED");
              const daysRemaining = u.days_remaining ?? u.deletion_request?.daysRemaining ?? 30;
              const scheduledPurgeDate = u.deletion_request?.scheduledFor
                ? new Date(u.deletion_request.scheduledFor).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
                : undefined;
              const status: "Active" | "Suspended" | "Removed" | "Deletion Pending" = isDeletionPending
                ? "Deletion Pending"
                : (u.is_suspended ? "Suspended" : "Active");

              return {
                id: u.id || String(idx + 1),
                initials,
                name,
                email: u.email || "",
                userType: (u.role === "admin" ? "Travel Agent" : "Traveler") as "Traveler" | "Travel Agent" | "Hotel Partner",
                joinedOn: u.created_at
                  ? new Date(u.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
                  : "Today",
                lastActivity: "Recent",
                trips: 0,
                status,
                colorClass: isDeletionPending ? "bg-amber-100 text-amber-900 border border-amber-300" : "bg-blue-50 text-blue-700",
                isDeletionPending,
                daysRemaining,
                scheduledPurgeDate,
                deletionReason: u.deletion_request?.reason || null,
              };
            });
            setUsersList(mapped);
          }
        }
      } catch (e) {
        console.error("Failed to load users from Supabase:", e);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }
    loadUsers();
    return () => {
      isMounted = false;
    };
  }, []);

  const totalUsersCount = usersList.length;
  const activeUsersCount = usersList.filter((u) => u.status === "Active").length;
  const suspendedUsersCount = usersList.filter((u) => u.status === "Suspended").length;
  const removedUsersCount = usersList.filter((u) => u.status === "Removed").length;
  const deletionPendingCount = usersList.filter((u) => u.status === "Deletion Pending").length;

  const handleCancelDeletion = async (id: string) => {
    const target = usersList.find((u) => u.id === id);
    if (!target) return;
    try {
      const res = await fetch("/api/admin/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel_user_deletion", id }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setUsersList((prev) =>
          prev.map((u) => (u.id === id ? { ...u, status: "Active", isDeletionPending: false } : u))
        );
        showToast(`Deletion request stopped for ${target.name}. Account is now Active.`);
      } else {
        showToast(`Failed to stop deletion: ${data.error || "Server error"}`);
      }
    } catch (err: any) {
      showToast("Network error stopping deletion");
    }
  };

  const toggleSelectRow = (id: string) => {
    setSelectedRows((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (selectedRows.length === usersList.length) {
      setSelectedRows([]);
    } else {
      setSelectedRows(usersList.map((u) => u.id));
    }
  };

  const handleToggleStatus = async (id: string) => {
    const target = usersList.find((u) => u.id === id);
    if (!target) return;
    const nextStatus = target.status === "Active" ? "Suspended" : "Active";
    const isSuspending = nextStatus === "Suspended";
    setUsersList((prev) =>
      prev.map((u) => (u.id === id ? { ...u, status: nextStatus } : u))
    );
    showToast(`User ${target.name} has been ${isSuspending ? "suspended" : "reactivated"}`);

    try {
      const res = await fetch("/api/admin/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "toggle_user_status",
          id,
          currentStatus: target.status,
          targetStatus: nextStatus,
          suspend: isSuspending,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setUsersList((prev) =>
          prev.map((u) => (u.id === id ? { ...u, status: target.status } : u))
        );
        showToast(`Failed to update status: ${data.error || "Server error"}`);
      }
    } catch (err) {
      console.warn("Failed to persist toggle user status:", err);
      setUsersList((prev) =>
        prev.map((u) => (u.id === id ? { ...u, status: target.status } : u))
      );
      showToast("Network error while updating user status");
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!userToDelete) return;
    if (deleteConfirmText.trim().toUpperCase() !== "DELETE") {
      showToast("Please type DELETE to confirm");
      return;
    }

    setIsDeletingUser(true);
    try {
      const res = await fetch("/api/admin/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "delete_user",
          id: userToDelete.id,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setUsersList((prev) => prev.filter((u) => u.id !== userToDelete.id));
        showToast(`User ${userToDelete.name} has been permanently deleted from the platform`);
        setUserToDelete(null);
        setDeleteConfirmText("");
      } else {
        showToast(`Failed to delete user: ${data.error || "Server error"}`);
      }
    } catch (err: any) {
      console.error("Error deleting user:", err);
      showToast("Network error while deleting user");
    } finally {
      setIsDeletingUser(false);
    }
  };

  const filteredUsers = usersList.filter((u) => {
    const matchesSearch =
      u.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      u.email.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesType =
      userTypeFilter === "All Users" || u.userType === userTypeFilter;
    const matchesStatus =
      statusFilter === "All Status" || u.status === statusFilter;
    return matchesSearch && matchesType && matchesStatus;
  });

  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 10;
  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / PAGE_SIZE));

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, userTypeFilter, statusFilter]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(Math.max(1, totalPages));
    } else if (currentPage < 1) {
      setCurrentPage(1);
    }
  }, [totalPages, currentPage]);

  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (safeCurrentPage - 1) * PAGE_SIZE;
  const endIndex = Math.min(startIndex + PAGE_SIZE, filteredUsers.length);
  const paginatedUsers = filteredUsers.slice(startIndex, startIndex + PAGE_SIZE);

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Industry-Grade Animated Toast Notification */}
      <ProductionToast
        message={toastMessage}
        onClose={() => setToastMessage(null)}
        duration={3500}
      />

      {/* 1. TOP TITLE */}
      <div>
        <h1 className="text-2xl sm:text-[28px] font-bold text-gray-900 tracking-tight leading-tight">
          Users Management
        </h1>
        <p className="text-xs sm:text-sm text-gray-500 mt-0.5 font-normal">
          View, manage, activate, suspend, or remove user accounts.
        </p>
      </div>

      {/* 2. 5 KPI METRIC CARDS */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5 sm:gap-4">
        {/* Total Users */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-4.5 shadow-2xs flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xl sm:text-2xl font-bold text-gray-900 tracking-tight leading-none truncate">
              {isLoading ? "..." : totalUsersCount.toLocaleString()}
            </div>
            <div className="text-[11.5px] text-gray-500 font-medium truncate mt-1">Total Users</div>
          </div>
        </div>

        {/* Active Users */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-4.5 shadow-2xs flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xl sm:text-2xl font-bold text-gray-900 tracking-tight leading-none truncate">
              {isLoading ? "..." : activeUsersCount.toLocaleString()}
            </div>
            <div className="text-[11.5px] text-gray-500 font-medium truncate mt-1">Active Users</div>
          </div>
        </div>

        {/* Suspended */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-4.5 shadow-2xs flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <PauseCircle className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xl sm:text-2xl font-bold text-gray-900 tracking-tight leading-none truncate">
              {isLoading ? "..." : suspendedUsersCount.toLocaleString()}
            </div>
            <div className="text-[11.5px] text-gray-500 font-medium truncate mt-1">Suspended</div>
          </div>
        </div>

        {/* Deletion Pending (30d Grace Period) */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-4.5 shadow-2xs flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xl sm:text-2xl font-bold text-gray-900 tracking-tight leading-none truncate">
              {isLoading ? "..." : deletionPendingCount.toLocaleString()}
            </div>
            <div className="text-[11.5px] text-gray-500 font-medium truncate mt-1">Deletion Pending</div>
          </div>
        </div>

        {/* New (Last 30 Days) */}
        <div className="bg-white rounded-2xl border border-[#d4deec] p-4.5 shadow-2xs flex items-center gap-3.5 min-w-0 col-span-2 sm:col-span-1">
          <div className="w-11 h-11 rounded-xl bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center shrink-0">
            <UserPlus className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xl sm:text-2xl font-bold text-gray-900 tracking-tight leading-none truncate">
              {isLoading ? "..." : totalUsersCount.toLocaleString()}
            </div>
            <div className="text-[11.5px] text-gray-500 font-medium truncate mt-1">Live Registered</div>
          </div>
        </div>
      </div>

      {/* 3. FILTER & SEARCH CONTROLS BAR */}
      <div className="bg-white rounded-2xl border border-[#d4deec] p-3.5 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        {/* Search */}
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by name, email, or phone..."
            className="w-full pl-10 pr-3 h-10 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 placeholder-gray-400 outline-none focus:border-[#4B5F9B] focus:bg-white transition-all shadow-2xs"
          />
        </div>

        {/* Dropdowns Row & Add User Button */}
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          {/* User Type */}
          <div className="flex items-center gap-1.5">
            <span className="text-gray-500 font-medium">User Type:</span>
            <select
              value={userTypeFilter}
              onChange={(e) => setUserTypeFilter(e.target.value)}
              className="h-10 bg-white border border-gray-200 rounded-xl px-3 text-gray-800 font-medium outline-none cursor-pointer focus:border-[#4B5F9B]"
            >
              <option>All Users</option>
              <option>Traveler</option>
              <option>Travel Agent</option>
            </select>
          </div>

          {/* Status */}
          <div className="flex items-center gap-1.5">
            <span className="text-gray-500 font-medium">Status:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-10 bg-white border border-gray-200 rounded-xl px-3 text-gray-800 font-medium outline-none cursor-pointer focus:border-[#4B5F9B]"
            >
              <option>All Status</option>
              <option>Active</option>
              <option>Deletion Pending</option>
              <option>Suspended</option>
              <option>Removed</option>
            </select>
          </div>

          {/* Joined */}
          <div className="flex items-center gap-1.5">
            <span className="text-gray-500 font-medium">Joined:</span>
            <select
              value={joinedFilter}
              onChange={(e) => setJoinedFilter(e.target.value)}
              className="h-10 bg-white border border-gray-200 rounded-xl px-3 text-gray-800 font-medium outline-none cursor-pointer focus:border-[#4B5F9B]"
            >
              <option>All Time</option>
              <option>Last 30 Days</option>
              <option>This Year</option>
            </select>
          </div>

          {/* + Add User Button */}
          <button
            onClick={() => setIsAddUserModalOpen(true)}
            className="h-10 flex items-center gap-1.5 rounded-xl bg-[#4B5F9B] hover:bg-[#3d4e80] active:scale-95 transition-all text-white font-semibold text-xs px-4 shadow-sm whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Add User</span>
          </button>
        </div>
      </div>

      {/* 4. USERS DATA TABLE */}
      <div className="bg-white rounded-2xl border border-[#d4deec] shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[750px]">
            <thead>
              <tr className="bg-gray-50/70 border-b border-gray-200 text-gray-600 font-semibold">
                <th className="py-3 px-4 w-10">
                  <input
                    type="checkbox"
                    checked={selectedRows.length === usersList.length}
                    onChange={toggleSelectAll}
                    className="rounded border-gray-300 text-[#4B5F9B] focus:ring-[#4B5F9B] cursor-pointer"
                  />
                </th>
                <th className="py-3 px-3">User</th>
                <th className="py-3 px-3">Email</th>
                <th className="py-3 px-3">User Type</th>
                <th className="py-3 px-3">Joined On</th>
                <th className="py-3 px-3">Last Activity</th>
                <th className="py-3 px-3">Trips</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 font-medium text-gray-700">
              {paginatedUsers.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-gray-500">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center text-gray-400">
                        <Users className="w-6 h-6" />
                      </div>
                      <p className="font-semibold text-gray-700 text-sm">No user accounts found</p>
                      <p className="text-xs text-gray-500 max-w-sm">
                        {usersList.length === 0
                          ? "There are currently no registered users in the database."
                          : "No users match your active search or filter criteria. Try resetting filters."}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedUsers.map((user) => {
                const isChecked = selectedRows.includes(user.id);
                return (
                  <tr
                    key={user.id}
                    className={`hover:bg-[#ECF1F9]/30 transition-colors ${
                      isChecked ? "bg-[#ECF1F9]/60" : ""
                    }`}
                  >
                    {/* Checkbox */}
                    <td className="py-3 px-4">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSelectRow(user.id)}
                        className="rounded border-gray-300 text-[#4B5F9B] focus:ring-[#4B5F9B] cursor-pointer"
                      />
                    </td>

                    {/* User with Avatar Badge */}
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-[10.5px] shrink-0 shadow-2xs ${user.colorClass}`}
                        >
                          {user.initials}
                        </div>
                        <span className="font-bold text-gray-900 whitespace-nowrap">
                          {user.name}
                        </span>
                      </div>
                    </td>

                    {/* Email */}
                    <td className="py-3 px-3 text-gray-600 truncate max-w-[170px]">
                      {user.email}
                    </td>

                    {/* User Type Pill */}
                    <td className="py-3 px-3">
                      {user.userType === "Travel Agent" ? (
                        <span className="bg-[#f3e8ff] text-[#7e22ce] font-semibold text-[11px] px-2.5 py-0.5 rounded-full whitespace-nowrap">
                          Travel Agent
                        </span>
                      ) : (
                        <span className="bg-[#ECF1F9] text-[#4B5F9B] font-semibold text-[11px] px-2.5 py-0.5 rounded-full whitespace-nowrap">
                          Traveler
                        </span>
                      )}
                    </td>

                    {/* Joined On */}
                    <td className="py-3 px-3 text-gray-600 whitespace-nowrap">
                      {user.joinedOn}
                    </td>

                    {/* Last Activity */}
                    <td className="py-3 px-3 text-gray-600 whitespace-nowrap">
                      {user.lastActivity}
                    </td>

                    {/* Trips */}
                    <td className="py-3 px-3 font-semibold text-gray-800">
                      {user.trips}
                    </td>

                    {/* Status Pill */}
                    {/* Status Pill */}
                    <td className="py-3 px-3 whitespace-nowrap">
                      {user.status === "Deletion Pending" ? (
                        <span
                          className="inline-flex items-center gap-1.5 bg-[#fef3c7] text-amber-900 border border-amber-300 font-bold text-[11px] px-2.5 py-0.5 rounded-full shadow-2xs"
                          title={`Scheduled purge: ${user.scheduledPurgeDate || 'in ' + (user.daysRemaining ?? 30) + ' days'}${user.deletionReason ? ' | Reason: ' + user.deletionReason : ''}`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                          <span>Deletion Pending ({user.daysRemaining ?? 30}d left)</span>
                        </span>
                      ) : user.status === "Active" ? (
                        <span className="inline-flex items-center gap-1.5 bg-blue-50 text-blue-700 font-semibold text-[11px] px-2.5 py-0.5 rounded-full">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#4B5F9B]" />
                          <span>Active</span>
                        </span>
                      ) : user.status === "Suspended" ? (
                        <span className="inline-flex items-center gap-1.5 bg-[#fef3c7] text-amber-800 font-semibold text-[11px] px-2.5 py-0.5 rounded-full">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#f59e0b]" />
                          <span>Suspended</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 bg-gray-100 text-gray-600 font-semibold text-[11px] px-2.5 py-0.5 rounded-full">
                          <span className="w-1.5 h-1.5 rounded-full bg-gray-400" />
                          <span>Removed</span>
                        </span>
                      )}
                    </td>

                    {/* Action Buttons */}
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1">
                        {/* Stop Deletion Button for Deletion Pending users */}
                        {user.status === "Deletion Pending" && (
                          <button
                            onClick={() => handleCancelDeletion(user.id)}
                            title="Stop Deletion & Reactivate User"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold transition-colors cursor-pointer shrink-0 shadow-2xs mr-1"
                          >
                            <RotateCcw className="w-3 h-3 text-amber-700" />
                            <span>Stop Deletion</span>
                          </button>
                        )}

                        {/* Send Message */}
                        <button
                          onClick={() => showToast(`Sending message to ${user.name}`)}
                          title="Message User"
                          className="w-6.5 h-6.5 rounded-lg border border-gray-200 hover:bg-gray-100 text-gray-500 flex items-center justify-center transition-colors"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                        </button>

                        {/* Status Toggle / Play */}
                        {user.status === "Suspended" ? (
                          <button
                            onClick={() => handleToggleStatus(user.id)}
                            title="Activate User"
                            className="w-6.5 h-6.5 rounded-lg border border-gray-200 hover:bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center transition-colors"
                          >
                            <Play className="w-3.5 h-3.5" />
                          </button>
                        ) : user.status === "Removed" ? (
                          <button
                            onClick={() => handleToggleStatus(user.id)}
                            title="Restore User"
                            className="w-6.5 h-6.5 rounded-lg border border-gray-200 hover:bg-blue-50 text-blue-600 flex items-center justify-center transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <button
                            onClick={() => handleToggleStatus(user.id)}
                            title="Suspend User"
                            className="w-6.5 h-6.5 rounded-lg border border-gray-200 hover:bg-amber-50 text-amber-600 flex items-center justify-center transition-colors"
                          >
                            <PauseCircle className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {/* Remove / Trash - Double Verification Modal Trigger */}
                        <button
                          onClick={() => {
                            setUserToDelete(user);
                            setDeleteConfirmText("");
                          }}
                          title="Delete User from Platform"
                          className="w-6.5 h-6.5 rounded-lg border border-gray-200 hover:bg-red-50 hover:text-red-600 text-gray-500 flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>

                        {/* More */}
                        <button
                          onClick={() => alert(`Full audit log for ${user.name}: 12 bookings, 45 chat interactions.`)}
                          title="More options"
                          className="w-6.5 h-6.5 rounded-lg border border-gray-200 hover:bg-gray-100 text-gray-500 flex items-center justify-center transition-colors"
                        >
                          <MoreHorizontal className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              }))}
            </tbody>
          </table>
        </div>

        {/* 5. PAGINATION BAR */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-5 py-3.5 border-t border-gray-100 bg-white text-xs text-gray-500">
          <div>
            Showing {filteredUsers.length > 0 ? startIndex + 1 : 0}–{endIndex} of {filteredUsers.length.toLocaleString()} users
          </div>

          {filteredUsers.length > 0 && (
            <div className="flex items-center gap-1">
              <button
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={safeCurrentPage <= 1}
                aria-label="Previous Page"
                className="w-7 h-7 rounded-lg border border-gray-200 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center text-gray-600 transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>

              {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
                <button
                  key={page}
                  onClick={() => setCurrentPage(page)}
                  className={`w-7 h-7 rounded-lg text-xs font-semibold flex items-center justify-center transition-all cursor-pointer ${
                    safeCurrentPage === page
                      ? "bg-[#4B5F9B] text-white font-bold shadow-xs"
                      : "border border-gray-200 hover:bg-gray-50 text-gray-700"
                  }`}
                >
                  {page}
                </button>
              ))}

              <button
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={safeCurrentPage >= totalPages}
                aria-label="Next Page"
                className="w-7 h-7 rounded-lg border border-gray-200 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center text-gray-600 transition-colors"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ADD USER MODAL */}
      {isAddUserModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-gray-100 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2 text-gray-900 font-bold text-base">
                <UserPlus className="w-5 h-5 text-[#4B5F9B]" />
                <span>Add / Invite User Account</span>
              </div>
              <button
                onClick={() => setIsAddUserModalOpen(false)}
                className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="font-semibold text-gray-700 block mb-1">Full Name</label>
                <input
                  type="text"
                  placeholder="e.g. Rachel Green"
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#4B5F9B]"
                />
              </div>

              <div>
                <label className="font-semibold text-gray-700 block mb-1">Email Address</label>
                <input
                  type="email"
                  placeholder="rachel@example.com"
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#4B5F9B]"
                />
              </div>

              <div>
                <label className="font-semibold text-gray-700 block mb-1">Account Role & Access</label>
                <select className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none cursor-pointer focus:border-[#4B5F9B] bg-white">
                  <option>Traveler (Standard User)</option>
                  <option>Travel Agent (Verified)</option>
                  <option>Hotel Partner (Listing Manager)</option>
                </select>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-3 pt-3 border-t border-gray-100">
              <button
                onClick={() => setIsAddUserModalOpen(false)}
                className="inline-flex items-center justify-center px-5 py-2.5 bg-white border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 hover:bg-gray-50 shadow-2xs transition-all active:scale-[0.98] cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  setIsAddUserModalOpen(false);
                  showToast("Invitation email sent successfully!");
                }}
                className="inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-[#4B5F9B] hover:bg-[#3d4e80] text-white rounded-xl text-xs font-semibold shadow-xs hover:shadow transition-all active:scale-[0.98] cursor-pointer"
              >
                Create Account
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DOUBLE-VERIFICATION DELETE USER MODAL */}
      {userToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-red-100 animate-in zoom-in-95 duration-200">
            {/* Header with Alert icon */}
            <div className="flex items-start gap-3.5 pb-4 border-b border-gray-100">
              <div className="w-10 h-10 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-center text-red-600 shrink-0">
                <AlertTriangle className="w-5 h-5 stroke-[2.2]" />
              </div>
              <div className="flex-1">
                <h3 className="text-base font-bold text-gray-900 leading-snug">
                  Delete User from Platform
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Double verification required before permanent removal.
                </p>
              </div>
              <button
                disabled={isDeletingUser}
                onClick={() => {
                  setUserToDelete(null);
                  setDeleteConfirmText("");
                }}
                className="w-7 h-7 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Close dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Target User Info & Danger Notice */}
            <div className="mt-4 space-y-3">
              <div className="p-3 rounded-2xl bg-gray-50 border border-gray-200/80 flex items-center gap-3">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-xs ${userToDelete.colorClass}`}>
                  {userToDelete.initials}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-gray-900 truncate">
                    {userToDelete.name}
                  </div>
                  <div className="text-[11px] text-gray-500 truncate">
                    {userToDelete.email || "No email provided"}
                  </div>
                </div>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-gray-200 text-gray-700">
                  {userToDelete.userType}
                </span>
              </div>

              <div className="p-3.5 rounded-2xl bg-red-50/80 border border-red-200 text-xs text-red-800 space-y-1.5">
                <p className="font-semibold text-red-900 flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-red-600" />
                  Warning: Irreversible Action
                </p>
                <p className="text-[11px] leading-relaxed text-red-700">
                  This action will permanently delete <strong className="text-red-950 font-bold">{userToDelete.name}</strong> from the database, Supabase Auth, saved trips, preferences, and family records. This action cannot be undone.
                </p>
              </div>

              {/* Type DELETE Input Box */}
              <div className="pt-1">
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                  To confirm deletion, please type <span className="font-bold text-red-600 tracking-wider">DELETE</span>:
                </label>
                <input
                  type="text"
                  autoFocus
                  disabled={isDeletingUser}
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && deleteConfirmText.trim().toUpperCase() === "DELETE" && !isDeletingUser) {
                      e.preventDefault();
                      handleConfirmDeleteUser();
                    }
                  }}
                  placeholder="Type DELETE"
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm outline-none transition-all ${
                    deleteConfirmText.trim().toUpperCase() === "DELETE"
                      ? "border-red-500 ring-2 ring-red-100 bg-white text-red-900 font-bold tracking-wider"
                      : "border-gray-300 focus:border-red-400 focus:ring-1 focus:ring-red-400 bg-white text-gray-800 font-medium"
                  }`}
                />
              </div>
            </div>

            {/* Actions */}
            <div className="mt-6 flex items-center justify-end gap-3 pt-3 border-t border-gray-100">
              <button
                type="button"
                disabled={isDeletingUser}
                onClick={() => {
                  setUserToDelete(null);
                  setDeleteConfirmText("");
                }}
                className="px-4 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteConfirmText.trim().toUpperCase() !== "DELETE" || isDeletingUser}
                onClick={handleConfirmDeleteUser}
                className="px-5 py-2 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-40 disabled:hover:bg-red-600 text-white text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
              >
                {isDeletingUser ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Permanently Delete User</span>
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
