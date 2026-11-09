import type { Metadata } from "next";
import "./globals.css";

const dmSans = {
  variable: "--font-dm-sans",
  className: "font-sans",
};

export const metadata: Metadata = {
  title: "HappyTraveler - Family Travel Assistant",
  description: "Tell me about your family trip, and I'll share relevant hotel information based on your needs.",
  icons: {
    icon: "/logo.png",
    shortcut: "/logo.png",
    apple: "/logo.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={dmSans.variable}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      </head>
      <body className={`${dmSans.className} min-h-screen bg-[#ECF1F9] text-[#4B5F9B] antialiased selection:bg-emerald-100 selection:text-emerald-900`}>
        {children}
      </body>
    </html>
  );
}
