"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import { HotelData } from "./HotelCard";
import { HorizontalCardHotel } from "./HorizontalHotelCard";
import { RecommendedHotel } from "@/lib/engine/types";
import { validateHotelCardData } from "@/lib/engine/hotel-validator";
import {
  MapPin,
  Navigation,
  ExternalLink,
  ShieldAlert,
  ShieldCheck,
  Star,
  Info,
  Maximize2,
  Layers,
} from "lucide-react";

export type MapHotelItem = HorizontalCardHotel | HotelData | RecommendedHotel | any;

export interface HotelMapProps {
  hotels: MapHotelItem[];
  selectedHotelId: string | null;
  onSelectHotel?: (hotelId: string) => void;
  onViewDetails?: (hotel: HotelData) => void;
  className?: string;
}

// Marker style categorization
export type MarkerEligibilityType = "eligible" | "potential" | "incomplete";

export interface ValidatedMapMarker {
  id: string;
  name: string;
  lat: number;
  lng: number;
  category: MarkerEligibilityType;
  statusLabel: string;
  hotel: MapHotelItem;
  ratingText: string;
  priceFormatted: string | null;
  address: string | null;
  location: string;
  directionsUrl: string;
}

/**
 * Custom SVG Pin Icons for Google Maps Markers
 */
function createMarkerIcon(category: MarkerEligibilityType, isSelected: boolean): string {
  let fillColor = "#0c8756"; // Emerald green for Eligible
  let strokeColor = "#064e3b";
  let badgeIcon = "★";

  if (category === "potential") {
    fillColor = "#d97706"; // Amber for Potential
    strokeColor = "#92400e";
    badgeIcon = "✦";
  } else if (category === "incomplete") {
    fillColor = "#64748b"; // Slate/Gray for Incomplete
    strokeColor = "#334155";
    badgeIcon = "•";
  }

  const scale = isSelected ? 1.25 : 1.0;
  const width = Math.round(36 * scale);
  const height = Math.round(48 * scale);

  // SVG Data URL pin
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 36 48" fill="none">
      <defs>
        <filter id="shadow" x="0" y="0" width="36" height="48" filterUnits="userSpaceOnUse">
          <feDropShadow dx="0" dy="3" stdDeviation="2" flood-color="#000000" flood-opacity="0.25"/>
        </filter>
      </defs>
      <path d="M18 46C18 46 33 30 33 18C33 9.71573 26.2843 3 18 3C9.71573 3 3 9.71573 3 18C3 30 18 46 18 46Z" 
            fill="${fillColor}" stroke="${strokeColor}" stroke-width="1.5" filter="url(#shadow)"/>
      <circle cx="18" cy="18" r="9" fill="#ffffff" />
      <text x="18" y="22" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="12" font-weight="bold" 
            fill="${fillColor}" text-anchor="middle">${badgeIcon}</text>
    </svg>
  `.trim();

  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

/**
 * Singleton Google Maps API Loader
 */
let googleMapsPromise: Promise<any> | null = null;

function loadGoogleMapsScript(apiKey: string): Promise<any> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Window is not available"));
  }

  if ((window as any).google && (window as any).google.maps) {
    return Promise.resolve((window as any).google.maps);
  }

  if (googleMapsPromise) {
    return googleMapsPromise;
  }

  googleMapsPromise = new Promise((resolve, reject) => {
    const existingScript = document.getElementById("google-maps-script");
    if (existingScript) {
      existingScript.addEventListener("load", () => resolve((window as any).google.maps));
      existingScript.addEventListener("error", (err) => reject(err));
      return;
    }

    const script = document.createElement("script");
    script.id = "google-maps-script";
    script.type = "text/javascript";
    script.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}&libraries=places`;
    script.async = true;
    script.defer = true;

    script.onload = () => {
      if ((window as any).google && (window as any).google.maps) {
        resolve((window as any).google.maps);
      } else {
        reject(new Error("Google Maps API script loaded without window.google.maps"));
      }
    };

    script.onerror = (err) => {
      reject(new Error("Failed to load Google Maps JavaScript API"));
    };

    document.head.appendChild(script);
  });

  return googleMapsPromise;
}

export function HotelMap({
  hotels,
  selectedHotelId,
  onSelectHotel,
  onViewDetails,
  className = "",
}: HotelMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<any>(null);
  const markersRef = useRef<Map<string, any>>(new Map());
  const activeInfoWindowRef = useRef<any>(null);

  const [mapLoaded, setMapLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "";

  // 1. Filter and validate hotels with database-backed geographic coordinates
  // STRICT RULE: Never place approximate coordinates. If coordinates are missing, omit marker.
  const validMarkers: ValidatedMapMarker[] = React.useMemo(() => {
    if (!Array.isArray(hotels)) return [];

    const result: ValidatedMapMarker[] = [];

    for (const h of hotels) {
      if (!h || typeof h !== "object") continue;
      const validated = validateHotelCardData(h);

      if (validated.hasValidCoordinates && validated.latitude !== null && validated.longitude !== null) {
        // Determine eligibility category
        let category: MarkerEligibilityType = "eligible";
        let statusLabel = "Eligible Hotel";

        const evalDetail = h.evaluationDetail;
        const matchStatus = h.matchStatus;

        if (evalDetail?.overallQualified === false || evalDetail?.capacityStatus === "FAIL") {
          category = "incomplete";
          statusLabel = "Incomplete / Excluded";
        } else if (matchStatus === "worth" || matchStatus === "most" || h.isSynthetic) {
          category = "potential";
          statusLabel = h.isSynthetic ? "Synthetic Test Record" : "Potential Candidate";
        }

        result.push({
          id: validated.id,
          name: validated.name,
          lat: validated.latitude,
          lng: validated.longitude,
          category,
          statusLabel,
          hotel: h,
          ratingText: validated.ratingText,
          priceFormatted: validated.priceFormatted,
          address: validated.address,
          location: validated.location,
          directionsUrl: validated.directionsUrl || `https://www.google.com/maps/dir/?api=1&destination=${validated.latitude},${validated.longitude}`,
        });
      }
    }

    return result;
  }, [hotels]);

  // Missing coordinates count
  const missingCoordinatesCount = React.useMemo(() => {
    if (!Array.isArray(hotels)) return 0;
    return hotels.filter((h) => {
      const v = validateHotelCardData(h);
      return !v.hasValidCoordinates;
    }).length;
  }, [hotels]);

  // 2. Initialize Google Maps API
  useEffect(() => {
    let isMounted = true;

    if (!apiKey) {
      setLoadError("NEXT_PUBLIC_GOOGLE_MAPS_API_KEY is not configured.");
      return;
    }

    loadGoogleMapsScript(apiKey)
      .then((googleMaps) => {
        if (!isMounted || !mapContainerRef.current) return;

        // Default center: First valid marker or Orlando, FL (28.4158, -81.5746)
        const defaultCenter =
          validMarkers.length > 0
            ? { lat: validMarkers[0].lat, lng: validMarkers[0].lng }
            : { lat: 28.4158, lng: -81.5746 };

        const map = new googleMaps.Map(mapContainerRef.current, {
          center: defaultCenter,
          zoom: validMarkers.length > 0 ? 11 : 10,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: true,
          zoomControl: true,
          styles: [
            {
              featureType: "poi.business",
              stylers: [{ visibility: "off" }],
            },
            {
              featureType: "transit",
              elementType: "labels.icon",
              stylers: [{ visibility: "off" }],
            },
          ],
        });

        mapInstanceRef.current = map;
        setMapLoaded(true);
        setLoadError(null);
      })
      .catch((err) => {
        if (isMounted) {
          console.warn("Google Maps load error:", err);
          setLoadError("Unable to load Google Maps JavaScript API preview.");
        }
      });

    return () => {
      isMounted = false;
    };
  }, [apiKey]);

  // Helper to open an InfoWindow for a marker
  const openMarkerInfoWindow = useCallback(
    (markerData: ValidatedMapMarker, markerInstance: any) => {
      if (typeof window === "undefined" || !(window as any).google?.maps) return;
      const googleMaps = (window as any).google.maps;

      if (activeInfoWindowRef.current) {
        activeInfoWindowRef.current.close();
      }

      let badgeBg = "bg-emerald-50 text-emerald-800 border-emerald-200";
      if (markerData.category === "potential") {
        badgeBg = "bg-amber-50 text-amber-800 border-amber-200";
      } else if (markerData.category === "incomplete") {
        badgeBg = "bg-slate-100 text-slate-700 border-slate-300";
      }

      const contentString = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, sans-serif; padding: 6px; max-width: 250px;">
          <div style="display: flex; align-items: center; gap: 6px; margin-bottom: 4px;">
            <span style="font-size: 10px; font-weight: 600; padding: 2px 8px; border-radius: 9999px; text-transform: uppercase;" class="${badgeBg}">
              ${markerData.statusLabel}
            </span>
          </div>
          <h4 style="font-size: 13px; font-weight: bold; color: #111827; margin: 0 0 4px 0; line-height: 1.25;">
            ${markerData.name}
          </h4>
          <div style="font-size: 11px; color: #6b7280; margin-bottom: 6px;">
            ${markerData.address ? `${markerData.address}, ` : ""}${markerData.location}
          </div>
          <div style="display: flex; align-items: center; justify-content: space-between; font-size: 11px; border-top: 1px solid #e5e7eb; padding-top: 6px; margin-bottom: 8px;">
            <span style="color: #374151; font-weight: 500;">
              ⭐ ${markerData.ratingText}
            </span>
            <span style="color: #111827; font-weight: bold;">
              ${markerData.priceFormatted ? `${markerData.priceFormatted} <span style="font-weight: normal; color: #6b7280;">/ night</span>` : "Price: Not in DB"}
            </span>
          </div>
          <div style="display: flex; gap: 6px;">
            <a href="${markerData.directionsUrl}" target="_blank" rel="noopener noreferrer" 
               style="flex: 1; text-align: center; font-size: 11px; font-weight: 600; color: #ffffff; background-color: #4B5F9B; padding: 4px 8px; border-radius: 8px; text-decoration: none; display: inline-flex; align-items: center; justify-content: center; gap: 4px;">
              Directions ↗
            </a>
            <button id="infowindow-view-${markerData.id}"
               style="flex: 1; text-align: center; font-size: 11px; font-weight: 600; color: #4B5F9B; background-color: #ECF1F9; border: 1px solid #d4deec; padding: 4px 8px; border-radius: 8px; cursor: pointer;">
              Details
            </button>
          </div>
        </div>
      `;

      const infoWindow = new googleMaps.InfoWindow({
        content: contentString,
        pixelOffset: new googleMaps.Size(0, -32),
      });

      infoWindow.open({
        anchor: markerInstance,
        map: mapInstanceRef.current,
        shouldFocus: false,
      });

      activeInfoWindowRef.current = infoWindow;

      // Attach click event for "Details" button after DOM insert
      setTimeout(() => {
        const btn = document.getElementById(`infowindow-view-${markerData.id}`);
        if (btn) {
          btn.onclick = () => {
            onViewDetails?.(markerData.hotel);
          };
        }
      }, 100);
    },
    [onViewDetails]
  );

  // 3. Render markers and fit bounds
  useEffect(() => {
    if (!mapLoaded || !mapInstanceRef.current) return;
    if (typeof window === "undefined" || !(window as any).google?.maps) return;

    const googleMaps = (window as any).google.maps;
    const map = mapInstanceRef.current;

    // Clear existing markers
    markersRef.current.forEach((marker) => marker.setMap(null));
    markersRef.current.clear();

    if (validMarkers.length === 0) return;

    const bounds = new googleMaps.LatLngBounds();

    validMarkers.forEach((item) => {
      const position = { lat: item.lat, lng: item.lng };
      bounds.extend(position);

      const isSelected = item.id === selectedHotelId;

      const marker = new googleMaps.Marker({
        position,
        map,
        title: item.name,
        icon: {
          url: createMarkerIcon(item.category, isSelected),
          scaledSize: isSelected
            ? new googleMaps.Size(45, 60)
            : new googleMaps.Size(36, 48),
          anchor: new googleMaps.Point(18, 48),
        },
        zIndex: isSelected ? 999 : item.category === "eligible" ? 100 : 10,
      });

      marker.addListener("click", () => {
        onSelectHotel?.(item.id);
        openMarkerInfoWindow(item, marker);
      });

      markersRef.current.set(item.id, marker);
    });

    // Auto-fit bounds if more than 1 marker
    if (validMarkers.length > 1) {
      map.fitBounds(bounds, { top: 40, right: 40, bottom: 40, left: 40 });
    } else if (validMarkers.length === 1) {
      map.setCenter({ lat: validMarkers[0].lat, lng: validMarkers[0].lng });
      map.setZoom(14);
    }
  }, [mapLoaded, validMarkers, onSelectHotel, openMarkerInfoWindow, selectedHotelId]);

  // 4. Synchronize Map with selectedHotelId (Two-way card-marker synchronization)
  useEffect(() => {
    if (!mapLoaded || !mapInstanceRef.current || !selectedHotelId) return;

    const marker = markersRef.current.get(selectedHotelId);
    const targetMarkerData = validMarkers.find((m) => m.id === selectedHotelId);

    if (marker && targetMarkerData) {
      const map = mapInstanceRef.current;
      map.panTo({ lat: targetMarkerData.lat, lng: targetMarkerData.lng });
      if (map.getZoom() < 13) {
        map.setZoom(14);
      }
      openMarkerInfoWindow(targetMarkerData, marker);
    }
  }, [selectedHotelId, mapLoaded, validMarkers, openMarkerInfoWindow]);

  return (
    <div
      className={`relative w-full rounded-2xl overflow-hidden border border-gray-200/90 shadow-sm bg-white flex flex-col ${className}`}
      style={{ minHeight: "360px" }}
    >
      {/* Header bar / Legend */}
      <div className="px-4 py-2.5 bg-gray-50/95 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2 z-10 text-xs">
        <div className="flex items-center gap-2">
          <MapPin className="w-4 h-4 text-[#4B5F9B]" />
          <span className="font-semibold text-gray-900">Interactive Location Map</span>
          <span className="text-[11px] text-gray-500">
            ({validMarkers.length} mapped{missingCoordinatesCount > 0 ? `, ${missingCoordinatesCount} without DB coordinates` : ""})
          </span>
        </div>

        {/* Legend */}
        <div className="flex items-center gap-3 text-[11px] font-medium text-gray-600">
          <div className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-[#0c8756]" />
            <span>Eligible</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-[#d97706]" />
            <span>Potential</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-[#64748b]" />
            <span>Incomplete / Excluded</span>
          </div>
        </div>
      </div>

      {/* Main Map Canvas */}
      <div ref={mapContainerRef} className="w-full flex-1 relative bg-gray-100 min-h-[300px]">
        {/* Loading overlay */}
        {!mapLoaded && !loadError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-gray-50/90 backdrop-blur-xs z-10 p-6 text-center">
            <div className="w-8 h-8 border-3 border-[#4B5F9B] border-t-transparent rounded-full animate-spin mb-3" />
            <p className="text-xs font-semibold text-gray-700">Loading Google Maps...</p>
            <p className="text-[11px] text-gray-500 mt-0.5">Plotting database-verified hotel coordinates</p>
          </div>
        )}

        {/* Fallback / Error view (Graceful degradation without breaking hotel card browsing) */}
        {loadError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-gray-50 p-6 text-center z-10 overflow-y-auto">
            <div className="w-10 h-10 rounded-full bg-blue-50 text-[#4B5F9B] flex items-center justify-center mb-2">
              <MapPin className="w-5 h-5" />
            </div>
            <h4 className="text-sm font-bold text-gray-900">Google Maps Preview Unavailable</h4>
            <p className="text-xs text-gray-600 max-w-md mt-1 mb-3">
              Google Maps API key is not currently active in this environment. All database-verified coordinates and direct Google Maps navigation links remain fully accessible for each property:
            </p>

            {/* List of verified coordinates & direct links */}
            {validMarkers.length > 0 ? (
              <div className="w-full max-w-md divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white shadow-xs text-left">
                {validMarkers.map((marker) => (
                  <div
                    key={marker.id}
                    onClick={() => onSelectHotel?.(marker.id)}
                    className={`p-2.5 flex items-center justify-between text-xs cursor-pointer hover:bg-gray-50 transition-colors ${
                      selectedHotelId === marker.id ? "bg-blue-50/50" : ""
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <div className="font-semibold text-gray-900 truncate">{marker.name}</div>
                      <div className="text-[10.5px] text-gray-500 font-mono">
                        {marker.lat.toFixed(4)}°, {marker.lng.toFixed(4)}°
                      </div>
                    </div>
                    <a
                      href={marker.directionsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold text-[#4B5F9B] hover:underline"
                    >
                      <Navigation className="w-3 h-3 text-[#4B5F9B]" />
                      <span>Directions ↗</span>
                    </a>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-gray-400 italic">No geographic coordinates currently recorded in the database for these hotels.</p>
            )}
          </div>
        )}
      </div>

      {/* Notice for hotels missing database coordinates */}
      {missingCoordinatesCount > 0 && (
        <div className="px-4 py-1.5 bg-amber-50/80 border-t border-amber-100 flex items-center gap-1.5 text-[11px] text-amber-800">
          <Info className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          <span>
            {missingCoordinatesCount} {missingCoordinatesCount === 1 ? "property has" : "properties have"} no database coordinates recorded; approximate locations are never plotted.
          </span>
        </div>
      )}
    </div>
  );
}
