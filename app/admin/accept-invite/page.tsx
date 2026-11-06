"use client";

import React, { useState, useEffect, Suspense } from 'react';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import { Lock, ShieldCheck, ArrowRight, AlertCircle, CheckCircle, Loader2 } from 'lucide-react';

function AcceptInviteContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token');

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    if (!token) {
      setError('Invalid or missing invitation token. Please check your invitation email.');
    }
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match. Please verify both fields.');
      return;
    }

    setLoading(true);

    try {
      const res = await fetch('/api/admin/accept-invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to activate admin account.');
      }

      setSuccess(true);
      setTimeout(() => {
        router.push('/admin');
      }, 1500);
    } catch (err: any) {
      setError(err.message || 'Invitation is invalid or has expired (1-day limit).');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-gray-100 p-8 sm:p-10 relative z-10">
      <div className="flex flex-col items-center mb-8">
        <div className="relative w-48 h-16 mb-3">
          <Image
            src="/logo.png"
            alt="HappyTraveler Logo"
            fill
            className="object-contain"
            priority
          />
        </div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-[#004d40]/10 text-[#004d40] rounded-full text-xs font-bold uppercase tracking-wider">
          <ShieldCheck className="w-4 h-4 text-[#004d40]" />
          Admin Team Invitation
        </div>
        <h2 className="text-xl font-bold text-gray-900 mt-3 text-center">
          Set Your Admin Password
        </h2>
        <p className="text-[#4B5F9B] text-xs mt-1 text-center">
          You have been invited to join the HappyTraveler Admin Team. Please create your secure password to activate your access.
        </p>
      </div>

      {error && (
        <div className="mb-6 p-3.5 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {success ? (
        <div className="p-6 bg-emerald-50 border border-emerald-200 rounded-2xl text-center">
          <CheckCircle className="w-10 h-10 text-emerald-600 mx-auto mb-2" />
          <h3 className="text-sm font-bold text-emerald-800">Account Activated!</h3>
          <p className="text-xs text-emerald-700 mt-1">
            Redirecting you directly to the Admin Portal...
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#4B5F9B] uppercase tracking-wider mb-1.5">
              New Admin Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="w-full pl-10 pr-4 py-3 bg-[#ECF1F9] hover:bg-[#F5F3EF] focus:bg-white text-sm text-gray-800 rounded-xl border border-transparent focus:border-[#004d40] focus:ring-2 focus:ring-[#004d40]/20 outline-none transition-all placeholder:text-gray-400"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#4B5F9B] uppercase tracking-wider mb-1.5">
              Confirm Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full pl-10 pr-4 py-3 bg-[#ECF1F9] hover:bg-[#F5F3EF] focus:bg-white text-sm text-gray-800 rounded-xl border border-transparent focus:border-[#004d40] focus:ring-2 focus:ring-[#004d40]/20 outline-none transition-all placeholder:text-gray-400"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || !token}
            className="w-full mt-2 py-3.5 px-4 bg-[#004d40] hover:bg-[#00382e] active:scale-[0.99] text-white font-medium text-sm rounded-xl shadow-lg shadow-[#004d40]/20 flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Activating Account...</span>
              </>
            ) : (
              <>
                <span>Activate & Enter Admin Portal</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>
      )}
    </div>
  );
}

export default function AcceptAdminInvitePage() {
  return (
    <div className="min-h-screen bg-[#ECF1F9] font-['DM_Sans',sans-serif] flex flex-col justify-center items-center px-4 py-12 relative overflow-hidden">
      <div className="absolute -top-40 -right-40 w-96 h-96 bg-[#004d40]/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-[#4B5F9B]/10 rounded-full blur-3xl pointer-events-none" />

      <Suspense fallback={
        <div className="w-full max-w-md bg-white rounded-3xl p-10 text-center shadow-xl">
          <Loader2 className="w-8 h-8 animate-spin text-[#004d40] mx-auto mb-3" />
          <p className="text-sm text-[#4B5F9B]">Loading invitation details...</p>
        </div>
      }>
        <AcceptInviteContent />
      </Suspense>
    </div>
  );
}
