"use client";

import React, { useState, useRef, useEffect } from "react";
import Link from "next/link";
import {
  HappyTravelerLogo,
  HappyTravelerHeroLogo,
  AssistantAvatar,
  PalmTreeIcon,
  KidsClubIcon,
  WheelchairIcon,
  PaperclipIcon,
  SendIcon,
} from "@/components/HappyTravelerIcons";
import { HotelData } from "@/components/HotelCard";
import { HorizontalHotelCard, HorizontalCardHotel } from "@/components/HorizontalHotelCard";
import { HotelDetailsModal } from "@/components/HotelDetailsModal";
import { ProfileView } from "@/components/ProfileView";
import { EditProfileView } from "@/components/EditProfileView";
import { MyTripsView } from "@/components/MyTripsView";
import { SavedHotelsView } from "@/components/SavedHotelsView";
import {
  Plus,
  HelpCircle,
  Menu,
  X,
  MessageSquare,
  User,
  Calendar,
  Bookmark,
  Bell,
  ChevronDown,
  ArrowLeft,
  Waves,
  Users,
  Building2,
  Utensils,
  Gamepad2,
  Bed,
  MoreHorizontal,
  Mail,
  Lock,
} from "lucide-react";

const horizontalOrlandoHotels: HorizontalCardHotel[] = [
  {
    id: "loews-royal-pacific",
    name: "Loews Royal Pacific Resort",
    location: "Orlando, FL",
    proximity: "Near Universal Orlando",
    imageUrl: "/images/loews.jpg",
    matchStatus: "matches",
    matchLabel: "Matches your needs",
    rating: 4.6,
    reviewCount: "3,892",
    priceFormatted: "$289",
    kidsClub: { ageRange: "Ages 4–14" },
    infantCare: { status: "Available" },
    connectingRooms: { status: "Available" },
    verifiedSource: "Official hotel website",
    verifiedDate: "Mar 1, 2026",
    pricePerNight: "$289",
    description: "Lush tropical retreat with lagoon-style pool, sandy beach, complimentary water taxis to Universal Studios, and supervised evening camp for kids.",
    amenitiesList: [
      { label: "Pool", icon: <Waves className="w-3.5 h-3.5" /> },
      { label: "Kids Club", icon: <Users className="w-3.5 h-3.5" /> },
      { label: "Family Suites", icon: <Building2 className="w-3.5 h-3.5" /> },
    ],
  },
  {
    id: "disney-grand-floridian",
    name: "Disney's Grand Floridian Resort",
    location: "Orlando, FL",
    proximity: "Disney Resort Area",
    imageUrl: "/images/grand-floridian.jpg",
    matchStatus: "most",
    matchLabel: "Meets most needs",
    rating: 4.7,
    reviewCount: "5,421",
    priceFormatted: "$599",
    kidsClub: { ageRange: "Ages 4–12" },
    infantCare: { status: "Available" },
    connectingRooms: { status: "Limited availability" },
    verifiedSource: "Official hotel website",
    verifiedDate: "Feb 28, 2026",
    pricePerNight: "$599",
    description: "Victorian elegance along the Seven Seas Lagoon with monorail access, zero-entry Courtyard Pool, Disney character meals, and licensed childcare options.",
    amenitiesList: [
      { label: "Pool", icon: <Waves className="w-3.5 h-3.5" /> },
      { label: "Kids Club", icon: <Users className="w-3.5 h-3.5" /> },
      { label: "Dining", icon: <Utensils className="w-3.5 h-3.5" /> },
    ],
  },
  {
    id: "hilton-buena-vista",
    name: "Hilton Orlando Buena Vista Palace",
    location: "Orlando, FL",
    proximity: "Near Disney Springs",
    imageUrl: "/images/hilton.jpg",
    matchStatus: "worth",
    matchLabel: "Worth considering",
    rating: 4.5,
    reviewCount: "2,804",
    priceFormatted: "$269",
    kidsClub: { ageRange: "Ages 4–12" },
    infantCare: { status: "Not clearly stated" },
    connectingRooms: { status: "Available" },
    verifiedSource: "Multiple sources",
    verifiedDate: "Feb 25, 2026",
    pricePerNight: "$269",
    description: "Sprawling lakefront resort with lazy river, private cabanas, walkable pedestrian bridge to Disney Springs dining, and guaranteed connecting suites.",
    amenitiesList: [
      { label: "Pool", icon: <Waves className="w-3.5 h-3.5" /> },
      { label: "Game Room", icon: <Gamepad2 className="w-3.5 h-3.5" /> },
      { label: "Family Rooms", icon: <Bed className="w-3.5 h-3.5" /> },
    ],
  },
];

interface ChatMessage {
  id: string;
  sender: "user" | "assistant";
  text: string;
  timestamp: string;
  horizontalHotels?: HorizontalCardHotel[];
}

export default function HappyTravelerApp() {
  // ONLY 4 MAIN NAVIGATION SECTIONS: "chats" | "profile" | "trips" | "saved" (plus "edit-profile")
  const [currentTab, setCurrentTab] = useState<
    "chats" | "profile" | "trips" | "saved" | "edit-profile"
  >("chats");

  // Selected Recent Chat Item
  const [activeRecentChat, setActiveRecentChat] = useState<string>("Family trip to Orlando");

  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Exact Messages for "Family trip to Orlando" from the latest uploaded image
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "user-orlando",
      sender: "user",
      text: "I'm planning a family trip to Orlando for 5 nights in June with 2 adults and 2 kids (ages 6 and 9). Can you suggest some family-friendly hotels?",
      timestamp: "10:24 AM",
    },
    {
      id: "assistant-intro",
      sender: "assistant",
      text: "Absolutely! Here are 3 family-friendly hotels in Orlando that are great for kids, close to theme parks, and offer excellent family amenities.",
      timestamp: "10:24 AM",
      horizontalHotels: horizontalOrlandoHotels,
    },
    {
      id: "assistant-followup",
      sender: "assistant",
      text: "Would you like me to compare these, check available dates for June, or find more budget-friendly options?",
      timestamp: "10:24 AM",
    },
  ]);

  const [inputValue, setInputValue] = useState("");
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [selectedHotel, setSelectedHotel] = useState<HotelData | null>(null);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // EXACTLY 4 NAVIGATION ITEMS (Preferences completely removed as requested)
  const navItems = [
    { id: "chats", label: "Chats", icon: MessageSquare },
    { id: "profile", label: "My Profile", icon: User },
    { id: "trips", label: "My Trips", icon: Calendar },
    { id: "saved", label: "Saved Hotels", icon: Bookmark },
  ];

  // Recent Chats List
  const recentChats = [
    { id: "Family trip to Orlando", label: "Family trip to Orlando" },
    { id: "Hotels in Miami Beach", label: "Hotels in Miami Beach" },
    { id: "Kid-friendly resorts", label: "Kid-friendly resorts" },
  ];

  const suggestionCards = [
    {
      id: "orlando",
      title: "Find a family-friendly hotel in Orlando",
      prompt: "Can you suggest family-friendly hotels in Orlando with kids pools and character experiences?",
      icon: <PalmTreeIcon />,
    },
    {
      id: "kids-club",
      title: "Hotels with kids club (ages 4–14)",
      prompt: "Show me hotels that have accredited kids clubs for ages 4–14 with fun daily activities.",
      icon: <KidsClubIcon />,
    },
    {
      id: "accessible",
      title: "Accessible hotels with connecting rooms",
      prompt: "Recommend accessible hotels that feature verified connecting rooms for multi-generational families.",
      icon: <WheelchairIcon />,
    },
  ];

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    if (currentTab === "chats") {
      scrollToBottom();
    }
  }, [messages, isTyping, currentTab]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleSendMessage = (customText?: string) => {
    const text = (customText || inputValue).trim();
    if (!text) return;

    if (currentTab !== "chats") {
      setCurrentTab("chats");
    }

    const userMsg: ChatMessage = {
      id: Date.now().toString(),
      sender: "user",
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputValue("");
    setIsTyping(true);

    setTimeout(() => {
      let replyText = "I've checked the latest rates and room availability for your dates! All 3 hotels include verified family accommodations.";

      if (text.toLowerCase().includes("compare")) {
        replyText = "Here is a quick family comparison:\n\n• **Loews Royal Pacific ($289/night)**: Best for Universal parks with free Express Passes and water taxis.\n• **Grand Floridian ($599/night)**: Premier luxury on the Disney Monorail with character breakfasts.\n• **Hilton Buena Vista ($269/night)**: Exceptional value featuring an 800-foot lazy river and bridge to Disney Springs.\n\nWould you like me to reserve connecting rooms for you?";
      } else if (text.toLowerCase().includes("budget")) {
        replyText = "For more budget-friendly Orlando family stays, consider:\n1. **Holiday Inn Resort Orlando Suites - Waterpark** (~$145/night)\n2. **Cabana Bay Beach Resort** (~$179/night with family suites & bowling)\n3. **Drury Plaza Hotel Disney Springs** (~$189/night with complimentary hot breakfast & dinner kickback).";
      } else {
        replyText = "Got it! Would you like me to check connecting suite availability, crib options, or theme park ticket packages for your stay?";
      }

      const assistantMsg: ChatMessage = {
        id: (Date.now() + 1).toString(),
        sender: "assistant",
        text: replyText,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };

      setMessages((prev) => [...prev, assistantMsg]);
      setIsTyping(false);
    }, 800);
  };

  const handleSelectRecentChat = (chatTitle: string) => {
    setActiveRecentChat(chatTitle);
    setCurrentTab("chats");
    setIsSidebarOpen(false);

    if (chatTitle === "Family trip to Orlando") {
      setMessages([
        {
          id: "user-orlando",
          sender: "user",
          text: "I'm planning a family trip to Orlando for 5 nights in June with 2 adults and 2 kids (ages 6 and 9). Can you suggest some family-friendly hotels?",
          timestamp: "10:24 AM",
        },
        {
          id: "assistant-intro",
          sender: "assistant",
          text: "Absolutely! Here are 3 family-friendly hotels in Orlando that are great for kids, close to theme parks, and offer excellent family amenities.",
          timestamp: "10:24 AM",
          horizontalHotels: horizontalOrlandoHotels,
        },
        {
          id: "assistant-followup",
          sender: "assistant",
          text: "Would you like me to compare these, check available dates for June, or find more budget-friendly options?",
          timestamp: "10:24 AM",
        },
      ]);
    } else if (chatTitle === "Hotels in Miami Beach") {
      setMessages([
        {
          id: "user-miami",
          sender: "user",
          text: "Looking for family-friendly beachfront hotels in Miami Beach with kids activities.",
          timestamp: "Yesterday",
        },
        {
          id: "assistant-miami",
          sender: "assistant",
          text: "Here are top Miami Beach family hotels with verified kids clubs and direct sandy beach access:\n\n1. **Loews Miami Beach Hotel** – Dedicated SoBe Kids Club, zero-entry pool, and family cabanas.\n2. **1 Hotel South Beach** – Seedlings kids nature camp and organic family dining.\n3. **The Ritz-Carlton Key Biscayne** – Oceanfront family suites and marine ecology adventures.",
          timestamp: "Yesterday",
        },
      ]);
    } else {
      setMessages([
        {
          id: "user-resorts",
          sender: "user",
          text: "What are the best all-inclusive kid-friendly resorts with certified babysitting?",
          timestamp: "3 days ago",
        },
        {
          id: "assistant-resorts",
          sender: "assistant",
          text: "Top certified kid-friendly resorts offering background-checked childcare:\n\n1. **Beaches Turks & Caicos** – Certified nannies, Sesame Street camp, and massive pirate water park.\n2. **Club Med Sandpiper Bay** – Full-day supervised academy programs for ages 4–17.\n3. **Franklyn D. Resort (Jamaica)** – Includes a complimentary dedicated family vacation nanny throughout your entire stay.",
          timestamp: "3 days ago",
        },
      ]);
    }
  };

  const handleNewChat = () => {
    setCurrentTab("chats");
    setActiveRecentChat("");
    setMessages([]);
    setInputValue("");
    setIsSidebarOpen(false);
    showToast("Started a new chat!");
    inputRef.current?.focus();
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#ECF1F9] text-gray-900 font-sans">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-6 right-6 z-50 bg-[#0c8756] text-white px-4 py-2.5 rounded-2xl shadow-xl text-sm font-medium animate-in fade-in slide-in-from-top-2">
          {toastMessage}
        </div>
      )}

      {/* Mobile Drawer Overlay */}
      {isSidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/30 lg:hidden backdrop-blur-xs transition-opacity"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* LEFT SIDEBAR */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[270px] flex-col justify-between border-r border-[#d4deec] bg-[#ECF1F9] px-5 py-6 transition-transform duration-200 ease-in-out lg:static lg:translate-x-0 ${
          isSidebarOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full"
        }`}
      >
        <div className="overflow-y-auto">
          {/* Top Logo */}
          <div className="flex items-center justify-between">
            <div
              onClick={() => setCurrentTab("chats")}
              className="flex items-center gap-2 cursor-pointer select-none group"
            >
              <HappyTravelerLogo size={34} />
              <div className="flex items-center text-[22px] tracking-tight leading-none">
                <span className="font-semibold text-[#0c8756]">Happy</span>
                <span className="font-bold text-[#4B5F9B]">Traveler</span>
              </div>
            </div>

            <button
              onClick={() => setIsSidebarOpen(false)}
              className="lg:hidden p-1.5 text-[#4B5F9B] hover:bg-[#F5F3EF] rounded-lg"
              aria-label="Close sidebar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* + New Chat Button */}
          <button
            onClick={handleNewChat}
            className="mt-6 flex w-full items-center gap-2.5 rounded-2xl border border-[#d4deec] bg-white px-4 py-2.5 text-sm font-medium text-[#4B5F9B] shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-all hover:bg-[#F5F3EF] active:scale-[0.99]"
          >
            <Plus className="h-4 w-4 text-[#4B5F9B] stroke-[2.2]" />
            <span>New Chat</span>
          </button>

          {/* Navigation Section: EXACTLY 4 OPTIONS */}
          <nav className="mt-7 space-y-1">
            {navItems.map((item) => {
              const isActive =
                currentTab === item.id ||
                (item.id === "profile" && currentTab === "edit-profile");
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setCurrentTab(item.id as any);
                    setIsSidebarOpen(false);
                  }}
                  className={`group flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left text-sm transition-all ${
                    isActive
                      ? "bg-[#0c8756] text-white font-semibold shadow-xs"
                      : "text-[#4B5F9B] hover:bg-[#F5F3EF] font-normal"
                  }`}
                >
                  <Icon
                    className={`w-4.5 h-4.5 shrink-0 stroke-[1.8] ${
                      isActive
                        ? "text-white"
                        : "text-[#4B5F9B]/70 group-hover:text-[#4B5F9B]"
                    }`}
                  />
                  <span className="truncate text-[13.5px]">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Recent Chats Section in Sidebar */}
          <div className="mt-7 pt-5 border-t border-[#d4deec]">
            <h3 className="text-xs font-semibold text-[#4B5F9B] tracking-tight mb-2.5 px-1">
              Recent Chats
            </h3>

            <div className="space-y-1">
              {recentChats.map((chat) => {
                const isActive =
                  currentTab === "chats" && activeRecentChat === chat.id;
                return (
                  <button
                    key={chat.id}
                    onClick={() => handleSelectRecentChat(chat.id)}
                    className={`group flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-sm transition-all ${
                      isActive
                        ? "bg-[#e5ecf9] text-[#4B5F9B] font-semibold"
                        : "text-[#4B5F9B] hover:bg-[#F5F3EF] font-normal"
                    }`}
                  >
                    <MessageSquare
                      className={`w-4 h-4 shrink-0 ${
                        isActive
                          ? "text-[#0c8756] stroke-[2]"
                          : "text-[#4B5F9B]/60 group-hover:text-[#4B5F9B]"
                      }`}
                    />
                    <span className="truncate text-[13px]">{chat.label}</span>
                  </button>
                );
              })}

              {/* View All Chats link */}
              <button
                onClick={() => showToast("All past family chats are archived here.")}
                className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-xs text-[#4B5F9B]/70 hover:text-[#4B5F9B] hover:bg-[#F5F3EF] transition-colors"
              >
                <MoreHorizontal className="w-4 h-4 text-[#4B5F9B]/50 shrink-0" />
                <span>View All Chats</span>
              </button>
            </div>
          </div>
        </div>

        {/* Bottom Information Hub Footer */}
        <div className="pt-4 border-t border-[#d4deec] mt-auto">
          <button
            onClick={() => {
              setCurrentTab("chats");
              handleSendMessage("Tell me more about HappyTraveler verification standards.");
              setIsSidebarOpen(false);
            }}
            className="flex items-start gap-3 w-full text-left rounded-xl p-1.5 hover:bg-[#F5F3EF] transition-colors group"
          >
            <HelpCircle className="w-5 h-5 text-[#4B5F9B] mt-0.5 shrink-0 stroke-[1.8]" />
            <div className="leading-snug">
              <div className="text-[13px] font-semibold text-[#4B5F9B]">
                About HappyTraveler
              </div>
              <div className="text-[11.5px] text-[#4B5F9B]/70 mt-0.5 leading-tight">
                Family travel information hub
              </div>
            </div>
          </button>
        </div>
      </aside>

      {/* MAIN VIEW AREA */}
      <main className="flex-1 flex flex-col h-full overflow-hidden bg-[#ECF1F9] relative">
        {/* Top Header Bar */}
        <header className="flex items-center justify-between px-6 sm:px-8 pt-4 pb-2.5 shrink-0 bg-[#ECF1F9]/90 backdrop-blur-md border-b border-[#d4deec]">
          <button
            onClick={() => setIsSidebarOpen(true)}
            className="lg:hidden p-2 text-[#4B5F9B] hover:bg-[#F5F3EF] rounded-xl transition-colors"
            aria-label="Open sidebar"
          >
            <Menu className="w-6 h-6" />
          </button>

          <div className="hidden lg:block" />

          {/* Right Header: Notification Bell & User Avatar Dropdown */}
          <div className="flex items-center gap-4">
            <button
              onClick={() => showToast("Notifications: You have no unread alerts.")}
              className="p-2 rounded-full text-[#4B5F9B] hover:bg-[#F5F3EF] transition-colors relative"
              aria-label="Notifications"
            >
              <Bell className="w-5 h-5 stroke-[1.9]" />
            </button>

            {/* User Avatar & Dropdown */}
            <div className="relative">
              <button
                onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
                className="flex items-center gap-1.5 p-1 rounded-full hover:bg-[#F5F3EF] transition-colors"
                aria-label="Account menu"
              >
                <div className="w-9 h-9 rounded-full bg-[#dff3e5] text-[#0c8756] font-bold text-sm flex items-center justify-center shadow-2xs">
                  S
                </div>
                <ChevronDown className="w-4 h-4 text-[#4B5F9B] stroke-[2]" />
              </button>

              {/* Account Dropdown Menu */}
              {isUserMenuOpen && (
                <div className="absolute right-0 mt-2 w-56 bg-white rounded-2xl shadow-xl border border-[#d4deec] p-2 z-50 text-xs animate-in fade-in slide-in-from-top-1">
                  <div className="px-3 py-2 border-b border-gray-100">
                    <div className="font-bold text-gray-900">Samrat Saha</div>
                    <div className="text-[11px] text-gray-500 truncate">samrat@example.com</div>
                  </div>

                  <div className="py-1">
                    <button
                      onClick={() => {
                        setCurrentTab("profile");
                        setIsUserMenuOpen(false);
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-gray-700 hover:bg-[#F5F3EF] flex items-center gap-2 font-medium"
                    >
                      <User className="w-4 h-4 text-[#0c8756]" />
                      <span>My Profile</span>
                    </button>

                    <Link
                      href="/login"
                      onClick={() => setIsUserMenuOpen(false)}
                      className="w-full text-left px-3 py-2 rounded-xl text-gray-700 hover:bg-[#F5F3EF] flex items-center gap-2 font-medium"
                    >
                      <Mail className="w-4 h-4 text-[#0c8756]" />
                      <span>Sign In / Login Portal</span>
                    </Link>

                    <Link
                      href="/register"
                      onClick={() => setIsUserMenuOpen(false)}
                      className="w-full text-left px-3 py-2 rounded-xl text-gray-700 hover:bg-[#F5F3EF] flex items-center gap-2 font-medium"
                    >
                      <Plus className="w-4 h-4 text-[#0c8756]" />
                      <span>Create Account (Register)</span>
                    </Link>

                    <Link
                      href="/forgot-password"
                      onClick={() => setIsUserMenuOpen(false)}
                      className="w-full text-left px-3 py-2 rounded-xl text-gray-700 hover:bg-[#F5F3EF] flex items-center gap-2 font-medium"
                    >
                      <Lock className="w-4 h-4 text-[#0c8756]" />
                      <span>Forgot Password</span>
                    </Link>
                  </div>

                  <div className="pt-1 border-t border-gray-100">
                    <Link
                      href="/admin"
                      onClick={() => setIsUserMenuOpen(false)}
                      className="w-full text-left px-3 py-2 rounded-xl text-[#0c8756] hover:bg-[#edf8f0] flex items-center gap-2 font-bold"
                    >
                      <span>👑 Admin Portal</span>
                    </Link>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Dynamic Content Views */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-8 pb-4">
          {currentTab === "chats" ? (
            /* 1. CHATS VIEW (MATCHING YOUR LATEST DESIGN) */
            messages.length === 0 ? (
              /* EMPTY CHAT HERO */
              <div className="min-h-[calc(100vh-210px)] flex flex-col items-center justify-center -mt-4">
                <HappyTravelerHeroLogo />

                <h1 className="text-2xl sm:text-[32px] font-bold text-[#4B5F9B] text-center tracking-tight">
                  Hi! I'm your HappyTraveler assistant.
                </h1>

                <p className="mt-3 text-sm sm:text-[15px] text-[#4B5F9B]/85 text-center max-w-[500px] leading-relaxed">
                  Tell me about your family trip, and I'll share relevant hotel information based on your needs.
                </p>

                <div className="mt-9 grid grid-cols-1 sm:grid-cols-3 gap-3.5 sm:gap-4 max-w-[850px] w-full px-2">
                  {suggestionCards.map((card) => (
                    <button
                      key={card.id}
                      onClick={() => handleSendMessage(card.prompt)}
                      className="flex items-center gap-3.5 bg-white hover:bg-[#F5F3EF] active:scale-[0.98] transition-all duration-150 rounded-[18px] px-4 py-3.5 text-left border border-[#d4deec] group shadow-[0_1px_3px_rgba(75,95,155,0.04)]"
                    >
                      <div className="shrink-0 transition-transform group-hover:scale-105">
                        {card.icon}
                      </div>
                      <span className="text-[13px] sm:text-[13.5px] font-medium text-[#4B5F9B] leading-snug">
                        {card.title}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              /* ACTIVE CHAT CONVERSATION */
              <div className="max-w-5xl mx-auto py-3 space-y-6">
                {/* Chat Title with Back Button */}
                <div className="flex items-center gap-3 pb-2">
                  <button
                    onClick={handleNewChat}
                    className="p-1.5 rounded-xl hover:bg-[#F5F3EF] text-[#4B5F9B] transition-colors"
                    aria-label="Back to new chat"
                  >
                    <ArrowLeft className="w-5 h-5 stroke-[2.2]" />
                  </button>
                  <h2 className="text-lg font-bold text-[#4B5F9B] tracking-tight">
                    {activeRecentChat || "Family trip to Orlando"}
                  </h2>
                </div>

                {/* Messages Sequence */}
                {messages.map((msg) => (
                  <div key={msg.id} className="space-y-4">
                    {/* Message Bubble */}
                    <div
                      className={`flex ${
                        msg.sender === "user"
                          ? "justify-end items-start gap-3"
                          : "justify-start items-start gap-3"
                      }`}
                    >
                      {msg.sender === "assistant" && <AssistantAvatar />}

                      <div className="flex flex-col max-w-[86%] sm:max-w-[78%]">
                        <div
                          className={`px-5 py-3.5 rounded-[22px] text-[14.5px] leading-relaxed ${
                            msg.sender === "user"
                              ? "bg-[#e2ebf9] text-[#4B5F9B] font-medium rounded-tr-xs border border-[#cbd8ed] shadow-2xs"
                              : "bg-white border border-[#d4deec] text-[#4B5F9B] font-normal rounded-tl-xs shadow-2xs"
                          }`}
                        >
                          {msg.text}
                        </div>

                        {/* Timestamp */}
                        <span
                          className={`text-[11px] text-[#4B5F9B]/60 mt-1.5 px-1 ${
                            msg.sender === "user" ? "text-right" : "text-left"
                          }`}
                        >
                          {msg.timestamp}
                        </span>
                      </div>

                      {/* User Avatar on right side */}
                      {msg.sender === "user" && (
                        <div className="w-9 h-9 rounded-full bg-[#dff3e5] text-[#0c8756] font-bold text-sm flex items-center justify-center shrink-0 mt-0.5 shadow-2xs">
                          S
                        </div>
                      )}
                    </div>

                    {/* 3 Horizontal Hotel Cards Row (Grid) */}
                    {msg.horizontalHotels && msg.horizontalHotels.length > 0 && (
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4.5 sm:pl-12 w-full pt-1">
                        {msg.horizontalHotels.map((hotel) => (
                          <HorizontalHotelCard
                            key={hotel.id}
                            hotel={hotel}
                            onViewDetails={(selected) => setSelectedHotel(selected)}
                            onToggleSave={(id) => {
                              showToast(`Saved ${hotel.name} to Saved Hotels!`);
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                ))}

                {isTyping && (
                  <div className="flex items-start gap-3 sm:pl-12">
                    <div className="bg-gray-50 border border-gray-100 px-4 py-2.5 rounded-2xl flex items-center gap-1.5">
                      <div className="w-2 h-2 rounded-full bg-emerald-600 animate-bounce" style={{ animationDelay: "0ms" }} />
                      <div className="w-2 h-2 rounded-full bg-emerald-600 animate-bounce" style={{ animationDelay: "150ms" }} />
                      <div className="w-2 h-2 rounded-full bg-emerald-600 animate-bounce" style={{ animationDelay: "300ms" }} />
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>
            )
          ) : currentTab === "profile" ? (
            /* 2. MY PROFILE VIEW */
            <ProfileView
              onSelectTrip={() => setCurrentTab("trips")}
              onSelectSavedHotel={() => setCurrentTab("saved")}
              onEditProfile={() => setCurrentTab("edit-profile")}
            />
          ) : currentTab === "edit-profile" ? (
            /* 2B. EDIT PROFILE SUB-VIEW */
            <EditProfileView
              onBack={() => setCurrentTab("profile")}
              onSave={() => {
                showToast("Profile changes saved successfully!");
                setCurrentTab("profile");
              }}
            />
          ) : currentTab === "trips" ? (
            /* 3. MY TRIPS VIEW */
            <MyTripsView
              onSelectTrip={(tripId) => {
                if (tripId === "orlando") {
                  handleSelectRecentChat("Family trip to Orlando");
                } else if (tripId === "miami") {
                  handleSelectRecentChat("Hotels in Miami Beach");
                }
              }}
              onPlanNewTrip={handleNewChat}
            />
          ) : (
            /* 4. SAVED HOTELS VIEW */
            <SavedHotelsView
              onViewDetails={(hotel) => setSelectedHotel(hotel)}
              onAskAssistant={(hotel) => {
                setCurrentTab("chats");
                handleSendMessage(`Tell me more about ${hotel.name} in ${hotel.location} for our family.`);
              }}
            />
          )}
        </div>

        {/* BOTTOM INPUT BAR (Active on Chats) */}
        {currentTab === "chats" && (
          <div className="p-4 sm:pb-6 sm:pt-2 w-full max-w-[880px] mx-auto px-4 shrink-0">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="relative flex items-center gap-3 bg-white rounded-full border border-[#d4deec] shadow-[0_2px_12px_rgba(75,95,155,0.06)] px-4 py-2 sm:py-2.5 focus-within:border-[#4B5F9B] focus-within:ring-2 focus-within:ring-[#4B5F9B]/10 transition-all"
            >
              <button
                type="button"
                aria-label="Attach file"
                onClick={() => showToast("Attachment: Select itinerary or booking documents.")}
                className="p-1 rounded-full hover:bg-[#F5F3EF] text-[#4B5F9B] transition-colors"
              >
                <PaperclipIcon />
              </button>

              <input
                ref={inputRef}
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder="Ask anything about hotels, trips, or travel plans..."
                className="w-full bg-transparent outline-none text-[14.5px] sm:text-[15px] text-[#4B5F9B] placeholder-[#4B5F9B]/55 tracking-normal"
              />

              <button
                type="submit"
                disabled={!inputValue.trim()}
                aria-label="Send message"
                className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-all bg-[#065a36] hover:bg-[#086a40] active:scale-95 shadow-sm text-white"
              >
                <SendIcon />
              </button>
            </form>
          </div>
        )}
      </main>

      {/* Hotel Details Modal (Works across all sections) */}
      <HotelDetailsModal
        hotel={selectedHotel}
        onClose={() => setSelectedHotel(null)}
      />
    </div>
  );
}
