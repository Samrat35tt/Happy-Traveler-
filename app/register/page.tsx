import React from "react";
import { AuthView } from "@/components/AuthViews";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Create Account - HappyTraveler",
  description: "Start planning your family's next adventure today with verified hotels, infant care, and kids club insights.",
};

export default function RegisterPage() {
  return <AuthView initialMode="register" />;
}
