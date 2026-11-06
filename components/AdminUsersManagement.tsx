"use client";

import React, { useState } from "react";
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
  status: "Active" | "Suspended" | "Removed";
  colorClass: string;
}

export function AdminUsersManagement() {
  const [searchQuery, setSearchQuery] = useState("");
  const [userTypeFilter, setUserTypeFilter] = useState("All Users");
  const [statusFilter, setStatusFilter] = useState("All Status");
  const [joinedFilter, setJoinedFilter] = useState("All Time");

  const [selectedRows, setSelectedRows] = useState<string[]>([]);
  const [isAddUserModalOpen, setIsAddUserModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const [usersList, setUsersList] = useState<AdminUserRecord[]>([
    {
      id: "1",
      initials: "AR",
      name: "Anna Roberts",
      email: "anna.roberts@gmail.com",
      userType: "Traveler",
      joinedOn: "Aug 12, 2026",
      lastActivity: "Nov 5, 2026",
      trips: 6,
      status: "Active",
      colorClass: "bg-[#e2f3e8] text-[#0c8756]",
    },
    {
      id: "2",
      initials: "JM",
      name: "James Miller",
      email: "james.miller@outlook.com",
      userType: "Traveler",
      joinedOn: "Aug 10, 2026",
      lastActivity: "Nov 5, 2026",
      trips: 4,
      status: "Active",
      colorClass: "bg-[#e6effa] text-[#1e40af]",
    },
    {
      id: "3",
      initials: "SW",
      name: "Sophia Walker",
      email: "sophia.walker@gmail.com",
      userType: "Traveler",
      joinedOn: "Aug 8, 2026",
      lastActivity: "Nov 4, 2026",
      trips: 9,
      status: "Suspended",
      colorClass: "bg-[#fef3c7] text-[#92400e]",
    },
    {
      id: "4",
      initials: "DL",
      name: "Daniel Lewis",
      email: "daniel.lewis@yahoo.com",
      userType: "Traveler",
      joinedOn: "Aug 6, 2026",
      lastActivity: "Nov 3, 2026",
      trips: 3,
      status: "Active",
      colorClass: "bg-[#e0f2fe] text-[#0369a1]",
    },
    {
      id: "5",
      initials: "PT",
      name: "Priya Thompson",
      email: "priya.t@outlook.com",
      userType: "Travel Agent",
      joinedOn: "Aug 2, 2026",
      lastActivity: "Nov 5, 2026",
      trips: 12,
      status: "Active",
      colorClass: "bg-[#f3e8ff] text-[#7e22ce]",
    },
    {
      id: "6",
      initials: "MK",
      name: "Michael King",
      email: "michael.king@gmail.com",
      userType: "Traveler",
      joinedOn: "Jul 28, 2026",
      lastActivity: "Oct 30, 2026",
      trips: 5,
      status: "Removed",
      colorClass: "bg-[#f1f5f9] text-[#475569]",
    },
    {
      id: "7",
      initials: "ER",
      name: "Emily Rose",
      email: "emily.rose@gmail.com",
      userType: "Traveler",
      joinedOn: "Jul 25, 2026",
      lastActivity: "Oct 28, 2026",
      trips: 7,
      status: "Active",
      colorClass: "bg-[#e0e7ff] text-[#3730a3]",
    },
    {
      id: "8",
      initials: "AH",
      name: "Aiden Hall",
      email: "aiden.hall@hotmail.com",
      userType: "Traveler",
      joinedOn: "Jul 20, 2026",
      lastActivity: "Oct 25, 2026",
      trips: 2,
      status: "Suspended",
      colorClass: "bg-[#fef3c7] text-[#92400e]",
    },
  ]);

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

  const handleToggleStatus = (id: string) => {
    setUsersList((prev) =>
      prev.map((u) => {
        if (u.id === id) {
          const nextStatus = u.status === "Active" ? "Suspended" : "Active";
          showToast(`User ${u.name} status updated to ${nextStatus}`);
          return { ...u, status: nextStatus };
        }
        return u;
      })
    );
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

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-6 right-6 z-50 bg-[#0c8756] text-white px-4.5 py-3 rounded-2xl shadow-xl text-sm font-semibold animate-in fade-in slide-in-from-top-2">
          {toastMessage}
        </div>
      )}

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
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {/* Total Users */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-4.5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-2xl bg-[#edf8f0] text-[#0c8756] flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <div className="text-2xl font-bold text-gray-900 tracking-tight leading-none">
              12,480
            </div>
            <div className="text-xs text-gray-500 mt-1">Total Users</div>
          </div>
        </div>

        {/* Active Users */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-4.5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-2xl bg-[#edf8f0] text-[#0c8756] flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <div className="text-2xl font-bold text-gray-900 tracking-tight leading-none">
              10,932
            </div>
            <div className="text-xs text-gray-500 mt-1">Active Users</div>
          </div>
        </div>

        {/* Suspended */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-4.5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <PauseCircle className="w-5 h-5" />
          </div>
          <div>
            <div className="text-2xl font-bold text-gray-900 tracking-tight leading-none">
              1,028
            </div>
            <div className="text-xs text-gray-500 mt-1">Suspended</div>
          </div>
        </div>

        {/* Removed */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-4.5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
            <Trash2 className="w-5 h-5" />
          </div>
          <div>
            <div className="text-2xl font-bold text-gray-900 tracking-tight leading-none">
              520
            </div>
            <div className="text-xs text-gray-500 mt-1">Removed</div>
          </div>
        </div>

        {/* New (Last 30 Days) */}
        <div className="bg-white rounded-3xl border border-gray-200/90 p-4.5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-2xl bg-[#f5edfd] text-[#8b5cf6] flex items-center justify-center shrink-0">
            <UserPlus className="w-5 h-5" />
          </div>
          <div>
            <div className="text-2xl font-bold text-gray-900 tracking-tight leading-none">
              328
            </div>
            <div className="text-xs text-gray-500 mt-1">New (Last 30 Days)</div>
          </div>
        </div>
      </div>

      {/* 3. FILTER & SEARCH CONTROLS BAR */}
      <div className="bg-white rounded-2xl border border-gray-200/90 p-3.5 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        {/* Search */}
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by name, email, or phone..."
            className="w-full pl-9 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 placeholder-gray-400 outline-none focus:border-[#0c8756] focus:bg-white transition-all"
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
              className="bg-white border border-gray-200 rounded-xl px-2.5 py-1.5 text-gray-800 font-medium outline-none cursor-pointer focus:border-[#0c8756]"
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
              className="bg-white border border-gray-200 rounded-xl px-2.5 py-1.5 text-gray-800 font-medium outline-none cursor-pointer focus:border-[#0c8756]"
            >
              <option>All Status</option>
              <option>Active</option>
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
              className="bg-white border border-gray-200 rounded-xl px-2.5 py-1.5 text-gray-800 font-medium outline-none cursor-pointer focus:border-[#0c8756]"
            >
              <option>All Time</option>
              <option>Last 30 Days</option>
              <option>This Year</option>
            </select>
          </div>

          {/* + Add User Button */}
          <button
            onClick={() => setIsAddUserModalOpen(true)}
            className="flex items-center gap-1.5 rounded-xl bg-[#0c8756] hover:bg-[#096a43] active:scale-95 transition-all text-white font-semibold text-xs px-3.5 py-2 shadow-sm whitespace-nowrap ml-1"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Add User</span>
          </button>
        </div>
      </div>

      {/* 4. USERS DATA TABLE */}
      <div className="bg-white rounded-3xl border border-gray-200/90 shadow-[0_1px_3px_rgba(0,0,0,0.03)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-gray-50/70 border-b border-gray-200 text-gray-600 font-semibold">
                <th className="py-3 px-4 w-10">
                  <input
                    type="checkbox"
                    checked={selectedRows.length === usersList.length}
                    onChange={toggleSelectAll}
                    className="rounded border-gray-300 text-[#0c8756] focus:ring-[#0c8756] cursor-pointer"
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
              {filteredUsers.map((user) => {
                const isChecked = selectedRows.includes(user.id);
                return (
                  <tr
                    key={user.id}
                    className={`hover:bg-[#fbfdfb] transition-colors ${
                      isChecked ? "bg-[#edf8f0]/40" : ""
                    }`}
                  >
                    {/* Checkbox */}
                    <td className="py-3 px-4">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSelectRow(user.id)}
                        className="rounded border-gray-300 text-[#0c8756] focus:ring-[#0c8756] cursor-pointer"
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
                        <span className="bg-[#edf8f0] text-[#0a7042] font-semibold text-[11px] px-2.5 py-0.5 rounded-full whitespace-nowrap">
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
                    <td className="py-3 px-3 whitespace-nowrap">
                      {user.status === "Active" ? (
                        <span className="inline-flex items-center gap-1.5 bg-[#e7f5eb] text-emerald-800 font-semibold text-[11px] px-2.5 py-0.5 rounded-full">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#10b981]" />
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
                            className="w-6.5 h-6.5 rounded-lg border border-gray-200 hover:bg-emerald-50 text-emerald-600 flex items-center justify-center transition-colors"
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

                        {/* Remove / Trash */}
                        <button
                          onClick={() => {
                            setUsersList((prev) =>
                              prev.map((u) => (u.id === user.id ? { ...u, status: "Removed" } : u))
                            );
                            showToast(`User ${user.name} removed from active platform`);
                          }}
                          title="Remove User"
                          className="w-6.5 h-6.5 rounded-lg border border-gray-200 hover:bg-red-50 hover:text-red-600 text-gray-500 flex items-center justify-center transition-colors"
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
              })}
            </tbody>
          </table>
        </div>

        {/* 5. PAGINATION BAR */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-5 py-3.5 border-t border-gray-100 bg-white text-xs text-gray-500">
          <div>Showing 1–8 of 12,480 users</div>

          <div className="flex items-center gap-1">
            <button className="w-7 h-7 rounded-lg border border-gray-200 hover:bg-gray-50 flex items-center justify-center text-gray-600">
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>

            <button className="w-7 h-7 rounded-lg bg-[#0c8756] text-white font-bold flex items-center justify-center shadow-xs">
              1
            </button>
            <button className="w-7 h-7 rounded-lg hover:bg-gray-100 text-gray-700 font-semibold flex items-center justify-center">
              2
            </button>
            <button className="w-7 h-7 rounded-lg hover:bg-gray-100 text-gray-700 font-semibold flex items-center justify-center">
              3
            </button>
            <button className="w-7 h-7 rounded-lg hover:bg-gray-100 text-gray-700 font-semibold flex items-center justify-center">
              4
            </button>
            <button className="w-7 h-7 rounded-lg hover:bg-gray-100 text-gray-700 font-semibold flex items-center justify-center">
              5
            </button>
            <span className="px-1 text-gray-400">...</span>
            <button className="w-8 h-7 rounded-lg hover:bg-gray-100 text-gray-700 font-semibold flex items-center justify-center">
              1,560
            </button>

            <button className="w-7 h-7 rounded-lg border border-gray-200 hover:bg-gray-50 flex items-center justify-center text-gray-600">
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* ADD USER MODAL */}
      {isAddUserModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-gray-100 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2 text-gray-900 font-bold text-base">
                <UserPlus className="w-5 h-5 text-[#0c8756]" />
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
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#0c8756]"
                />
              </div>

              <div>
                <label className="font-semibold text-gray-700 block mb-1">Email Address</label>
                <input
                  type="email"
                  placeholder="rachel@example.com"
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#0c8756]"
                />
              </div>

              <div>
                <label className="font-semibold text-gray-700 block mb-1">Account Role & Access</label>
                <select className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none cursor-pointer focus:border-[#0c8756] bg-white">
                  <option>Traveler (Standard User)</option>
                  <option>Travel Agent (Verified)</option>
                  <option>Hotel Partner (Listing Manager)</option>
                </select>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2.5">
              <button
                onClick={() => setIsAddUserModalOpen(false)}
                className="px-4 py-2 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  setIsAddUserModalOpen(false);
                  showToast("Invitation email sent successfully!");
                }}
                className="px-4.5 py-2 bg-[#0c8756] text-white rounded-xl text-xs font-semibold hover:bg-[#096a43]"
              >
                Create Account
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
