"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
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
import { RequirementReviewPanel } from "@/components/RequirementReviewPanel";
import { RecommendationResultsView } from "@/components/RecommendationResultsView";
import { HotelComparisonModal } from "@/components/HotelComparisonModal";
import { FeedbackModal } from "@/components/FeedbackModal";
import { ProfileView } from "@/components/ProfileView";
import { EditProfileView } from "@/components/EditProfileView";
import { MyTripsView } from "@/components/MyTripsView";
import { SavedHotelsView } from "@/components/SavedHotelsView";
import { ReviewsWorkspace } from "@/components/ReviewsWorkspace";
import { ProductionToast } from "@/components/ProductionToast";
import { createClient } from "@/lib/supabase/client";
import {
  CACHE_KEYS,
  UUID_REGEX,
  getStoredSessionUserId,
  isValidUserUuid,
  purgeAllUserClientCaches,
  purgeOtherUserCaches,
  readUserScopedCache,
  writeUserScopedCache,
} from "@/lib/auth/client-cache";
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
  Scale,
  SlidersHorizontal,
  Loader2,
  ShieldAlert,
  Star,
} from "lucide-react";

export interface ChatMessage {
  id: string;
  sender: "user" | "assistant";
  text: string;
  timestamp: string;
  horizontalHotels?: HorizontalCardHotel[];
  potentialMatches?: HorizontalCardHotel[];
  phase6Output?: any;
  phase7Response?: any;
  responseType?: string;
  comparison?: any;
  noMatchDetails?: any;
  canonicalState?: any;
  parsedIntent?: any;
}

export interface ChatSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  updatedAt: string;
  canonicalState?: any;
}

function mapApiHotelsToHorizontal(hotels: any[]): HorizontalCardHotel[] {
  if (!Array.isArray(hotels)) return [];
  // Hotel card validation: Confirm the hotel exists in the database
  const validatedHotels = hotels.filter((hotel: any) => {
    return hotel && typeof hotel === 'object' && Boolean(hotel.id && hotel.name);
  });

  return validatedHotels.map((hotel: any) => {
    // 1. Confirm displayed fields belong to that hotel
    // Ratings: Never generate default ratings such as 4.7
    const ratingNum = hotel.rating !== undefined && hotel.rating !== null && !isNaN(Number(hotel.rating)) && Number(hotel.rating) > 0
      ? Number(hotel.rating)
      : null;

    // Review counts: Never invent review counts
    const rawReview = hotel.review_count !== undefined && hotel.review_count !== null ? Number(hotel.review_count) : null;
    const reviewCount = rawReview !== null && !isNaN(rawReview) && rawReview > 0 ? rawReview.toLocaleString() : undefined;

    // Prices: Never invent starting prices
    const priceNum = typeof hotel.starting_price === "number" && hotel.starting_price > 0 ? hotel.starting_price : null;

    // Match score: Never fabricate fallback match scores (e.g. || 80)
    const matchScore = typeof hotel.matchScore === "number" && !isNaN(hotel.matchScore) ? hotel.matchScore : undefined;
    let matchStatus: "matches" | "most" | "worth" = "matches";
    let matchLabel = "Verified Property";
    if (typeof matchScore === "number") {
      if (matchScore < 75) {
        matchStatus = "worth";
        matchLabel = "Worth considering";
      } else if (matchScore < 85) {
        matchStatus = "most";
        matchLabel = "Meets most needs";
      } else {
        matchStatus = "matches";
        matchLabel = "Matches your needs";
      }
    }

    const isSynthetic = Boolean(hotel.isSynthetic);

    // Amenities: Never assume a hotel has a pool, kitchen, laundry, or shuttle
    const rawShuttle = hotel.shuttle_transportation || "";
    const isLocalShuttle = /local attraction/i.test(rawShuttle);
    const amenitiesList = Array.isArray(hotel.amenities) && hotel.amenities.length > 0
      ? hotel.amenities.slice(0, 3).map((a: string) => {
          const str = String(a).trim();
          if (/theme park shuttle/i.test(str) && isLocalShuttle) {
            return { label: "Local Attraction Shuttle" };
          }
          return { label: str };
        })
      : [];

    // Image: Confirm image belongs to this hotel; never reuse another hotel's photo (e.g. loews.jpg)
    // Generic stock photo (1582719478250) or synthetic hotel records must not display generic stock images as hotel-specific photos
    let cleanImageUrl = "";
    if (
      typeof hotel.image_url === "string" &&
      hotel.image_url.trim().length > 0 &&
      !hotel.image_url.includes("loews.jpg") &&
      !isSynthetic &&
      !hotel.image_url.includes("1582719478250")
    ) {
      cleanImageUrl = hotel.image_url.trim();
    }

    // Proximity: Never generate unsupported proximity claims
    const proximityClaim = hotel.proximity || hotel.distance || undefined;

    // Source transparency: information source, last-verified date, and verification status
    // CRITICAL: Do not infer "Verified" solely from Active status. Require explicit verification record.
    const verifiedSource = isSynthetic
      ? "NOT VERIFIED — SYNTHETIC TEST DATA"
      : (hotel.official_source_url || "Database record");
    const verifiedDate = hotel.last_verified_at || "Not available in our database.";
    const verificationStatus = isSynthetic
      ? "NOT VERIFIED — SYNTHETIC TEST DATA"
      : (hotel.last_verified_at || hotel.verification_source || hotel.verified_by ? "Verified" : "Status Unknown");

    // Geographic Coordinates & Address (Database-backed only)
    const rawLat = hotel.latitude !== undefined && hotel.latitude !== null && hotel.latitude !== '' ? Number(hotel.latitude) : null;
    const latitude = rawLat !== null && !isNaN(rawLat) && rawLat >= -90 && rawLat <= 90 ? rawLat : null;

    const rawLng = hotel.longitude !== undefined && hotel.longitude !== null && hotel.longitude !== '' ? Number(hotel.longitude) : null;
    const longitude = rawLng !== null && !isNaN(rawLng) && rawLng >= -180 && rawLng <= 180 ? rawLng : null;

    const address = hotel.address ? String(hotel.address).trim() : null;

    return {
      id: hotel.id,
      name: hotel.name,
      location: hotel.location || hotel.destination || "Not available in our database.",
      address: address || undefined,
      latitude,
      longitude,
      proximity: proximityClaim,
      imageUrl: cleanImageUrl,
      matchStatus,
      matchLabel,
      rating: ratingNum,
      reviewCount,
      priceFormatted: priceNum ? `$${Math.round(priceNum)}` : undefined,
      pricePerNight: priceNum ? `$${Math.round(priceNum)}` : undefined,
      kidsClub: { ageRange: hotel.kids_club_age_range || "Not available in our database." },
      infantCare: {
        status: hotel.infant_care_status || "Not available in our database.",
      },
      connectingRooms: {
        status: hotel.connecting_rooms_status || "Not available in our database.",
      },
      verifiedSource,
      verifiedDate,
      verificationStatus,
      officialUrl: hotel.official_source_url || hotel.officialSourceUrl || hotel.website || undefined,
      description: Array.isArray(hotel.matchReasons) && hotel.matchReasons.length > 0
        ? hotel.matchReasons.join(". ")
        : undefined,
      amenitiesList,
      isSynthetic: Boolean(hotel.isSynthetic),
      roomSetup: hotel.room_setup,
      kitchenType: hotel.kitchen_type,
      laundryType: hotel.laundry_type,
      shuttleTransportation: hotel.shuttle_transportation,
      airportTransportation: hotel.airport_transportation,
      poolFeatures: hotel.pool_features,
      babyGear: hotel.baby_gear,
      evaluationDetail: hotel.evaluationDetail,
    };
  });
}

function getChatStorageKey(userId?: string): string | null {
  if (isValidUserUuid(userId)) {
    return `${CACHE_KEYS.CHAT_SESSIONS}_${userId}`;
  }
  return null;
}

function generateUUID(): string {
  if (typeof window !== "undefined" && window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function trackClientEvent(eventName: string, properties: Record<string, any> = {}) {
  try {
    fetch("/api/analytics/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        eventName,
        properties,
        platform: "web",
      }),
    }).catch(() => {});
  } catch {}
}

export default function HappyTravelerApp() {
  const supabase = createClient();

  // Navigation tabs: chats | profile | trips | saved | reviews | edit-profile
  const [currentTab, setCurrentTab] = useState<
    "chats" | "profile" | "trips" | "saved" | "reviews" | "edit-profile"
  >("chats");

  // History loading and error states
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [historyLoadError, setHistoryLoadError] = useState<string | null>(null);

  // Chat sessions state - lazy initialized strictly scoped to authenticated user UUID
  const [chatSessions, setChatSessions] = useState<ChatSession[]>(() => {
    const activeUserId = getStoredSessionUserId();
    if (isValidUserUuid(activeUserId)) {
      const cached = readUserScopedCache<ChatSession[]>(
        CACHE_KEYS.CHAT_SESSIONS,
        activeUserId
      );
      return Array.isArray(cached) ? cached : [];
    }
    return [];
  });

  const initialActiveSessionId = (() => {
    const activeUserId = getStoredSessionUserId();
    if (isValidUserUuid(activeUserId)) {
      return readUserScopedCache<string>(CACHE_KEYS.ACTIVE_SESSION_ID, activeUserId);
    }
    return null;
  })();

  const initialActiveSession = (() => {
    if (!initialActiveSessionId) return null;
    const activeUserId = getStoredSessionUserId();
    if (!isValidUserUuid(activeUserId)) return null;
    const cached = readUserScopedCache<ChatSession[]>(
      CACHE_KEYS.CHAT_SESSIONS,
      activeUserId
    );
    if (Array.isArray(cached)) {
      return cached.find((s) => s.id === initialActiveSessionId) || null;
    }
    return null;
  })();

  const initialAssistantWithContext = initialActiveSession
    ? [...(initialActiveSession.messages || [])].reverse().find(
        (m) => m.sender === "assistant" && (m.phase6Output || (m as any).canonicalState || (m as any).parsedIntent)
      )
    : null;

  const [activeSessionId, setActiveSessionId] = useState<string | null>(initialActiveSessionId);
  const activeSessionIdRef = useRef<string | null>(initialActiveSessionId);
  useEffect(() => {
    activeSessionIdRef.current = activeSessionId;
  }, [activeSessionId]);
  const [activeRecentChat, setActiveRecentChat] = useState<string>(initialActiveSession?.title || "");
  const [messages, setMessages] = useState<ChatMessage[]>(initialActiveSession?.messages || []);

  // View All Chats Modal & Renaming
  const [isViewAllChatsOpen, setIsViewAllChatsOpen] = useState(false);
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null);
  const [renameTitleInput, setRenameTitleInput] = useState("");

  // Input & UI States
  const [inputValue, setInputValue] = useState("");
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const isTypingRef = useRef(false);
  const [typingSessionId, setTypingSessionId] = useState<string | null>(null);
  const typingSessionIdRef = useRef<string | null>(null);
  const [selectedHotel, setSelectedHotel] = useState<HotelData | null>(null);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [profileVersion, setProfileVersion] = useState(0);
  const [isAccountSuspended, setIsAccountSuspended] = useState<boolean>(false);

  // Phase 8 & 9: Requirement Review, Comparison, Feedback & Intelligence States
  const [latestPhase6Output, setLatestPhase6Output] = useState<any | null>(
    initialAssistantWithContext?.phase6Output || null
  );
  const [latestCanonicalState, setLatestCanonicalState] = useState<any | null>(
    (initialAssistantWithContext as any)?.canonicalState || initialActiveSession?.canonicalState || null
  );
  const [latestParsedIntent, setLatestParsedIntent] = useState<any | null>(
    (initialAssistantWithContext as any)?.parsedIntent || null
  );
  const [isRequirementReviewOpen, setIsRequirementReviewOpen] = useState(false);
  const [comparedHotelIds, setComparedHotelIds] = useState<Set<string>>(new Set());
  const [isComparisonModalOpen, setIsComparisonModalOpen] = useState(false);
  const [feedbackHotel, setFeedbackHotel] = useState<HotelData | null>(null);
  const [savedHotels, setSavedHotels] = useState<any[]>(() => {
    const activeUserId = getStoredSessionUserId();
    const cached = readUserScopedCache<any[]>(
      CACHE_KEYS.SAVED_HOTELS,
      activeUserId
    );
    return Array.isArray(cached) ? cached : [];
  });

  const [familyMembers, setFamilyMembers] = useState<any[]>(() => {
    const activeUserId = getStoredSessionUserId();
    const cached = readUserScopedCache<any[]>(CACHE_KEYS.FAMILY_MEMBERS, activeUserId);
    return Array.isArray(cached) ? cached : [];
  });

  const [trips, setTrips] = useState<any[]>(() => {
    const activeUserId = getStoredSessionUserId();
    const cached = readUserScopedCache<any[]>(CACHE_KEYS.TRIPS, activeUserId);
    return Array.isArray(cached) ? cached : [];
  });

  const [userPreferences, setUserPreferences] = useState<any>(() => {
    const activeUserId = getStoredSessionUserId();
    const cached = readUserScopedCache<any>(CACHE_KEYS.USER_PREFERENCES, activeUserId);
    return cached || null;
  });

  // Authenticated user state initialized strictly from verified user-scoped cache (no shared fallback)
  const [currentUser, setCurrentUser] = useState<{
    id?: string;
    email?: string;
    fullName?: string;
    location?: string;
    travelStyle?: string;
    preferredDestinations?: string[];
  } | null>(() => {
    const activeUserId = getStoredSessionUserId();
    if (activeUserId && typeof window !== "undefined") {
      try {
        const parsed = readUserScopedCache<any>(
          CACHE_KEYS.USER_PROFILE,
          activeUserId
        );
        const storedSession = localStorage.getItem("happytraveler_session_user");
        const sessionUser = storedSession ? JSON.parse(storedSession) : null;
        if (parsed || sessionUser?.id === activeUserId) {
          return {
            id: activeUserId,
            email: parsed?.email || sessionUser?.email || "",
            fullName: parsed?.fullName || sessionUser?.fullName || "Traveler",
            location: parsed?.location || sessionUser?.location || "Not set",
            travelStyle: parsed?.travelStyle || "Family Focused",
            preferredDestinations: parsed?.preferredDestinations || sessionUser?.preferredDestinations || [],
          };
        }
      } catch (e) {}
    }
    return null;
  });

  const inputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);

  // Close account menu dropdown when clicking outside
  useEffect(() => {
    if (!isUserMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setIsUserMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isUserMenuOpen]);

  // Load chat history from Supabase with full error handling and retry support
  const reloadChatHistory = useCallback(async (userId?: string) => {
    const targetUserId = userId || currentUser?.id;
    if (!targetUserId || !UUID_REGEX.test(targetUserId)) return;

    setIsHistoryLoading(true);
    setHistoryLoadError(null);
    try {
      const { data: dbSessions, error: sessErr } = await supabase
        .from("chat_sessions")
        .select("id, user_id, title, canonical_state, created_at, updated_at, chat_messages(*)")
        .eq("user_id", targetUserId)
        .order("updated_at", { ascending: false });

      if (sessErr) {
        console.error("Failed to load chat history from Supabase:", sessErr);
        setHistoryLoadError("Unable to load saved conversations.");
      } else if (Array.isArray(dbSessions)) {
        const restoredSessions: ChatSession[] = dbSessions.map((s: any) => {
          const msgs: any[] = Array.isArray(s.chat_messages) ? s.chat_messages : [];
          msgs.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

          const mappedMessages: ChatMessage[] = msgs.map((m: any) => {
            const p = m.hotels_payload && typeof m.hotels_payload === "object" ? m.hotels_payload : {};
            return {
              id: m.id,
              sender: m.sender === "user" ? "user" : "assistant",
              text: m.content || "",
              timestamp: new Date(m.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
              horizontalHotels: Array.isArray(p.horizontalHotels) ? mapApiHotelsToHorizontal(p.horizontalHotels) : undefined,
              potentialMatches: Array.isArray(p.potentialMatches) ? mapApiHotelsToHorizontal(p.potentialMatches) : undefined,
              phase6Output: p.phase6Output || undefined,
              phase7Response: p.phase7Response || undefined,
              responseType: p.responseType || undefined,
              comparison: p.comparison || undefined,
              noMatchDetails: p.noMatchDetails || undefined,
              canonicalState: p.canonicalState || undefined,
              parsedIntent: p.parsedIntent || undefined,
            };
          });

          return {
            id: s.id,
            title: s.title || "Family Trip Discussion",
            updatedAt: s.updated_at || s.created_at,
            messages: mappedMessages,
            canonicalState: s.canonical_state || undefined,
          };
        });

        setChatSessions(restoredSessions);
        writeUserScopedCache(CACHE_KEYS.CHAT_SESSIONS, targetUserId, restoredSessions);

        // ONLY update active conversation if the user currently has an explicit active session open
        // NEVER auto-select or force-open an old conversation when in clean new chat state (activeSessionId is null)
        const savedActiveId = readUserScopedCache<string>(CACHE_KEYS.ACTIVE_SESSION_ID, targetUserId);
        const currentActiveId = activeSessionIdRef.current || savedActiveId;
        if (currentActiveId && restoredSessions.length > 0) {
          const targetSession = restoredSessions.find((s) => s.id === currentActiveId);
          if (targetSession) {
            setActiveSessionId(targetSession.id);
            activeSessionIdRef.current = targetSession.id;
            setActiveRecentChat(targetSession.title);
            // CRITICAL: Never overwrite in-flight messages while user message or AI response is generating
            if (!isTypingRef.current || typingSessionIdRef.current !== targetSession.id) {
              setMessages(targetSession.messages);
            }

            const lastAssistantWithContext = [...targetSession.messages].reverse().find(
              (m) => m.sender === "assistant" && (m.phase6Output || (m as any).canonicalState || (m as any).parsedIntent)
            );
            if (lastAssistantWithContext) {
              if (lastAssistantWithContext.phase6Output) {
                setLatestPhase6Output(lastAssistantWithContext.phase6Output);
              }
              if ((lastAssistantWithContext as any).canonicalState || targetSession.canonicalState) {
                setLatestCanonicalState((lastAssistantWithContext as any).canonicalState || targetSession.canonicalState);
              }
              if ((lastAssistantWithContext as any).parsedIntent) {
                setLatestParsedIntent((lastAssistantWithContext as any).parsedIntent);
              }
            } else if (targetSession.canonicalState) {
              setLatestCanonicalState(targetSession.canonicalState);
            }
          }
        }
      }
    } catch (err) {
      console.error("Error loading chat history:", err);
      setHistoryLoadError("Unable to load saved conversations.");
    } finally {
      setIsHistoryLoading(false);
    }
  }, [supabase, currentUser?.id]);

  // Fast session revalidation in background without blocking initial paint
  useEffect(() => {
    let isMounted = true;
    async function loadAuth() {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const user = session?.user;
        if (user && isValidUserUuid(user.id) && isMounted) {
          purgeOtherUserCaches(user.id);
          const authHeaders: Record<string, string> = {
            ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
          };

          const [profileApiRes, profileRes, savedRes, tripsRes, prefsRes, famRes] = await Promise.allSettled([
            fetch("/api/user/profile", { headers: authHeaders }).then((r) => r.json()),
            supabase.from("profiles").select("full_name, email, location, travel_style").eq("id", user.id).single(),
            fetch("/api/user/saved-hotels", { headers: authHeaders }).then((r) => r.json()),
            fetch("/api/user/trips", { headers: authHeaders }).then((r) => r.json()),
            fetch("/api/user/preferences", { headers: authHeaders }).then((r) => r.json()),
            fetch("/api/user/family-members", { headers: authHeaders }).then((r) => r.json()),
          ]);

          if (!isMounted) return;

          const pApi = (profileApiRes.status === "fulfilled" && profileApiRes.value?.success) ? profileApiRes.value.profile : null;
          const isSuspended = Boolean(
            (profileApiRes.status === "fulfilled" && (profileApiRes.value?.isSuspended || profileApiRes.value?.accountStatus === 'SUSPENDED')) ||
            pApi?.isSuspended ||
            pApi?.accountStatus === 'SUSPENDED'
          );
          setIsAccountSuspended(isSuspended);
          const profile = profileRes.status === "fulfilled" ? profileRes.value.data : null;

          const location =
            (pApi?.location && pApi.location !== "Not set")
              ? pApi.location
              : (profile?.location && profile.location !== "Not set")
                ? profile.location
                : (user.user_metadata?.location && user.user_metadata.location !== "Not set")
                  ? user.user_metadata.location
                  : (profile?.location || "Not set");

          const preferredDestinations =
            (Array.isArray(pApi?.preferredDestinations) && pApi.preferredDestinations.length > 0)
              ? pApi.preferredDestinations
              : (Array.isArray(user.user_metadata?.preferredDestinations) && user.user_metadata.preferredDestinations.length > 0)
                ? user.user_metadata.preferredDestinations
                : [];

          const nextUser = {
            id: user.id,
            email: user.email || pApi?.email || profile?.email || "",
            fullName: pApi?.fullName || profile?.full_name || user.user_metadata?.full_name || "Traveler",
            location,
            travelStyle: pApi?.travelStyle || profile?.travel_style || user.user_metadata?.travelStyle || "Family Focused",
            preferredDestinations,
            accountStatus: pApi?.accountStatus || "ACTIVE",
          };
          setCurrentUser(nextUser);
          writeUserScopedCache(CACHE_KEYS.USER_PROFILE, user.id, nextUser);

          if (savedRes.status === "fulfilled" && savedRes.value?.success && Array.isArray(savedRes.value.savedHotels)) {
            const mappedSavedHotels = savedRes.value.savedHotels.map((item: any) => {
              const hotel = item.hotels || {};
              return {
                ...hotel,
                id: item.hotel_id || hotel.id,
                name: hotel.name || "Hotel Record",
                location: hotel.location || hotel.destination || "",
                imageUrl: hotel.image_url || "",
                notes: item.notes || "",
              };
            });
            setSavedHotels(mappedSavedHotels);
            writeUserScopedCache(CACHE_KEYS.SAVED_HOTELS, user.id, mappedSavedHotels);
          }

          if (tripsRes.status === "fulfilled" && tripsRes.value?.success && Array.isArray(tripsRes.value.trips)) {
            setTrips(tripsRes.value.trips);
            writeUserScopedCache(CACHE_KEYS.TRIPS, user.id, tripsRes.value.trips);
          }

          if (prefsRes.status === "fulfilled" && prefsRes.value?.success && prefsRes.value.explicitPreferences) {
            setUserPreferences(prefsRes.value.explicitPreferences);
            writeUserScopedCache(CACHE_KEYS.USER_PREFERENCES, user.id, prefsRes.value.explicitPreferences);
          }

          if (famRes.status === "fulfilled" && famRes.value?.success && Array.isArray(famRes.value.familyMembers)) {
            setFamilyMembers(famRes.value.familyMembers);
            writeUserScopedCache(CACHE_KEYS.FAMILY_MEMBERS, user.id, famRes.value.familyMembers);
          }

          // Hydrate persistent conversations from Supabase
          await reloadChatHistory(user.id);
        } else if (isMounted) {
          const storedSessionUserId = getStoredSessionUserId();
          if (storedSessionUserId && isValidUserUuid(storedSessionUserId)) {
            purgeOtherUserCaches(storedSessionUserId);
            const cachedUser = readUserScopedCache<any>(CACHE_KEYS.USER_PROFILE, storedSessionUserId);
            if (cachedUser) {
              setCurrentUser({
                id: storedSessionUserId,
                email: cachedUser.email || "",
                fullName: cachedUser.fullName || "Traveler",
                location: cachedUser.location || "Not set",
                travelStyle: cachedUser.travelStyle || "Family Focused",
              });
            }
            const cachedChats = readUserScopedCache<ChatSession[]>(CACHE_KEYS.CHAT_SESSIONS, storedSessionUserId);
            if (Array.isArray(cachedChats)) {
              setChatSessions(cachedChats);
            }
          } else {
            setCurrentUser(null);
            setSavedHotels([]);
            setTrips([]);
            setFamilyMembers([]);
            setUserPreferences(null);
            setChatSessions([]);
            // Guest mode completely removed - redirect unauthenticated users to /login
            window.location.href = "/login";
            return;
          }
        }
      } catch (err) {
        console.warn("Background auth revalidation note:", err);
      }
    }
    loadAuth();

    // Listen to real-time authentication events (login, logout, account switch)
    const { data: authListener } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === "SIGNED_OUT" && isMounted) {
        purgeAllUserClientCaches();
        setCurrentUser(null);
        setIsAccountSuspended(false);
        setSavedHotels([]);
        setTrips([]);
        setFamilyMembers([]);
        setUserPreferences(null);
        setChatSessions([]);
        setMessages([]);
        setActiveSessionId(null);
        activeSessionIdRef.current = null;
        return;
      }
      if ((event === "SIGNED_IN" || event === "USER_UPDATED") && session?.user && isMounted) {
        if (isValidUserUuid(session.user.id)) {
          purgeOtherUserCaches(session.user.id);
          localStorage.setItem(
            "happytraveler_session_user",
            JSON.stringify({
              id: session.user.id,
              email: session.user.email || "",
              fullName: session.user.user_metadata?.full_name || "Traveler",
            })
          );
          reloadChatHistory(session.user.id);
        }
        setProfileVersion((v) => v + 1);
      }
    });

    return () => {
      isMounted = false;
      authListener?.subscription?.unsubscribe();
    };
  }, [profileVersion, reloadChatHistory, supabase]);

  // Re-sync saved hotels strictly from authenticated user's scoped cache when switching tabs
  useEffect(() => {
    if (!isValidUserUuid(currentUser?.id)) {
      return;
    }
    const cached = readUserScopedCache<any[]>(CACHE_KEYS.SAVED_HOTELS, currentUser.id);
    if (Array.isArray(cached)) {
      setSavedHotels(cached);
    }
  }, [currentTab, currentUser?.id]);

  // Save sessions to user-scoped localStorage whenever updated
  const persistSessions = (updated: ChatSession[], userId?: string) => {
    setChatSessions(updated);
    const key = getChatStorageKey(userId || currentUser?.id);
    if (key) {
      try {
        localStorage.setItem(key, JSON.stringify(updated));
      } catch (e) {
        console.warn("Failed to persist sessions", e);
      }
    }
  };

  // Sign out user and purge ALL client caches & in-memory state to prevent cross-user leakage
  const handleSignOut = async () => {
    setIsUserMenuOpen(false);
    try {
      await supabase.auth.signOut();
    } catch (e) {
      console.warn("Sign out error", e);
    }

    // 1. Purge all user-scoped & auth caches from localStorage and sessionStorage
    purgeAllUserClientCaches();

    // 2. Clear all in-memory React state to guarantee zero leakage
    setCurrentUser(null);
    setIsAccountSuspended(false);
    setChatSessions([]);
    setMessages([]);
    setActiveSessionId(null);
    activeSessionIdRef.current = null;
    setActiveRecentChat("");
    setSelectedHotel(null);
    setLatestPhase6Output(null);
    setLatestCanonicalState(null);
    setLatestParsedIntent(null);
    setComparedHotelIds(new Set());
    setIsComparisonModalOpen(false);
    setFeedbackHotel(null);
    setIsRequirementReviewOpen(false);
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
    { id: "reviews", label: "Reviews", icon: Star },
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

  const handleToggleSaveHotel = async (hotel: any) => {
    if (isAccountSuspended) {
      showToast("This account is suspended. Please connect to support.");
      return;
    }
    if (!isValidUserUuid(currentUser?.id)) {
      showToast("Please sign in again before changing saved hotels.");
      return;
    }

    const isAlreadySaved = savedHotels.some((item) => item.id === hotel.id);
    try {
      if (isAlreadySaved) {
        const response = await fetch(`/api/user/saved-hotels?hotelId=${encodeURIComponent(hotel.id)}`, {
          method: "DELETE",
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.success) {
          showToast(result?.error || "Could not remove this hotel. Please try again.");
          return;
        }

        const updated = savedHotels.filter((item) => item.id !== hotel.id);
        setSavedHotels(updated);
        writeUserScopedCache(CACHE_KEYS.SAVED_HOTELS, currentUser.id, updated);
        showToast(`Removed ${hotel.name} from your Saved Hotels!`);
        trackClientEvent("HOTEL_REMOVED_FROM_SHORTLIST", { hotelId: hotel.id, hotelName: hotel.name });
        return;
      }

      const response = await fetch("/api/user/saved-hotels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          hotelId: hotel.id,
          notes: "Saved from chat: " + hotel.name,
          hotelData: hotel,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) {
        showToast(result?.error || "Could not save this hotel. Please try again.");
        return;
      }

      const savedItem = {
        ...hotel,
        id: result.saved?.hotel_id || hotel.id,
        tripTag: hotel.location?.toLowerCase().includes("miami") ? "miami" : "orlando",
        notes: result.saved?.notes || `Saved from chat: ${hotel.name}`,
      };
      const updated = [savedItem, ...savedHotels.filter((item) => item.id !== hotel.id)];
      setSavedHotels(updated);
      writeUserScopedCache(CACHE_KEYS.SAVED_HOTELS, currentUser.id, updated);
      showToast(`Saved ${hotel.name} to your Saved Hotels!`);
      trackClientEvent("HOTEL_SAVED", { hotelId: hotel.id, hotelName: hotel.name });
    } catch (e) {
      console.warn("Saved hotel persistence error:", e);
      showToast("Could not update saved hotels. Please try again.");
    }
  };

  const toggleCompareHotel = (hotelId: string) => {
    setComparedHotelIds((prev) => {
      const next = new Set(prev);
      if (next.has(hotelId)) {
        next.delete(hotelId);
      } else {
        if (next.size >= 4) {
          showToast("You can compare up to 4 hotels at a time.");
          return next;
        }
        next.add(hotelId);
      }
      return next;
    });
  };

  const comparedHotelsList = React.useMemo(() => {
    const list: any[] = [];
    for (const msg of messages) {
      if (msg.horizontalHotels) {
        for (const h of msg.horizontalHotels) {
          if (comparedHotelIds.has(h.id) && !list.some((existing) => existing.id === h.id)) {
            list.push(h);
          }
        }
      }
    }
    for (const h of savedHotels) {
      if (comparedHotelIds.has(h.id) && !list.some((existing) => existing.id === h.id)) {
        list.push(h);
      }
    }
    return list;
  }, [messages, savedHotels, comparedHotelIds]);

  // Start fresh clean chat
  const handleNewChat = () => {
    if (isAccountSuspended) {
      showToast("This account is suspended. Please connect to support.");
      return;
    }
    setCurrentTab("chats");
    setActiveSessionId(null);
    activeSessionIdRef.current = null;
    setActiveRecentChat("");
    setMessages([]);
    setInputValue("");
    setSelectedHotel(null);
    setLatestPhase6Output(null);
    setLatestCanonicalState(null);
    setLatestParsedIntent(null);
    setComparedHotelIds(new Set());
    setIsComparisonModalOpen(false);
    setFeedbackHotel(null);
    setIsRequirementReviewOpen(false);
    setIsSidebarOpen(false);
    setIsViewAllChatsOpen(false);
    if (isValidUserUuid(currentUser?.id)) {
      writeUserScopedCache(CACHE_KEYS.ACTIVE_SESSION_ID, currentUser.id, null);
    }
    showToast("Started a new chat!");
    setTimeout(() => inputRef.current?.focus(), 100);
  };

  // Open existing chat session
  const handleSelectSession = (session: ChatSession) => {
    if (!session) return;
    setCurrentTab("chats");
    setActiveSessionId(session.id);
    activeSessionIdRef.current = session.id;
    setActiveRecentChat(session.title || "Chat");
    setMessages(Array.isArray(session.messages) ? session.messages.filter(Boolean) : []);
    setSelectedHotel(null);
    setComparedHotelIds(new Set());
    setIsComparisonModalOpen(false);
    setFeedbackHotel(null);
    setIsRequirementReviewOpen(false);
    setIsSidebarOpen(false);
    setIsViewAllChatsOpen(false);

    if (isValidUserUuid(currentUser?.id)) {
      writeUserScopedCache(CACHE_KEYS.ACTIVE_SESSION_ID, currentUser.id, session.id);
    }

    // Restore travel context from last assistant message or session canonical state
    const lastAssistantWithContext = [...(session.messages || [])].reverse().find(
      (m) => m.sender === "assistant" && (m.phase6Output || (m as any).canonicalState || (m as any).parsedIntent)
    );
    if (lastAssistantWithContext) {
      setLatestPhase6Output(lastAssistantWithContext.phase6Output || null);
      setLatestCanonicalState((lastAssistantWithContext as any).canonicalState || session.canonicalState || null);
      setLatestParsedIntent((lastAssistantWithContext as any).parsedIntent || null);
    } else if (session.canonicalState) {
      setLatestCanonicalState(session.canonicalState);
      setLatestPhase6Output(null);
      setLatestParsedIntent(null);
    } else {
      setLatestPhase6Output(null);
      setLatestCanonicalState(null);
      setLatestParsedIntent(null);
    }
  };

  // Rename existing chat session
  const handleRenameSession = (sessionId: string) => {
    if (!renameTitleInput.trim()) return;
    const newTitle = renameTitleInput.trim();
    const updated = chatSessions.map((s) =>
      s.id === sessionId ? { ...s, title: newTitle, updatedAt: new Date().toISOString() } : s
    );
    persistSessions(updated, currentUser?.id);
    if (activeSessionId === sessionId) {
      setActiveRecentChat(newTitle);
    }

    if (currentUser?.id && UUID_REGEX.test(currentUser.id)) {
      supabase
        .from("chat_sessions")
        .update({
          title: newTitle,
          updated_at: new Date().toISOString(),
        })
        .eq("id", sessionId)
        .eq("user_id", currentUser.id)
        .then(({ error }) => {
          if (error) console.warn("Failed to rename session in Supabase:", error);
        });
    }

    setRenamingSessionId(null);
    setRenameTitleInput("");
    showToast("Chat renamed successfully.");
  };

  // Delete chat session
  const handleDeleteSession = (sessionId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const updated = chatSessions.filter((s) => s.id !== sessionId);
    persistSessions(updated, currentUser?.id);
    if (activeSessionIdRef.current === sessionId || activeSessionId === sessionId) {
      handleNewChat();
    }

    if (currentUser?.id && UUID_REGEX.test(currentUser.id)) {
      supabase
        .from("chat_sessions")
        .delete()
        .eq("id", sessionId)
        .eq("user_id", currentUser.id)
        .then(({ error }) => {
          if (error) console.warn("Failed to delete session in Supabase:", error);
        });
    }

    showToast("Chat deleted.");
  };

  // Send message to LIVE AI engine via /api/chat
  const handleSendMessage = async (customText?: string) => {
    if (isAccountSuspended) {
      showToast("This account is suspended. Please connect to support.");
      return;
    }
    const text = (customText || inputValue).trim();
    if (!text || (isTyping && typingSessionId === activeSessionId)) return;

    if (currentTab !== "chats") {
      setCurrentTab("chats");
    }

    const userMsgId = generateUUID();
    const assistantMsgId = generateUUID();
    const idempotencyKey = generateUUID();

    const userMsg: ChatMessage = {
      id: userMsgId,
      sender: "user",
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    setInputValue("");

    // Determine session ID and title
    let currentSessionId = activeSessionIdRef.current || activeSessionId;
    let currentSessionTitle = activeRecentChat;

    if (!currentSessionId || !UUID_REGEX.test(currentSessionId)) {
      currentSessionId = generateUUID();
      currentSessionTitle = text.slice(0, 36) + (text.length > 36 ? "..." : "");
      setActiveSessionId(currentSessionId);
      activeSessionIdRef.current = currentSessionId;
      setActiveRecentChat(currentSessionTitle);
    }

    if (isValidUserUuid(currentUser?.id)) {
      writeUserScopedCache(CACHE_KEYS.ACTIVE_SESSION_ID, currentUser.id, currentSessionId);
    }

    setTypingSessionId(currentSessionId);
    typingSessionIdRef.current = currentSessionId;
    setIsTyping(true);
    isTypingRef.current = true;
    trackClientEvent("TRAVEL_SEARCH_STARTED", { messageLength: text.length });

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          sessionId: currentSessionId,
          sessionTitle: currentSessionTitle,
          idempotencyKey,
          userMessageId: userMsgId,
          assistantMessageId: assistantMsgId,
          canonicalState: latestCanonicalState,
          conversationHistory: messages.map((m) => ({
            role: m.sender === "user" ? "user" : "assistant",
            content: m.text,
          })),
          homeLocation: currentUser?.location && currentUser.location !== "Not set" && currentUser.location !== "Global" ? currentUser.location : undefined,
          travelStyle: currentUser?.travelStyle,
          familyMembers: familyMembers.length > 0 ? familyMembers : undefined,
          userPreferences: userPreferences
            ? {
                ...userPreferences,
                preferredDestinations: userPreferences.preferredDestinations || currentUser?.preferredDestinations,
              }
            : (currentUser?.preferredDestinations && currentUser.preferredDestinations.length > 0
                ? { preferredDestinations: currentUser.preferredDestinations }
                : undefined),
          savedHotels: savedHotels.map((h) => ({ id: h.id, name: h.name, location: h.location })),
          upcomingTrips: trips.filter((t: any) => t.status === "Planned" || t.status === "PLANNING").map((t: any) => ({
            destination: t.destination,
            dates: t.dates || `${t.startDate || ''} - ${t.endDate || ''}`,
            travelers: t.travelers || t.travelersSummary,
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
          if (data.isSuspended) {
            setIsAccountSuspended(true);
          }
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

      const effectiveAssistantMsgId = data.assistantMessageId || assistantMsgId;
      const assistantMsg: ChatMessage = {
        id: effectiveAssistantMsgId,
        sender: "assistant",
        text: replyText.replace(/\*\*/g, ""),
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        horizontalHotels,
        phase6Output: data.data?.phase6Output,
        phase7Response: data.data?.phase7Response,
        responseType: data.data?.responseType || (horizontalHotels && horizontalHotels.length > 0 ? 'HOTEL_SEARCH_RESULTS' : 'GENERAL_MESSAGE'),
        comparison: data.data?.comparison,
        noMatchDetails: data.data?.noMatchDetails,
        potentialMatches: mapApiHotelsToHorizontal(data.data?.potentialMatches || []),
        canonicalState: data.data?.canonicalState,
        parsedIntent: data.data?.parsedIntent,
      } as any;

      const finalMessages = [...newMessages, assistantMsg];

      // ONLY update the active visible messages and requirement review state if user is STILL viewing THIS session
      if (activeSessionIdRef.current === currentSessionId) {
        setMessages(finalMessages);
        if (data.data?.phase6Output) {
          setLatestPhase6Output(data.data.phase6Output);
        }
        if (data.data?.canonicalState) {
          setLatestCanonicalState(data.data.canonicalState);
        }
        if (data.data?.parsedIntent) {
          setLatestParsedIntent(data.data.parsedIntent);
        }
      }

      // Persist session locally with canonicalState
      const existingIndex = chatSessions.findIndex((s) => s.id === currentSessionId);
      let updatedSessions: ChatSession[];
      if (existingIndex >= 0) {
        updatedSessions = [...chatSessions];
        updatedSessions[existingIndex] = {
          ...updatedSessions[existingIndex],
          title: currentSessionTitle || updatedSessions[existingIndex].title,
          messages: finalMessages,
          updatedAt: new Date().toISOString(),
          canonicalState: data.data?.canonicalState || updatedSessions[existingIndex].canonicalState,
        };
      } else {
        const newSession: ChatSession = {
          id: currentSessionId,
          title: currentSessionTitle || "New Conversation",
          messages: finalMessages,
          updatedAt: new Date().toISOString(),
          canonicalState: data.data?.canonicalState,
        };
        updatedSessions = [newSession, ...chatSessions];
      }
      updatedSessions.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      persistSessions(updatedSessions, currentUser?.id);
      // Note: Server-side API (/api/chat) atomically persists turn, messages, and idempotency record.
    } catch (err) {
      console.error("Chat error:", err);
      const errorMsg: ChatMessage = {
        id: generateUUID(),
        sender: "assistant",
        text: "Unable to reach the assistant server right now. Please ensure your connection is active and try again.",
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };
      if (activeSessionIdRef.current === currentSessionId) {
        setMessages([...newMessages, errorMsg]);
      }
    } finally {
      if (typingSessionIdRef.current === currentSessionId) {
        setTypingSessionId(null);
        typingSessionIdRef.current = null;
        isTypingRef.current = false;
        setIsTyping(false);
      }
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
            className="mt-6 flex w-full items-center gap-2.5 rounded-2xl border border-[#d4deec] bg-white px-4 py-2.5 text-sm font-medium text-[#4B5F9B] shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-all hover:bg-[#F5F3EF] active:scale-[0.99] focus:outline-none focus:ring-2 focus:ring-[#4B5F9B]/40 focus:ring-offset-1"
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
                    if (isAccountSuspended && item.id !== "chats") {
                      showToast("This account is suspended. Please connect to support.");
                      return;
                    }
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
              {isHistoryLoading ? (
                <div className="flex items-center gap-2 px-2.5 py-3 text-xs text-[#4B5F9B]/70">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#4B5F9B]" />
                  <span>Loading conversations...</span>
                </div>
              ) : historyLoadError ? (
                <div className="px-2.5 py-2 text-xs text-amber-700 bg-amber-50 rounded-xl flex items-center justify-between">
                  <span className="truncate">{historyLoadError}</span>
                  <button
                    onClick={() => reloadChatHistory(currentUser?.id)}
                    className="ml-2 underline font-semibold shrink-0 hover:text-amber-900"
                  >
                    Retry
                  </button>
                </div>
              ) : chatSessions.length === 0 ? (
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
        <header className="relative z-30 flex items-center justify-between px-6 sm:px-8 pt-4 pb-2.5 shrink-0 bg-[#ECF1F9]/90 backdrop-blur-md border-b border-[#d4deec]">
          <button
            onClick={() => setIsSidebarOpen(true)}
            className="lg:hidden p-2 text-[#4B5F9B] hover:bg-[#F5F3EF] rounded-xl transition-colors"
            aria-label="Open sidebar"
          >
            <Menu className="w-6 h-6" />
          </button>

          <div className="hidden lg:block" />

          {/* Right Header: Notification Bell & User Avatar Dropdown */}
          <div className="flex items-center gap-3 sm:gap-4">
            {(latestPhase6Output || latestCanonicalState || latestParsedIntent) && (
              <button
                onClick={() => setIsRequirementReviewOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#4B5F9B]/10 hover:bg-[#4B5F9B]/20 text-[#4B5F9B] text-xs font-semibold transition-colors border border-[#4B5F9B]/20"
                aria-label="Review extracted travel requirements"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Review Requirements</span>
              </button>
            )}

            <button
              onClick={() => showToast("Notifications: You have no unread alerts.")}
              className="p-2 rounded-full text-[#4B5F9B] hover:bg-[#F5F3EF] transition-colors relative"
              aria-label="Notifications"
            >
              <Bell className="w-5 h-5 stroke-[1.9]" />
            </button>

            {/* User Avatar & Dropdown */}
            <div ref={userMenuRef} className="relative">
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
                  <div className="px-3 py-2 border-b border-gray-100 flex items-center justify-between">
                    <div className="min-w-0 pr-1">
                      <div className="font-bold text-gray-900 truncate">
                        {currentUser?.fullName || "Traveler"}
                      </div>
                      <div className="text-[11px] text-gray-500 truncate">
                        {currentUser?.email || "Not signed in"}
                      </div>
                    </div>
                    {isAccountSuspended && (
                      <span className="shrink-0 ml-1 px-1.5 py-0.5 text-[10px] font-bold rounded-md bg-amber-100 text-amber-800 border border-amber-300">
                        Suspended
                      </span>
                    )}
                  </div>

                  <div className="py-1 space-y-0.5">
                    <button
                      onClick={() => {
                        if (isAccountSuspended) {
                          showToast("This account is suspended. Please connect to support.");
                          setIsUserMenuOpen(false);
                          return;
                        }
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
                        if (isAccountSuspended) {
                          showToast("This account is suspended. Please connect to support.");
                          setIsUserMenuOpen(false);
                          return;
                        }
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
                        if (isAccountSuspended) {
                          showToast("This account is suspended. Please connect to support.");
                          setIsUserMenuOpen(false);
                          return;
                        }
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
                    <button
                      onClick={handleSignOut}
                      className="group w-full text-left px-3 py-2 rounded-xl text-rose-600 hover:bg-rose-500 hover:text-white flex items-center gap-2 font-medium transition-colors cursor-pointer"
                    >
                      <User className="w-4 h-4 text-rose-500 group-hover:text-white" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Dynamic Content Views */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-8 pb-4">
          {isAccountSuspended ? (
            <div className="min-h-[calc(100vh-210px)] flex flex-col items-center justify-center p-6 text-center">
              <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 mb-4 shadow-sm">
                <ShieldAlert className="w-8 h-8 stroke-[2.2]" />
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold text-gray-900 tracking-tight">
                Account Suspended
              </h2>
              <p className="mt-3 text-sm sm:text-base text-gray-600 max-w-md leading-relaxed">
                This account is suspended. Please connect to support to resolve this issue and restore your access.
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <a
                  href="mailto:support@happytraveler.com?subject=Account%20Suspension%20Inquiry"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#4B5F9B] hover:bg-[#3d4e80] text-white text-sm font-semibold shadow-sm transition-all"
                >
                  <span>Connect to Support</span>
                </a>
                <button
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-gray-300 hover:bg-gray-100 text-gray-700 text-sm font-semibold transition-all cursor-pointer"
                >
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          ) : currentTab === "chats" ? (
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
                          {(() => {
                            if (typeof msg.text !== "string") return msg.text;
                            let text = msg.text.replace(/\*\*/g, "");
                            const hasCards = (msg.horizontalHotels && msg.horizontalHotels.length > 0) || (msg.potentialMatches && msg.potentialMatches.length > 0);
                            if (hasCards && text.includes("Potential candidates in our catalog with incomplete records or failed requirements:")) {
                              const marker = "Potential candidates in our catalog with incomplete records or failed requirements:";
                              const prefix = text.split(marker)[0].trim();
                              return `${prefix}\n\nHere are candidate properties in our catalog for your family to review as cards below:`;
                            }
                            return text;
                          })()}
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

                    {/* Dynamic Hotel Cards from Decision Engine (Phase 8 Results View) */}
                    {msg.responseType !== "HOTEL_COMPARISON" &&
                      ((msg.horizontalHotels && msg.horizontalHotels.length > 0) ||
                        (msg.potentialMatches && msg.potentialMatches.length > 0) ||
                        msg.phase7Response?.status === "NO_ELIGIBLE_MATCHES" ||
                        msg.responseType === "NO_MATCH" ||
                        msg.responseType === "SEARCH" ||
                        msg.responseType === "HOTEL_SEARCH" ||
                        msg.responseType === "NEEDS_VERIFICATION") && (
                      <div className="sm:pl-12 w-full pt-1">
                        <RecommendationResultsView
                          status={
                            (msg.horizontalHotels && msg.horizontalHotels.length > 0)
                              ? (msg.phase7Response?.status || "MATCHES_FOUND")
                              : (msg.potentialMatches && msg.potentialMatches.length > 0)
                              ? "POTENTIAL_MATCHES_REQUIRE_VERIFICATION"
                              : "NO_ELIGIBLE_MATCHES"
                          }
                          hotels={msg.horizontalHotels || []}
                          potentialMatches={
                            (msg.potentialMatches && msg.potentialMatches.length > 0)
                              ? msg.potentialMatches
                              : (msg.phase7Response?.potentialMatches || [])
                          }
                          statusReason={
                            msg.phase7Response?.reason ||
                            (msg.noMatchDetails?.unmetRequirements && msg.noMatchDetails.unmetRequirements.length > 0
                              ? `None of our verified properties in ${msg.noMatchDetails.searchedDestination} satisfy 100% of your mandatory requirements (${msg.noMatchDetails.unmetRequirements.join(", ")}).`
                              : undefined)
                          }
                          savedHotelIds={new Set(savedHotels.map((h) => h.id))}
                          comparedHotelIds={comparedHotelIds}
                          onToggleSave={(id) => {
                            const found =
                              msg.horizontalHotels?.find((h) => h.id === id) ||
                              msg.potentialMatches?.find((h) => h.id === id) ||
                              savedHotels.find((h) => h.id === id);
                            if (found) handleToggleSaveHotel(found);
                          }}
                          onToggleCompare={toggleCompareHotel}
                          onViewDetails={(selected) => setSelectedHotel(selected)}
                          onReportIssue={(hotel) => setFeedbackHotel(hotel)}
                          onOpenRequirementReview={() => setIsRequirementReviewOpen(true)}
                        />
                      </div>
                    )}

                    {/* Dedicated Structured Hotel Comparison Matrix View */}
                    {msg.comparison && Array.isArray(msg.comparison.comparedHotels) && msg.comparison.comparedHotels.length > 0 && (
                      <div className="sm:pl-12 w-full pt-2">
                        <div className="bg-white border border-[#d4deec] rounded-2xl shadow-sm overflow-hidden">
                          <div className="px-4 py-3 bg-[#ECF1F9] border-b border-[#d4deec] flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <Scale className="w-4 h-4 text-[#4B5F9B]" />
                              <h4 className="text-xs font-bold text-[#1B2544] uppercase tracking-wider">
                                Direct Verified Property Comparison
                              </h4>
                            </div>
                            <span className="text-[11px] text-[#4B5F9B] font-semibold">
                              {msg.comparison.comparedHotels.length} Properties Compared
                            </span>
                          </div>

                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse">
                              <thead>
                                <tr className="border-b border-gray-100 bg-gray-50/50">
                                  <th className="p-3 font-semibold text-[#4B5F9B] w-1/4">Verified Attribute</th>
                                  {msg.comparison.comparedHotels.map((h: any) => (
                                    <th key={h.id} className="p-3 font-bold text-[#1B2544]">
                                      <div>{h.name}</div>
                                      <div className="text-[11px] font-normal text-[#4B5F9B]">
                                        {h.starting_price ? `$${h.starting_price}/night` : "Price not available"}
                                        {h.rating ? ` • ★ ${h.rating}` : ""}
                                      </div>
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-gray-100">
                                {Array.isArray(msg.comparison.matrix) &&
                                  msg.comparison.matrix.map((row: any, rIdx: number) => (
                                    <tr key={rIdx} className="hover:bg-slate-50/50 transition-colors">
                                      <td className="p-3 font-medium text-gray-600 bg-gray-50/30">
                                        {row.label}
                                      </td>
                                      {msg.comparison.comparedHotels.map((h: any) => (
                                        <td key={h.id} className="p-3 text-gray-800">
                                          {row.values[h.id] || "Not available in our database"}
                                        </td>
                                      ))}
                                    </tr>
                                  ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                ))}

                {isTyping && typingSessionId === activeSessionId && (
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
              onSave={(updatedProfile: any) => {
                if (updatedProfile?.fullName) {
                  setCurrentUser((prev: any) => ({
                    ...(prev || {}),
                    fullName: updatedProfile.fullName,
                    email: updatedProfile.email || prev?.email,
                    location: updatedProfile.location || prev?.location,
                    travelStyle: updatedProfile.travelStyle || prev?.travelStyle,
                    preferredDestinations: updatedProfile.destinations || prev?.preferredDestinations,
                  }));
                }
                if (Array.isArray(updatedProfile?.familyMembers)) {
                  setFamilyMembers(updatedProfile.familyMembers);
                }
                if (updatedProfile?.selectedPrefs || updatedProfile?.prefLevels || updatedProfile?.destinations) {
                  setUserPreferences((prev: any) => ({
                    ...(prev || {}),
                    selectedPrefs: updatedProfile.selectedPrefs || prev?.selectedPrefs,
                    prefLevels: updatedProfile.prefLevels || prev?.prefLevels,
                    preferredDestinations: updatedProfile.destinations || prev?.preferredDestinations,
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
          ) : currentTab === "reviews" ? (
            <ReviewsWorkspace />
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
        {isAccountSuspended ? (
          <div className="p-4 sm:pb-6 sm:pt-2 w-full max-w-[880px] mx-auto px-4 shrink-0 text-center">
            <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs sm:text-sm text-amber-800 font-medium">
              This account is suspended. Messaging and account actions are restricted. Please connect to support.
            </div>
          </div>
        ) : (
          currentTab === "chats" && (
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
                >
                </input>

                <button
                  type="submit"
                  disabled={!inputValue.trim() || (isTyping && typingSessionId === activeSessionId)}
                  aria-label="Send message"
                  className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-all bg-[#4B5F9B] hover:bg-[#3d4e80] disabled:opacity-40 active:scale-95 shadow-sm text-white"
                >
                  <SendIcon />
                </button>
              </form>
            </div>
          )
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
              {isHistoryLoading ? (
                <div className="flex items-center justify-center gap-2 py-12 text-sm text-[#4B5F9B]/70">
                  <Loader2 className="w-4 h-4 animate-spin text-[#4B5F9B]" />
                  <span>Loading saved conversations...</span>
                </div>
              ) : historyLoadError ? (
                <div className="p-4 text-center text-sm text-amber-700 bg-amber-50 rounded-2xl">
                  <p>{historyLoadError}</p>
                  <button
                    onClick={() => reloadChatHistory(currentUser?.id)}
                    className="mt-2 px-3 py-1 bg-[#4B5F9B] text-white text-xs rounded-xl hover:bg-[#3d4e80]"
                  >
                    Retry
                  </button>
                </div>
              ) : chatSessions.length === 0 ? (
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

      {/* Floating Comparison Action Bar */}
      {comparedHotelIds.size > 0 && (
        <div className="fixed bottom-24 sm:bottom-20 left-1/2 -translate-x-1/2 z-40 bg-white/95 backdrop-blur-md px-4 py-2.5 rounded-full border border-gray-200 shadow-xl flex items-center gap-3 animate-in slide-in-from-bottom-4 duration-200">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-800">
            <Scale className="w-4 h-4 text-[#4B5F9B]" />
            <span>{comparedHotelIds.size} hotel{comparedHotelIds.size > 1 ? "s" : ""} selected</span>
          </div>
          <button
            onClick={() => setIsComparisonModalOpen(true)}
            disabled={comparedHotelIds.size < 2}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
              comparedHotelIds.size >= 2
                ? "bg-[#4B5F9B] hover:bg-[#3d4e80] text-white shadow-xs"
                : "bg-gray-100 text-gray-400 cursor-not-allowed"
            }`}
          >
            Compare ({comparedHotelIds.size})
          </button>
          <button
            onClick={() => setComparedHotelIds(new Set())}
            className="text-xs text-gray-500 hover:text-gray-700 underline"
          >
            Clear
          </button>
        </div>
      )}

      {/* Phase 8: Requirement Review Panel */}
      <RequirementReviewPanel
        phase6Output={latestPhase6Output}
        canonicalState={latestCanonicalState}
        parsedIntent={latestParsedIntent}
        isOpen={isRequirementReviewOpen}
        onClose={() => setIsRequirementReviewOpen(false)}
        onSubmitCorrection={(prompt) => {
          handleSendMessage(prompt);
        }}
      />

      {/* Phase 8: Hotel Comparison Modal */}
      <HotelComparisonModal
        hotels={comparedHotelsList}
        isOpen={isComparisonModalOpen}
        onClose={() => setIsComparisonModalOpen(false)}
        onRemoveHotel={(id) => toggleCompareHotel(id)}
        onViewDetails={(h) => setSelectedHotel(h)}
      />

      {/* Phase 9: User Feedback Modal */}
      <FeedbackModal
        isOpen={Boolean(feedbackHotel)}
        onClose={() => setFeedbackHotel(null)}
        hotelId={feedbackHotel?.id}
        hotelName={feedbackHotel?.name}
        onSubmitted={() => showToast("Feedback received! Thank you for helping improve HappyTraveler.")}
      />

      {/* Hotel Details Modal */}
      <HotelDetailsModal
        hotel={selectedHotel}
        onClose={() => setSelectedHotel(null)}
      />
    </div>
  );
}
