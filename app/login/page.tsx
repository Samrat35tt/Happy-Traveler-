import React from "react";
import { AuthView } from "@/components/AuthViews";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Sign In - HappyTraveler",
  description: "Sign in to your HappyTraveler account to plan family trips, view verified hotel specs, and manage saved stays.",
};

export default function LoginPage() {
  return <AuthView initialMode="login" />;
}
