import React from "react";
import { AuthView } from "@/components/AuthViews";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Forgot Password - HappyTraveler",
  description: "Reset your HappyTraveler account password securely.",
};

export default function ForgotPasswordPage() {
  return <AuthView initialMode="forgot" />;
}
