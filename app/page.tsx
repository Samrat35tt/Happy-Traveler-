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
import { ProductionToast } from "@/components/ProductionToast";
import { createClient } from "@/lib/supabase/client";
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
  Building2,
  MoreHorizontal,
  Mail,
  Lock,
  Trash2,
  Edit2,
  Check,
  Clock,
  Sparkles,
} from "lucide-react";

export interface ChatMessage {
  id: string;
  sender: "user" | "assistant";
  text: string;
  timestamp: string;
  horizontalHotels?: HorizontalCardHotel[];
}

export interface ChatSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  updatedAt: string;
}

function mapApiHotelsToHorizontal(hotels: any[]): HorizontalCardHotel[] {
  if (!Array.isArray(hotels)) return [];
  return hotels.map((hotel: any) => {
    const ratingNum = hotel.rating !== undefined && hotel.rating !== null ? Number(hotel.rating) : 0;
    const priceNum = typeof hotel.starting_price === "number" ? hotel.starting_price : 280;
    const matchScore = hotel.matchScore || 80;

    let matchStatus: "matches" | "most" | "worth" = "matches";
    let matchLabel = "Matches your needs";
    if (matchScore < 75) {
      matchStatus = "worth";
      matchLabel = "Worth considering";
    } else if (matchScore < 85) {
      matchStatus = "most";
      matchLabel = "Meets most needs";
    }

    const amenitiesList = Array.isArray(hotel.amenities) && hotel.amenities.length > 0
      ? hotel.amenities.slice(0, 3).map((a: string) => ({ label: a }))
      : [
          { label: "Pool" },
          { label: "Kids Club" },
          { label: "Family Suites" },
        ];

    return {
      id: hotel.id || `hotel-${Math.random().toString(36).substr(2, 9)}`,
      name: hotel.name || "Family Friendly Resort",
      location: hotel.location || hotel.destination || "Destination",
      proximity: hotel.destination ? `Near ${hotel.destination}` : "Central Location",
      imageUrl: hotel.image_url || "/images/loews.jpg",
      matchStatus,
      matchLabel,
      rating: ratingNum,
      reviewCount: (Number(hotel.review_count) || 0).toLocaleString(),
      priceFormatted: `$${Math.round(priceNum)}`,
      pricePerNight: `$${Math.round(priceNum)}`,
      kidsClub: { ageRange: hotel.kids_club_age_range || "Ages 4–12" },
      infantCare: {
        status: (hotel.infant_care_status || "").toLowerCase().includes("available")
          ? "Available"
          : "Not clearly stated",
      },
      connectingRooms: {
        status: (hotel.connecting_rooms_status || "").toLowerCase().includes("guaranteed")
          ? "Available"
          : "Limited availability",
      },
      verifiedSource: "Verified Hotel Catalog",
      verifiedDate: "Live Sync",
      description: Array.isArray(hotel.matchReasons) && hotel.matchReasons.length > 0
        ? hotel.matchReasons.join(". ")
        : `${hotel.name} offers certified family-friendly accommodations and amenities.`,
      amenitiesList,
    };
  });
}

const CHAT_STORAGE_KEY = "happytraveler_chat_sessions_v1";
const LOCAL_SAVED_HOTELS_KEY = "happytraveler_saved_hotels_v1";
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function HappyTravelerApp() {
  const supabase = createClient();

  // Navigation tabs: chats | profile | trips | saved | edit-profile
  const [currentTab, setCurrentTab] = useState<
    "chats" | "profile" | "trips" | "saved" | "edit-profile"
  >("chats");

  // Chat sessions state - lazy initialized to avoid blocking hydration or re-running on re-render
  const [chatSessions, setChatSessions] = useState<ChatSession[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const stored = localStorage.getItem(CHAT_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.warn("Failed to read initial chat sessions", e);
    }
    return [];
  });
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [activeRecentChat, setActiveRecentChat] = useState<string>("");
  const [messages, setMessages] = useState<ChatMessage[]>([]); // Clean New Chat on open

  // View All Chats Modal & Renaming
  const [isViewAllChatsOpen, setIsViewAllChatsOpen] = useState(false);
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null);
  const [renameTitleInput, setRenameTitleInput] = useState("");

  // Input & UI States
  const [inputValue, setInputValue] = useState("");
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [selectedHotel, setSelectedHotel] = useState<HotelData | null>(null);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [profileVersion, setProfileVersion] = useState(0);
  const [savedHotels, setSavedHotels] = useState<any[]>([]);

  // Authenticated user state
  const [currentUser, setCurrentUser] = useState<{
    id?: string;
    email?: string;
    fullName?: string;
    location?: string;
  } | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Load chat sessions from localStorage & Supabase auth
  useEffect(() => {
    try {
      const stored = localStorage.getItem(CHAT_STORAGE_KEY);
      if (stored) {
        const parsed: ChatSession[] = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          setChatSessions(parsed);
        }
      }
    } catch (e) {
      console.warn("Failed to load local chat sessions", e);
    }

    // Initialize savedHotels on mount from localStorage
    try {
      const storedSaved = localStorage.getItem(LOCAL_SAVED_HOTELS_KEY);
      if (storedSaved) {
        const parsed = JSON.parse(storedSaved);
        if (Array.isArray(parsed)) {
          setSavedHotels(parsed);
        }
      }
    } catch (e) {
      console.warn("Failed to load local saved hotels", e);
    }

    // Check user auth
    async function loadAuth() {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const { data: profile } = await supabase
            .from("profiles")
            .select("full_name, email")
            .eq("id", user.id)
            .single();
          setCurrentUser({
            id: user.id,
            email: user.email || profile?.email || "",
            fullName: profile?.full_name || user.user_metadata?.full_name || "Traveler",
          });

          // Fetch saved hotels from Supabase if authenticated with valid UUID
          if (UUID_REGEX.test(user.id)) {
            try {
              const { data: dbSaved } = await supabase
                .from("saved_hotels")
                .select("*, hotels(*)")
                .eq("user_id", user.id);
              if (dbSaved && dbSaved.length > 0) {
                const mapped = dbSaved.map((item: any) => {
                  const h = item.hotels || {};
                  return {
                    id: item.hotel_id || h.id || `saved-${item.id}`,
                    name: h.name || (item.notes?.startsWith("Saved from chat: ") ? item.notes.replace("Saved from chat: ", "") : "Family Resort"),
                    location: h.location || h.destination || "Popular Destination",
                    proximity: h.destination ? `Near ${h.destination}` : "Family Resort Area",
                    imageUrl: h.image_url || "/images/loews.jpg",
                    matchStatus: "matches",
                    matchLabel: "Saved Favorite",
                    kidsClub: { ageRange: h.kids_club_age_range || "Ages 4–12" },
                    infantCare: {
                      status: (h.infant_care_status || "").toLowerCase().includes("available")
                        ? "Available"
                        : "Not clearly stated",
                    },
                    connectingRooms: {
                      status: (h.connecting_rooms_status || "").toLowerCase().includes("guaranteed")
                        ? "Available"
                        : "Limited availability",
                    },
                    verifiedSource: "Verified Hotel Catalog",
                    verifiedDate: "Live Sync",
                    pricePerNight: h.starting_price ? `$${Math.round(h.starting_price)}` : "$280",
                    tripTag: (h.destination || h.location || "").toLowerCase().includes("miami") ? "miami" : "orlando",
                    notes: item.notes || "Family friendly accommodation",
                  };
                });
                setSavedHotels((prev) => {
                  const map = new Map();
                  for (const h of mapped) {
                    if (h && h.id) map.set(h.id, h);
                  }
                  for (const h of prev) {
                    if (h && h.id && !map.has(h.id)) {
                      map.set(h.id, h);
                    }
                  }
                  return Array.from(map.values());
                });
              }
            } catch (err) {
              console.warn("Supabase saved hotels fetch:", err);
            }
          }
        } else {
          // Read authenticated session from local storage
          const storedSession = localStorage.getItem("happytraveler_session_user");
          if (storedSession) {
            try {
              const sessionUser = JSON.parse(storedSession);
              if (sessionUser && sessionUser.email) {
                setCurrentUser({
                  id: sessionUser.id || `user-${Date.now()}`,
                  email: sessionUser.email,
                  fullName: sessionUser.fullName || "Traveler",
                });
              }
            } catch (e) {}
          }
        }

        // Read local profile state so changes appear immediately everywhere
        const localProf = localStorage.getItem("happytraveler_user_profile_v1");
        if (localProf) {
          const parsed = JSON.parse(localProf);
          if (parsed.fullName) {
            setCurrentUser((prev) => ({
              id: prev?.id || `user-${Date.now()}`,
              email: prev?.email || parsed.email || "",
              fullName: parsed.fullName,
            }));
          }
        }
      } catch (err) {
        console.warn("Supabase auth check:", err);
      }
    }
    loadAuth();
  }, []);

  // Re-sync saved hotels whenever active tab changes
  useEffect(() => {
    try {
      const local = localStorage.getItem(LOCAL_SAVED_HOTELS_KEY);
      if (local) {
        const parsed = JSON.parse(local);
        if (Array.isArray(parsed)) {
          setSavedHotels(parsed);
        }
      }
    } catch (e) {}
  }, [currentTab]);

  // Save sessions to localStorage whenever updated
  const persistSessions = (updated: ChatSession[]) => {
    setChatSessions(updated);
    try {
      localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(updated));
    } catch (e) {
      console.warn("Failed to persist sessions", e);
    }
  };

  // Sign out user and purge all session data to guarantee privacy and zero data leakage
  const handleSignOut = async () => {
    setIsUserMenuOpen(false);
    try {
      await supabase.auth.signOut();
    } catch (e) {
      console.warn("Sign out error", e);
    }

    // 1. Thoroughly purge all stored user & session data from localStorage and sessionStorage
    if (typeof window !== "undefined") {
      try {
        const keysToRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (
            key &&
            (key.startsWith("happytraveler_") ||
             key.startsWith("sb-") ||
             key.includes("supabase"))
          ) {
            keysToRemove.push(key);
          }
        }
        keysToRemove.forEach((k) => localStorage.removeItem(k));
        sessionStorage.clear();
      } catch (err) {
        console.warn("Error clearing storage on logout:", err);
      }
    }

    // 2. Clear all in-memory React state to guarantee zero leakage
    setCurrentUser(null);
    setChatSessions([]);
    setMessages([]);
    setActiveSessionId(null);
    setActiveRecentChat("");
    setSelectedHotel(null);
    setCurrentTab("chats");
    setInputValue("");
    setSavedHotels([]);
    setProfileVersion((v) => v + 1);

    showToast("Signed out successfully. Redirecting to login...");
    setTimeout(() => {
      window.location.href = "/login";
    }, 400);
  };

  const navItems = [
    { id: "chats", label: "Chats", icon: MessageSquare },
    { id: "profile", label: "My Profile", icon: User },
    { id: "trips", label: "My Trips", icon: Calendar },
    { id: "saved", label: "Saved Hotels", icon: Bookmark },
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
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Start fresh clean chat
  const handleNewChat = () => {
    setCurrentTab("chats");
    setActiveSessionId(null);
    setActiveRecentChat("");
    setMessages([]);
    setInputValue("");
    setIsSidebarOpen(false);
    setIsViewAllChatsOpen(false);
    showToast("Started a new chat!");
    setTimeout(() => inputRef.current?.focus(), 100);
  };

  // Open existing chat session
  const handleSelectSession = (session: ChatSession) => {
    if (!session) return;
    setActiveSessionId(session.id);
    setActiveRecentChat(session.title || "Chat");
    setMessages(Array.isArray(session.messages) ? session.messages.filter(Boolean) : []);
    setCurrentTab("chats");
    setIsSidebarOpen(false);
    setIsViewAllChatsOpen(false);
  };

  // Rename existing chat session
  const handleRenameSession = (sessionId: string) => {
    if (!renameTitleInput.trim()) return;
    const updated = chatSessions.map((s) =>
      s.id === sessionId ? { ...s, title: renameTitleInput.trim(), updatedAt: new Date().toISOString() } : s
    );
    persistSessions(updated);
    if (activeSessionId === sessionId) {
      setActiveRecentChat(renameTitleInput.trim());
    }
    setRenamingSessionId(null);
    setRenameTitleInput("");
    showToast("Chat renamed successfully.");
  };

  // Delete chat session
  const handleDeleteSession = (sessionId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const updated = chatSessions.filter((s) => s.id !== sessionId);
    persistSessions(updated);
    if (activeSessionId === sessionId) {
      handleNewChat();
    }
    showToast("Chat deleted.");
  };

  // Send message to LIVE AI engine via /api/chat
  const handleSendMessage = async (customText?: string) => {
    const text = (customText || inputValue).trim();
    if (!text || isTyping) return;

    if (currentTab !== "chats") {
      setCurrentTab("chats");
    }

    const userMsg: ChatMessage = {
      id: Date.now().toString(),
      sender: "user",
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    setInputValue("");
    setIsTyping(true);

    // Determine session ID and title
    let currentSessionId = activeSessionId;
    let currentSessionTitle = activeRecentChat;

    if (!currentSessionId) {
      currentSessionId = `session-${Date.now()}`;
      currentSessionTitle = text.slice(0, 36) + (text.length > 36 ? "..." : "");
      setActiveSessionId(currentSessionId);
      setActiveRecentChat(currentSessionTitle);
    }

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          conversationHistory: messages.map((m) => ({
            role: m.sender === "user" ? "user" : "assistant",
            content: m.text,
          })),
        }),
      });

      const data = await response.json();

      let replyText = "I'm looking into verified family-friendly stays for you.";
      let horizontalHotels: HorizontalCardHotel[] | undefined;

      if (!response.ok) {
        if (response.status === 429) {
          replyText = data.error || "Rate limit reached: Maximum 30 queries per 10 seconds. Please wait a moment.";
        } else if (response.status === 403) {
          replyText = data.error || "Security policy warning: Your request could not be processed.";
        } else {
          replyText = data.error || "Sorry, an unexpected error occurred while processing your request.";
        }
      } else if (data.success && data.data) {
        replyText = data.data.reply || "Here are family-friendly options matching your preferences:";
        if (Array.isArray(data.data.recommendedHotels) && data.data.recommendedHotels.length > 0) {
          horizontalHotels = mapApiHotelsToHorizontal(data.data.recommendedHotels);
        }
      }

      const assistantMsg: ChatMessage = {
        id: (Date.now() + 1).toString(),
        sender: "assistant",
        text: replyText,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        horizontalHotels,
      };

      const finalMessages = [...newMessages, assistantMsg];
      setMessages(finalMessages);

      // Persist session
      const existingIndex = chatSessions.findIndex((s) => s.id === currentSessionId);
      let updatedSessions: ChatSession[];
      if (existingIndex >= 0) {
        updatedSessions = [...chatSessions];
        updatedSessions[existingIndex] = {
          ...updatedSessions[existingIndex],
          messages: finalMessages,
          updatedAt: new Date().toISOString(),
        };
      } else {
        const newSession: ChatSession = {
          id: currentSessionId,
          title: currentSessionTitle || "New Conversation",
          messages: finalMessages,
          updatedAt: new Date().toISOString(),
        };
        updatedSessions = [newSession, ...chatSessions];
      }
      persistSessions(updatedSessions);
    } catch (err) {
      console.error("Chat error:", err);
      const errorMsg: ChatMessage = {
        id: (Date.now() + 1).toString(),
        sender: "assistant",
        text: "Unable to reach the assistant server right now. Please ensure your connection is active and try again.",
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };
      setMessages([...newMessages, errorMsg]);
    } finally {
      setIsTyping(false);
    }
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#ECF1F9] text-gray-900 font-sans">
      {/* Industry-Grade Animated Toast Notification */}
      <ProductionToast
        message={toastMessage}
        onClose={() => setToastMessage(null)}
        duration={3500}
      />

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
                <span className="font-semibold text-[#4B5F9B]">Happy</span>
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

          {/* + New Chat Button (Defaults to clean conversation) */}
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
                      ? "bg-[#4B5F9B] text-white font-semibold shadow-xs"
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
            <div className="flex items-center justify-between mb-2.5 px-1">
              <h3 className="text-xs font-semibold text-[#4B5F9B] tracking-tight">
                Recent Chats
              </h3>
              {chatSessions.length > 0 && (
                <button
                  onClick={() => setIsViewAllChatsOpen(true)}
                  className="text-[11px] text-[#4B5F9B] hover:underline font-semibold"
                >
                  View All ({chatSessions.length})
                </button>
              )}
            </div>

            <div className="space-y-1">
              {chatSessions.length === 0 ? (
                <div className="px-2 py-3 text-xs text-[#4B5F9B]/60 italic">
                  No conversations yet. Start a new chat!
                </div>
              ) : (
                chatSessions.slice(0, 4).map((session) => {
                  const isActive =
                    currentTab === "chats" && activeSessionId === session.id;
                  return (
                    <div
                      key={session.id}
                      className={`group flex items-center justify-between rounded-xl px-2.5 py-2 text-left text-sm transition-all ${
                        isActive
                          ? "bg-[#e5ecf9] text-[#4B5F9B] font-semibold"
                          : "text-[#4B5F9B] hover:bg-[#F5F3EF] font-normal"
                      }`}
                    >
                      <button
                        onClick={() => handleSelectSession(session)}
                        className="flex items-center gap-2.5 truncate flex-1 text-left"
                      >
                        <MessageSquare
                          className={`w-4 h-4 shrink-0 ${
                            isActive
                              ? "text-[#4B5F9B] stroke-[2]"
                              : "text-[#4B5F9B]/60 group-hover:text-[#4B5F9B]"
                          }`}
                        />
                        <span className="truncate text-[13px]">{session.title}</span>
                      </button>

                      <button
                        onClick={(e) => handleDeleteSession(session.id, e)}
                        className="opacity-0 group-hover:opacity-100 p-1 hover:text-red-600 transition-opacity"
                        aria-label="Delete chat"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}

              {chatSessions.length > 0 && (
                <button
                  onClick={() => setIsViewAllChatsOpen(true)}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs text-[#4B5F9B]/70 hover:text-[#4B5F9B] hover:bg-[#F5F3EF] transition-colors"
                >
                  <MoreHorizontal className="w-4 h-4 text-[#4B5F9B]/50 shrink-0" />
                  <span>View All Chats</span>
                </button>
              )}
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
                <div className="w-9 h-9 rounded-full bg-[#ECF1F9] text-[#4B5F9B] font-bold text-sm flex items-center justify-center border border-[#d4deec] shadow-2xs">
                  {currentUser?.fullName?.charAt(0).toUpperCase() || "T"}
                </div>
                <ChevronDown className="w-4 h-4 text-[#4B5F9B] stroke-[2]" />
              </button>

              {/* Account Dropdown Menu (Clean Production: Only Profile & Navigation - No Auth/Admin links) */}
              {isUserMenuOpen && (
                <div className="absolute right-0 mt-2 w-56 bg-white rounded-2xl shadow-xl border border-[#d4deec] p-2 z-50 text-xs animate-in fade-in slide-in-from-top-1">
                  <div className="px-3 py-2 border-b border-gray-100">
                    <div className="font-bold text-gray-900">
                      {currentUser?.fullName || "Guest Traveler"}
                    </div>
                    <div className="text-[11px] text-gray-500 truncate">
                      {currentUser?.email || "Not signed in"}
                    </div>
                  </div>

                  <div className="py-1 space-y-0.5">
                    <button
                      onClick={() => {
                        setCurrentTab("profile");
                        setIsUserMenuOpen(false);
                      }}
                      className="group w-full text-left px-3 py-2 rounded-xl text-[#4B5F9B] hover:bg-[#4B5F9B] hover:text-white flex items-center gap-2 font-medium transition-colors"
                    >
                      <User className="w-4 h-4 text-[#4B5F9B] group-hover:text-white" />
                      <span>My Profile</span>
                    </button>

                    <button
                      onClick={() => {
                        setCurrentTab("trips");
                        setIsUserMenuOpen(false);
                      }}
                      className="group w-full text-left px-3 py-2 rounded-xl text-[#4B5F9B] hover:bg-[#4B5F9B] hover:text-white flex items-center gap-2 font-medium transition-colors"
                    >
                      <Calendar className="w-4 h-4 text-[#4B5F9B] group-hover:text-white" />
                      <span>My Trips</span>
                    </button>

                    <button
                      onClick={() => {
                        setCurrentTab("saved");
                        setIsUserMenuOpen(false);
                      }}
                      className="group w-full text-left px-3 py-2 rounded-xl text-[#4B5F9B] hover:bg-[#4B5F9B] hover:text-white flex items-center gap-2 font-medium transition-colors"
                    >
                      <Bookmark className="w-4 h-4 text-[#4B5F9B] group-hover:text-white" />
                      <span>Saved Hotels</span>
                    </button>
                  </div>

                  <div className="pt-1 border-t border-gray-100">
                    {currentUser?.email ? (
                      <button
                        onClick={handleSignOut}
                        className="group w-full text-left px-3 py-2 rounded-xl text-rose-600 hover:bg-rose-500 hover:text-white flex items-center gap-2 font-medium transition-colors"
                      >
                        <User className="w-4 h-4 text-rose-500 group-hover:text-white" />
                        <span>Sign Out</span>
                      </button>
                    ) : (
                      <Link
                        href="/login"
                        onClick={() => setIsUserMenuOpen(false)}
                        className="group w-full text-left px-3 py-2 rounded-xl text-[#4B5F9B] hover:bg-[#4B5F9B] hover:text-white flex items-center gap-2 font-semibold transition-colors"
                      >
                        <Mail className="w-4 h-4 text-[#4B5F9B] group-hover:text-white" />
                        <span>Sign In</span>
                      </Link>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Dynamic Content Views */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-8 pb-4">
          {currentTab === "chats" ? (
            messages.length === 0 ? (
              /* CLEAN NEW CHAT HERO - Welcoming screen for every new conversation */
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
                {/* Chat Title with Back / New Chat Button */}
                <div className="flex items-center justify-between pb-2 border-b border-[#d4deec]/50">
                  <div className="flex items-center gap-3">
                    <button
                      onClick={handleNewChat}
                      className="p-1.5 rounded-xl hover:bg-[#F5F3EF] text-[#4B5F9B] transition-colors"
                      aria-label="Back to new chat"
                      title="Start a new chat"
                    >
                      <ArrowLeft className="w-5 h-5 stroke-[2.2]" />
                    </button>
                    <h2 className="text-lg font-bold text-[#4B5F9B] tracking-tight">
                      {activeRecentChat || "Family Trip Discussion"}
                    </h2>
                  </div>

                  <button
                    onClick={() => setIsViewAllChatsOpen(true)}
                    className="text-xs font-semibold text-[#4B5F9B] hover:underline flex items-center gap-1.5"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>View All Chats</span>
                  </button>
                </div>

                {/* Messages Sequence */}
                {messages.map((msg) => (
                  <div key={msg.id} className="space-y-4">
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
                          className={`px-5 py-3.5 rounded-[22px] text-[14.5px] leading-relaxed whitespace-pre-wrap ${
                            msg.sender === "user"
                              ? "bg-[#e2ebf9] text-[#4B5F9B] font-medium rounded-tr-xs border border-[#cbd8ed] shadow-2xs"
                              : "bg-white border border-[#d4deec] text-[#4B5F9B] font-normal rounded-tl-xs shadow-2xs"
                          }`}
                        >
                          {msg.text}
                        </div>

                        <span
                          className={`text-[11px] text-[#4B5F9B]/60 mt-1.5 px-1 ${
                            msg.sender === "user" ? "text-right" : "text-left"
                          }`}
                        >
                          {msg.timestamp}
                        </span>
                      </div>

                      {msg.sender === "user" && (
                        <div className="w-9 h-9 rounded-full bg-[#ECF1F9] text-[#4B5F9B] font-bold text-sm flex items-center justify-center border border-[#d4deec] shrink-0 mt-0.5 shadow-2xs">
                          {currentUser?.fullName?.charAt(0).toUpperCase() || "T"}
                        </div>
                      )}
                    </div>

                    {/* Dynamic Hotel Cards from Decision Engine */}
                    {msg.horizontalHotels && msg.horizontalHotels.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:pl-12 w-full pt-1">
                        {msg.horizontalHotels.map((hotel) => (
                          <HorizontalHotelCard
                            key={hotel.id}
                            hotel={hotel}
                            isSaved={savedHotels.some((h) => h.id === hotel.id)}
                            onViewDetails={(selected) => setSelectedHotel(selected)}
                            onToggleSave={async (id) => {
                              const isAlreadySaved = savedHotels.some((h) => h.id === hotel.id);
                              if (isAlreadySaved) {
                                // UNSAVE: Remove from state and localStorage
                                const updated = savedHotels.filter((h) => h.id !== hotel.id);
                                setSavedHotels(updated);
                                try {
                                  localStorage.setItem(LOCAL_SAVED_HOTELS_KEY, JSON.stringify(updated));
                                } catch (e) {
                                  console.warn("Local storage unsave error", e);
                                }
                                if (currentUser?.id && UUID_REGEX.test(currentUser.id)) {
                                  try {
                                    await supabase
                                      .from("saved_hotels")
                                      .delete()
                                      .eq("user_id", currentUser.id)
                                      .eq("hotel_id", id);
                                  } catch (e) {
                                    console.warn("Supabase unsave error", e);
                                  }
                                }
                                showToast(`Removed ${hotel.name} from your Saved Hotels!`);
                              } else {
                                // SAVE: Add to state and prepend to localStorage
                                const savedItem = {
                                  ...hotel,
                                  tripTag: hotel.location?.toLowerCase().includes("miami") ? "miami" : "orlando",
                                  notes: `Saved from chat: ${hotel.name}`,
                                };
                                const updated = [savedItem, ...savedHotels.filter((h) => h.id !== hotel.id)];
                                setSavedHotels(updated);
                                try {
                                  localStorage.setItem(LOCAL_SAVED_HOTELS_KEY, JSON.stringify(updated));
                                } catch (e) {
                                  console.warn("Local storage save error", e);
                                }
                                if (currentUser?.id && UUID_REGEX.test(currentUser.id)) {
                                  try {
                                    await supabase.from("saved_hotels").upsert(
                                      {
                                        user_id: currentUser.id,
                                        hotel_id: id,
                                        notes: "Saved from chat: " + hotel.name,
                                      },
                                      { onConflict: "user_id,hotel_id" }
                                    );
                                  } catch (e) {
                                    console.warn("Supabase save error", e);
                                  }
                                }
                                showToast(`Saved ${hotel.name} to your Saved Hotels!`);
                              }
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                ))}

                {isTyping && (
                  <div className="flex items-start gap-3 sm:pl-12">
                    <AssistantAvatar />
                    <div className="bg-white border border-[#d4deec] px-4 py-2.5 rounded-2xl flex items-center gap-1.5 shadow-2xs">
                      <div className="w-2 h-2 rounded-full bg-[#4B5F9B] animate-bounce" style={{ animationDelay: "0ms" }} />
                      <div className="w-2 h-2 rounded-full bg-[#4B5F9B] animate-bounce" style={{ animationDelay: "150ms" }} />
                      <div className="w-2 h-2 rounded-full bg-[#4B5F9B] animate-bounce" style={{ animationDelay: "300ms" }} />
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>
            )
          ) : currentTab === "profile" ? (
            <ProfileView
              key={profileVersion}
              onSelectTrip={() => setCurrentTab("trips")}
              onSelectSavedHotel={() => setCurrentTab("saved")}
              onEditProfile={() => setCurrentTab("edit-profile")}
            />
          ) : currentTab === "edit-profile" ? (
            <EditProfileView
              onBack={() => setCurrentTab("profile")}
              onSave={(updatedProfile) => {
                if (updatedProfile?.fullName) {
                  setCurrentUser((prev: any) => ({
                    ...(prev || {}),
                    fullName: updatedProfile.fullName,
                    email: updatedProfile.email || prev?.email,
                    location: updatedProfile.location || prev?.location,
                  }));
                }
                setProfileVersion((v) => v + 1);
                showToast("Profile changes saved successfully!");
                setCurrentTab("profile");
              }}
            />
          ) : currentTab === "trips" ? (
            <MyTripsView
              onSelectTrip={(tripId) => {
                handleNewChat();
                handleSendMessage(`Tell me more about trip itinerary ${tripId}`);
              }}
              onPlanNewTrip={handleNewChat}
            />
          ) : (
            <SavedHotelsView
              onViewDetails={(hotel) => setSelectedHotel(hotel)}
              onAskAssistant={(hotel) => {
                setCurrentTab("chats");
                handleSendMessage(`Tell me more about ${hotel.name} in ${hotel.location} for our family trip.`);
              }}
            />
          )}
        </div>

        {/* BOTTOM INPUT BAR */}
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
                onClick={() => showToast("Attachment: Select family preferences or booking documents.")}
                className="p-1 rounded-full hover:bg-[#F5F3EF] text-[#4B5F9B] transition-colors"
              >
                <PaperclipIcon />
              </button>

              <input
                ref={inputRef}
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder="Ask anything about family hotels, trips, or travel plans..."
                className="w-full bg-transparent outline-none text-[14.5px] sm:text-[15px] text-[#4B5F9B] placeholder-[#4B5F9B]/55 tracking-normal"
              />

              <button
                type="submit"
                disabled={!inputValue.trim() || isTyping}
                aria-label="Send message"
                className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-all bg-[#4B5F9B] hover:bg-[#3d4e80] disabled:opacity-40 active:scale-95 shadow-sm text-white"
              >
                <SendIcon />
              </button>
            </form>
          </div>
        )}
      </main>

      {/* VIEW ALL CHATS MODAL (Reuse, Rename, Delete Past Conversations) */}
      {isViewAllChatsOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-[#d4deec] shadow-2xl max-w-xl w-full p-6 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2.5">
                <MessageSquare className="w-5 h-5 text-[#4B5F9B]" />
                <h3 className="text-lg font-bold text-gray-900">All Past Conversations</h3>
              </div>
              <button
                onClick={() => {
                  setIsViewAllChatsOpen(false);
                  setRenamingSessionId(null);
                }}
                className="p-1.5 text-gray-400 hover:text-gray-700 rounded-lg hover:bg-gray-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex justify-between items-center py-1">
              <p className="text-xs text-gray-500">
                You can reload, rename, or delete any past conversation below:
              </p>
              <button
                onClick={handleNewChat}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#4B5F9B] text-white text-xs font-semibold hover:bg-[#3d4e80] transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ New Chat</span>
              </button>
            </div>

            <div className="overflow-y-auto flex-1 space-y-2 pr-1">
              {chatSessions.length === 0 ? (
                <div className="text-center py-12 text-gray-400 text-sm">
                  No saved conversations yet. Start chatting to create your first session!
                </div>
              ) : (
                chatSessions.map((session) => (
                  <div
                    key={session.id}
                    className="p-3.5 rounded-2xl border border-gray-200/90 hover:border-[#4B5F9B] hover:bg-[#ECF1F9]/50 transition-all flex items-center justify-between gap-3 group"
                  >
                    {renamingSessionId === session.id ? (
                      <div className="flex items-center gap-2 flex-1">
                        <input
                          type="text"
                          value={renameTitleInput}
                          onChange={(e) => setRenameTitleInput(e.target.value)}
                          className="flex-1 px-3 py-1.5 rounded-xl border border-gray-300 text-sm outline-none focus:border-[#4B5F9B]"
                          autoFocus
                        />
                        <button
                          onClick={() => handleRenameSession(session.id)}
                          className="p-1.5 rounded-lg bg-[#4B5F9B] text-white hover:bg-[#3d4e80]"
                          title="Save title"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => setRenamingSessionId(null)}
                          className="p-1.5 rounded-lg bg-gray-100 text-gray-600 hover:bg-gray-200"
                          title="Cancel"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div
                          onClick={() => handleSelectSession(session)}
                          className="flex-1 cursor-pointer"
                        >
                          <div className="text-sm font-bold text-gray-900 group-hover:text-[#4B5F9B] transition-colors">
                            {session.title}
                          </div>
                          <div className="text-[11px] text-gray-500 mt-0.5">
                            {(session.messages || []).length} messages • Updated {session.updatedAt ? new Date(session.updatedAt).toLocaleDateString() : "Recently"}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => {
                              setRenamingSessionId(session.id);
                              setRenameTitleInput(session.title);
                            }}
                            className="p-2 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100"
                            title="Rename"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={(e) => handleDeleteSession(session.id, e)}
                            className="p-2 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50"
                            title="Delete"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleSelectSession(session)}
                            className="px-3 py-1.5 rounded-xl bg-[#ECF1F9] text-[#4B5F9B] font-semibold text-xs hover:bg-[#4B5F9B] hover:text-white transition-colors"
                          >
                            Open
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Hotel Details Modal */}
      <HotelDetailsModal
        hotel={selectedHotel}
        onClose={() => setSelectedHotel(null)}
      />
    </div>
  );
}
