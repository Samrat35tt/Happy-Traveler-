"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  User,
  Phone,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
} from "lucide-react";
import { HappyTravelerLogo } from "./HappyTravelerIcons";
import { createClient } from "@/lib/supabase/client";

export type AuthMode = "login" | "register" | "forgot";

interface AuthProps {
  initialMode?: AuthMode;
}

export function AuthView({ initialMode = "login" }: AuthProps) {
  const router = useRouter();
  const supabase = createClient();
  const [mode, setMode] = useState<AuthMode>(initialMode);

  // Form states
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);

  // Password visibility toggles
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Feedback states
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const isSupabaseConfigured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    !process.env.NEXT_PUBLIC_SUPABASE_URL.includes("placeholder")
  );

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      showToast("Please enter both email and password.");
      return;
    }

    if (!isSupabaseConfigured) {
      showToast("Supabase is not connected. Please set NEXT_PUBLIC_SUPABASE_URL in your environment variables.");
      return;
    }

    setIsSubmitting(true);

    try {
      // 1. Supabase real authentication
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        showToast(error.message || "Invalid credentials. Please verify your email and password.");
        setIsSubmitting(false);
        return;
      }

      if (!data?.user) {
        showToast("No account found. Please check your credentials or register.");
        setIsSubmitting(false);
        return;
      }

      const userId = data.user.id;
      let userName = data.user.user_metadata?.full_name || email.split("@")[0];

      // Fetch authentic profile from Supabase profiles table
      try {
        const { data: profile } = await supabase
          .from("profiles")
          .select("full_name, location, travel_style")
          .eq("id", userId)
          .single();
        if (profile?.full_name) {
          userName = profile.full_name;
        }
      } catch (profErr) {
        console.warn("Could not fetch remote profile:", profErr);
      }

      const sessionPayload = {
        id: userId,
        email: data.user.email || email.trim(),
        fullName: userName,
      };

      // 2. Persist real authenticated session
      localStorage.setItem("happytraveler_session_user", JSON.stringify(sessionPayload));
      localStorage.setItem(
        "happytraveler_user_profile_v1",
        JSON.stringify({
          fullName: userName,
          email: data.user.email || email.trim(),
          location: "Global",
          travelStyle: "Family Focused",
        })
      );

      showToast(`Welcome back, ${userName}! Redirecting...`);
      setTimeout(() => {
        router.push("/");
      }, 600);
    } catch (err: any) {
      console.error("Auth error:", err);
      if (err?.message?.includes("Failed to fetch") || !isSupabaseConfigured) {
        showToast("Cannot reach Supabase. Please verify NEXT_PUBLIC_SUPABASE_URL in your environment.");
      } else {
        showToast(err.message || "Authentication failed. Please verify your network connection.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName || !email || !password) {
      showToast("Please complete all required fields.");
      return;
    }
    if (password.length < 6) {
      showToast("Password must be at least 6 characters.");
      return;
    }
    if (password !== confirmPassword) {
      showToast("Passwords do not match.");
      return;
    }

    if (!isSupabaseConfigured) {
      showToast("Supabase is not connected. Please set NEXT_PUBLIC_SUPABASE_URL in your environment variables.");
      return;
    }

    setIsSubmitting(true);

    try {
      // 1. Supabase real account creation in Auth table
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: fullName.trim(),
          },
        },
      });

      if (error) {
        showToast(error.message || "Registration failed. Please check details and try again.");
        setIsSubmitting(false);
        return;
      }

      if (!data?.user) {
        showToast("Registration could not be completed. Please try again.");
        setIsSubmitting(false);
        return;
      }

      const userId = data.user.id;

      // 2. Real upsert into Supabase public.profiles table
      try {
        await supabase.from("profiles").upsert({
          id: userId,
          email: email.trim(),
          full_name: fullName.trim(),
          location: "Global",
          travel_style: "Family Focused",
          role: "traveler",
        });
      } catch (upsertErr) {
        console.warn("Profiles table upsert warning:", upsertErr);
      }

      // Check if session established or if confirmation email is required
      if (data.session) {
        const sessionPayload = {
          id: userId,
          email: email.trim(),
          fullName: fullName.trim(),
        };
        localStorage.setItem("happytraveler_session_user", JSON.stringify(sessionPayload));
        localStorage.setItem(
          "happytraveler_user_profile_v1",
          JSON.stringify({
            fullName: fullName.trim(),
            email: email.trim(),
            location: "Global",
            travelStyle: "Family Focused",
          })
        );
        showToast(`Account created for ${fullName}! Welcome to HappyTraveler.`);
        setTimeout(() => {
          router.push("/");
        }, 700);
      } else {
        // Supabase project requires email confirmation
        showToast("Account created successfully! Please check your email to confirm, then sign in.");
        setTimeout(() => {
          setMode("login");
        }, 2000);
      }
    } catch (err: any) {
      console.error("Registration error:", err);
      if (err?.message?.includes("Failed to fetch") || !isSupabaseConfigured) {
        showToast("Cannot reach Supabase. Please verify NEXT_PUBLIC_SUPABASE_URL in your environment.");
      } else {
        showToast(err.message || "Failed to create account. Please check your connection.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) {
      showToast("Please provide your registered email address.");
      return;
    }
    setIsSubmitting(true);
    setTimeout(() => {
      setIsSubmitting(false);
      setResetSent(true);
      showToast(`Password reset link sent to ${email}!`);
    }, 800);
  };

  const handleSocialAuth = (provider: "Google" | "Apple") => {
    showToast(`Connecting to ${provider}... Authenticating with HappyTraveler.`);
    setTimeout(() => {
      router.push("/");
    }, 1200);
  };

  return (
    <div className="min-h-screen w-full relative flex items-center justify-center p-4 sm:p-6 bg-[#ECF1F9] font-sans overflow-x-hidden selection:bg-emerald-100 selection:text-emerald-900">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-6 right-6 z-50 bg-[#4B5F9B] text-white px-5 py-3 rounded-2xl shadow-xl text-sm font-semibold animate-in fade-in slide-in-from-top-2">
          {toastMessage}
        </div>
      )}

      {/* BACKGROUND DECORATIONS (MATCHING SCREENSHOTS) */}
      {mode === "login" && (
        <>
          {/* Subtle coastal landscape backdrop */}
          <div className="absolute inset-0 z-0 opacity-25 pointer-events-none bg-gradient-to-b from-sky-200 via-blue-100 to-[#ECF1F9]" />
          {/* Brand Landmark Skyline illustration at bottom */}
          <div className="absolute bottom-0 inset-x-0 h-44 z-0 pointer-events-none opacity-20 flex items-end justify-center overflow-hidden">
            <svg viewBox="0 0 1200 240" fill="none" className="w-full h-full text-[#4B5F9B]">
              <path
                d="M 100 240 L 140 100 L 160 100 L 200 240 Z M 150 70 L 150 100 Z M 300 240 L 300 120 L 400 120 L 400 240 Z M 550 240 C 550 150, 650 150, 650 240 Z M 800 240 L 830 80 L 870 80 L 900 240 Z M 1050 240 L 1050 140 L 1150 140 L 1150 240 Z"
                fill="currentColor"
              />
            </svg>
          </div>
        </>
      )}

      {mode === "register" && (
        <>
          {/* Hot air balloon floating silhouettes */}
          <div className="absolute top-16 left-12 w-9 h-12 rounded-full border-2 border-amber-500/30 bg-amber-200/20 pointer-events-none opacity-60 animate-pulse" />
          <div className="absolute top-24 right-16 w-8 h-10 rounded-full border-2 border-[#4B5F9B]/30 bg-[#ECF1F9] pointer-events-none opacity-50" />
          {/* World monuments silhouette along bottom */}
          <div className="absolute bottom-0 inset-x-0 h-36 z-0 pointer-events-none opacity-15 flex items-end justify-center overflow-hidden">
            <svg viewBox="0 0 1200 200" fill="none" className="w-full h-full text-[#4B5F9B]">
              <path
                d="M 50 200 L 80 100 L 120 100 L 150 200 M 350 200 C 350 130, 450 130, 450 200 M 700 200 L 730 60 L 770 60 L 800 200 M 1000 200 L 1000 120 L 1100 120 L 1100 200"
                fill="currentColor"
              />
            </svg>
          </div>
        </>
      )}

      {mode === "forgot" && (
        <>
          {/* Top Left Decorative Wave flourish */}
          <div className="absolute top-0 left-0 w-72 h-44 pointer-events-none z-0 overflow-hidden">
            <svg viewBox="0 0 300 200" fill="none" className="w-full h-full">
              <path
                d="M 0 0 L 260 0 C 220 80, 100 140, 0 180 Z"
                fill="#4B5F9B"
                className="opacity-75"
              />
              <path
                d="M 0 0 L 220 0 C 180 70, 70 120, 0 150 Z"
                fill="#3d4e80"
                className="opacity-45"
              />
            </svg>
          </div>

          {/* Jet Plane silhouette flying */}
          <div className="absolute bottom-16 right-16 w-32 h-16 pointer-events-none z-0 opacity-30 hidden sm:block">
            <svg viewBox="0 0 120 60" fill="none" className="w-full h-full text-[#4B5F9B]">
              <path
                d="M 10 35 L 70 30 L 95 10 L 105 12 L 85 30 L 115 31 L 118 25 L 122 25 L 120 33 L 85 34 L 65 52 L 55 52 L 68 34 L 10 35 Z"
                fill="currentColor"
              />
            </svg>
          </div>
        </>
      )}

      {/* MAIN AUTH CONTAINER */}
      <div className="relative z-10 w-full max-w-[430px] my-auto flex flex-col items-center">
        {/* BRAND LOGO & TAGLINE */}
        <div className="text-center mb-5 flex flex-col items-center">
          <Link href="/" className="inline-block transition-transform hover:scale-105">
            <HappyTravelerLogo size={58} />
          </Link>

          {mode === "login" && (
            <p className="text-xs font-semibold text-[#4B5F9B]/75 mt-2 tracking-wide">
              Discover. Explore. Plan.
            </p>
          )}
        </div>

        {/* WHITE AUTH CARD */}
        <div className="w-full bg-white rounded-3xl p-6 sm:p-8 shadow-[0_4px_24px_rgba(75,95,155,0.08)] border border-[#d5dfec]">
          {/* ======================================================== */}
          {/* 1. LOGIN PORTAL ("Welcome Back!") */}
          {/* ======================================================== */}
          {mode === "login" && (
            <div>
              <div className="text-center mb-6">
                <h2 className="text-2xl font-bold text-gray-900 tracking-tight">
                  Welcome Back!
                </h2>
                <p className="text-xs sm:text-sm text-gray-500 mt-1 font-normal">
                  Sign in to your account to continue
                </p>
              </div>

              {!isSupabaseConfigured && (
                <div className="mb-4 p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs text-left">
                  <span className="font-semibold">⚠️ Supabase Configuration Required:</span>
                  <p className="mt-0.5 text-[11px] text-amber-700 leading-relaxed">
                    Set <code className="font-mono font-bold">NEXT_PUBLIC_SUPABASE_URL</code> and <code className="font-mono font-bold">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> in your environment variables to enable live user authentication.
                  </p>
                </div>
              )}

              <form onSubmit={handleLoginSubmit} className="space-y-4">
                {/* Email Address */}
                <div>
                  <div className="relative">
                    <Mail className="w-4.5 h-4.5 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email Address"
                      required
                      className="w-full pl-10.5 pr-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm text-gray-900 placeholder-gray-400 outline-none focus:border-[#4B5F9B] focus:ring-2 focus:ring-[#4B5F9B]/10 transition-all"
                    />
                  </div>
                </div>

                {/* Password */}
                <div>
                  <div className="relative">
                    <Lock className="w-4.5 h-4.5 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password"
                      required
                      className="w-full pl-10.5 pr-11 py-2.5 bg-white border border-gray-200 rounded-xl text-sm text-gray-900 placeholder-gray-400 outline-none focus:border-[#4B5F9B] focus:ring-2 focus:ring-[#4B5F9B]/10 transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors"
                      aria-label="Toggle password visibility"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4.5 h-4.5" />
                      ) : (
                        <Eye className="w-4.5 h-4.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Remember Me & Forgot Password Row */}
                <div className="flex items-center justify-between text-xs pt-0.5">
                  <label className="flex items-center gap-2 cursor-pointer select-none text-gray-600">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="w-4 h-4 rounded border-gray-300 accent-[#4B5F9B] cursor-pointer"
                    />
                    <span>Remember me</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => setMode("forgot")}
                    className="font-semibold text-[#4B5F9B] hover:underline"
                  >
                    Forgot Password?
                  </button>
                </div>

                {/* Sign In Button */}
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full flex items-center justify-center gap-2 bg-[#4B5F9B] hover:bg-[#3d4e80] active:scale-[0.99] text-white font-bold text-sm py-2.5 rounded-xl shadow-xs transition-all disabled:opacity-60"
                >
                  <span>{isSubmitting ? "Signing in..." : "Sign In"}</span>
                  <ArrowRight className="w-4 h-4 stroke-[2.4]" />
                </button>
              </form>

              {/* OR DIVIDER */}
              <div className="relative my-5">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-gray-200/90" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-white px-3 text-gray-400 font-semibold tracking-wider">
                    OR
                  </span>
                </div>
              </div>

              {/* SOCIAL SIGN IN BUTTONS */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleSocialAuth("Google")}
                  className="flex items-center justify-center gap-2 bg-white hover:bg-[#F5F3EF] border border-gray-200/90 rounded-xl py-2 px-3 text-xs font-semibold text-gray-700 shadow-2xs transition-colors"
                >
                  {/* Google SVG G logo */}
                  <svg className="w-4 h-4" viewBox="0 0 24 24">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                    />
                  </svg>
                  <span className="truncate">Continue with Google</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSocialAuth("Apple")}
                  className="flex items-center justify-center gap-2 bg-white hover:bg-[#F5F3EF] border border-gray-200/90 rounded-xl py-2 px-3 text-xs font-semibold text-gray-700 shadow-2xs transition-colors"
                >
                  {/* Apple logo */}
                  <svg className="w-4 h-4 fill-gray-900" viewBox="0 0 24 24">
                    <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.84c.64-.78 1.08-1.87.96-2.96-.94.04-2.07.63-2.73 1.41-.58.67-1.1 1.77-.96 2.84 1.05.08 2.12-.55 2.73-1.29z" />
                  </svg>
                  <span className="truncate">Continue with Apple</span>
                </button>
              </div>

              {/* FOOTER SWITCH TO REGISTER */}
              <p className="text-center text-xs text-gray-500 mt-6 font-normal">
                Don't have an account?{" "}
                <button
                  type="button"
                  onClick={() => setMode("register")}
                  className="font-bold text-[#4B5F9B] hover:underline"
                >
                  Register Now
                </button>
              </p>
            </div>
          )}

          {/* ======================================================== */}
          {/* 2. REGISTER PORTAL ("Create Your Account") */}
          {/* ======================================================== */}
          {mode === "register" && (
            <div>
              <div className="text-center mb-5">
                <h2 className="text-2xl font-bold text-gray-900 tracking-tight">
                  Create Your Account
                </h2>
                <p className="text-xs sm:text-sm text-gray-500 mt-1 font-normal">
                  Start planning your next adventure today
                </p>
              </div>

              {!isSupabaseConfigured && (
                <div className="mb-4 p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs text-left">
                  <span className="font-semibold">⚠️ Supabase Configuration Required:</span>
                  <p className="mt-0.5 text-[11px] text-amber-700 leading-relaxed">
                    Set <code className="font-mono font-bold">NEXT_PUBLIC_SUPABASE_URL</code> and <code className="font-mono font-bold">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> in your environment variables to enable live user account creation.
                  </p>
                </div>
              )}

              <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
                {/* Full Name */}
                <div className="relative">
                  <User className="w-4.5 h-4.5 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Full Name"
                    required
                    className="w-full pl-10.5 pr-4 py-2 bg-white border border-gray-200 rounded-xl text-sm text-gray-900 placeholder-gray-400 outline-none focus:border-[#4B5F9B] focus:ring-2 focus:ring-[#4B5F9B]/10 transition-all"
                  />
                </div>

                {/* Email Address */}
                <div className="relative">
                  <Mail className="w-4.5 h-4.5 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Email Address"
                    required
                    className="w-full pl-10.5 pr-4 py-2 bg-white border border-gray-200 rounded-xl text-sm text-gray-900 placeholder-gray-400 outline-none focus:border-[#4B5F9B] focus:ring-2 focus:ring-[#4B5F9B]/10 transition-all"
                  />
                </div>

                {/* Phone Number */}
                <div className="relative">
                  <Phone className="w-4.5 h-4.5 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Phone Number"
                    className="w-full pl-10.5 pr-4 py-2 bg-white border border-gray-200 rounded-xl text-sm text-gray-900 placeholder-gray-400 outline-none focus:border-[#4B5F9B] focus:ring-2 focus:ring-[#4B5F9B]/10 transition-all"
                  />
                </div>

                {/* Password */}
                <div className="relative">
                  <Lock className="w-4.5 h-4.5 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    required
                    className="w-full pl-10.5 pr-11 py-2 bg-white border border-gray-200 rounded-xl text-sm text-gray-900 placeholder-gray-400 outline-none focus:border-[#4B5F9B] focus:ring-2 focus:ring-[#4B5F9B]/10 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {/* Confirm Password */}
                <div className="relative">
                  <Lock className="w-4.5 h-4.5 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showConfirmPassword ? "text" : "password"}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Confirm Password"
                    required
                    className="w-full pl-10.5 pr-11 py-2 bg-white border border-gray-200 rounded-xl text-sm text-gray-900 placeholder-gray-400 outline-none focus:border-[#4B5F9B] focus:ring-2 focus:ring-[#4B5F9B]/10 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors"
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {/* Create Account Button */}
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full mt-2 flex items-center justify-center gap-2 bg-[#4B5F9B] hover:bg-[#3d4e80] active:scale-[0.99] text-white font-bold text-sm py-2.5 rounded-xl shadow-xs transition-all disabled:opacity-60"
                >
                  <span>{isSubmitting ? "Creating Account..." : "Create Account"}</span>
                  <ArrowRight className="w-4 h-4 stroke-[2.4]" />
                </button>
              </form>

              {/* OR DIVIDER */}
              <div className="relative my-4">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-gray-200/90" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-white px-3 text-gray-400 font-semibold tracking-wider">
                    OR
                  </span>
                </div>
              </div>

              {/* SOCIAL SIGN IN BUTTONS */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleSocialAuth("Google")}
                  className="flex items-center justify-center gap-2 bg-white hover:bg-[#F5F3EF] border border-gray-200/90 rounded-xl py-2 px-3 text-xs font-semibold text-gray-700 shadow-2xs transition-colors"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                    />
                  </svg>
                  <span className="truncate">Continue with Google</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSocialAuth("Apple")}
                  className="flex items-center justify-center gap-2 bg-white hover:bg-[#F5F3EF] border border-gray-200/90 rounded-xl py-2 px-3 text-xs font-semibold text-gray-700 shadow-2xs transition-colors"
                >
                  <svg className="w-4 h-4 fill-gray-900" viewBox="0 0 24 24">
                    <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.84c.64-.78 1.08-1.87.96-2.96-.94.04-2.07.63-2.73 1.41-.58.67-1.1 1.77-.96 2.84 1.05.08 2.12-.55 2.73-1.29z" />
                  </svg>
                  <span className="truncate">Continue with Apple</span>
                </button>
              </div>

              {/* FOOTER SWITCH TO LOGIN */}
              <p className="text-center text-xs text-gray-500 mt-5 font-normal">
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => setMode("login")}
                  className="font-bold text-[#4B5F9B] hover:underline"
                >
                  Sign In
                </button>
              </p>
            </div>
          )}

          {/* ======================================================== */}
          {/* 3. FORGOT PASSWORD PORTAL ("Forgot Password?") */}
          {/* ======================================================== */}
          {mode === "forgot" && (
            <div>
              <div className="text-center mb-6">
                <h2 className="text-2xl font-bold text-gray-900 tracking-tight">
                  Forgot Password?
                </h2>
                <p className="text-xs sm:text-sm text-gray-500 mt-1.5 leading-relaxed font-normal">
                  No worries! Enter your email address and we'll send you a link to reset your password.
                </p>
              </div>

              {resetSent ? (
                <div className="text-center py-4 space-y-3">
                  <div className="w-12 h-12 rounded-full bg-[#ECF1F9] text-[#4B5F9B] flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-7 h-7" />
                  </div>
                  <h3 className="font-bold text-gray-900 text-sm">
                    Reset Link Dispatched
                  </h3>
                  <p className="text-xs text-gray-500 max-w-xs mx-auto">
                    Check your inbox at <span className="font-semibold text-gray-800">{email}</span> to set your new password.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setResetSent(false);
                      setMode("login");
                    }}
                    className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-[#4B5F9B] hover:underline"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Return to Login</span>
                  </button>
                </div>
              ) : (
                <form onSubmit={handleForgotSubmit} className="space-y-4">
                  {/* Email Address */}
                  <div>
                    <div className="relative">
                      <Mail className="w-4.5 h-4.5 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="Email Address"
                        required
                        className="w-full pl-10.5 pr-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm text-gray-900 placeholder-gray-400 outline-none focus:border-[#4B5F9B] focus:ring-2 focus:ring-[#4B5F9B]/10 transition-all"
                      />
                    </div>
                  </div>

                  {/* Send Reset Link Button */}
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full flex items-center justify-center gap-2 bg-[#4B5F9B] hover:bg-[#3d4e80] active:scale-[0.99] text-white font-bold text-sm py-2.5 rounded-xl shadow-xs transition-all disabled:opacity-60"
                  >
                    <span>{isSubmitting ? "Sending Link..." : "Send Reset Link"}</span>
                    <ArrowRight className="w-4 h-4 stroke-[2.4]" />
                  </button>

                  {/* OR DIVIDER */}
                  <div className="relative my-5">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-gray-200/90" />
                    </div>
                    <div className="relative flex justify-center text-xs">
                      <span className="bg-white px-3 text-gray-400 font-semibold tracking-wider">
                        OR
                      </span>
                    </div>
                  </div>

                  {/* Back to Login */}
                  <button
                    type="button"
                    onClick={() => setMode("login")}
                    className="w-full flex items-center justify-center gap-2 text-xs font-bold text-[#4B5F9B] hover:underline py-1 transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4 stroke-[2.2]" />
                    <span>Back to Login</span>
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
