"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Mail, Lock, ShieldCheck, ArrowRight, AlertCircle, Loader2 } from 'lucide-react';

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Invalid Admin Credentials.');
      }

      // Store authentic admin email for display in Admin Portal
      if (data.user?.email) {
        try {
          localStorage.setItem('admin_user_email', data.user.email);
          localStorage.setItem('happytraveler_admin_active_tab', 'Dashboard');
        } catch (e) {}
      }

      // Successful admin authentication -> redirect to Admin Portal
      router.push('/admin');
    } catch (err: any) {
      setError(err.message || 'Unauthorized access. Server rejected credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#ECF1F9] font-['DM_Sans',sans-serif] flex flex-col justify-center items-center px-4 py-12 relative overflow-hidden">
      {/* Background Decorative Elements */}
      <div className="absolute -top-40 -right-40 w-96 h-96 bg-[#004d40]/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-[#4B5F9B]/10 rounded-full blur-3xl pointer-events-none" />

      {/* Main Admin Box */}
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-gray-100 p-8 sm:p-10 relative z-10">
        {/* Brand & Badge */}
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
            Enterprise Admin Portal
          </div>
          <p className="text-[#4B5F9B] text-xs mt-2 text-center">
            Restricted access for authorized operations & admin personnel only.
          </p>
        </div>

        {error && (
          <div className="mb-6 p-3.5 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleAdminLogin} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#4B5F9B] uppercase tracking-wider mb-1.5">
              Admin Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="info@salesoxe.com"
                className="w-full pl-10 pr-4 py-3 bg-[#ECF1F9] hover:bg-[#F5F3EF] focus:bg-white text-sm text-gray-800 rounded-xl border border-transparent focus:border-[#004d40] focus:ring-2 focus:ring-[#004d40]/20 outline-none transition-all placeholder:text-gray-400"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#4B5F9B] uppercase tracking-wider mb-1.5">
              Admin Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full pl-10 pr-4 py-3 bg-[#ECF1F9] hover:bg-[#F5F3EF] focus:bg-white text-sm text-gray-800 rounded-xl border border-transparent focus:border-[#004d40] focus:ring-2 focus:ring-[#004d40]/20 outline-none transition-all placeholder:text-gray-400"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full mt-2 py-3.5 px-4 bg-[#004d40] hover:bg-[#00382e] active:scale-[0.99] text-white font-medium text-sm rounded-xl shadow-lg shadow-[#004d40]/20 flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Verifying Credentials...</span>
              </>
            ) : (
              <>
                <span>Secure Admin Login</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        <div className="mt-8 pt-6 border-t border-gray-100 flex items-center justify-between text-xs text-[#4B5F9B]">
          <span>Not an admin?</span>
          <Link href="/login" className="font-semibold hover:underline text-[#004d40]">
            User Portal Login &rarr;
          </Link>
        </div>
      </div>
    </div>
  );
}
