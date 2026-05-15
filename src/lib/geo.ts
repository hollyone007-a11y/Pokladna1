import { env } from "./env";

/** Haversine distance in metres between two coordinates. */
export function distanceMeters(
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number,
): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const lat1 = toRad(aLat);
  const lat2 = toRad(bLat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.sin(dLng / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2);
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

export interface SpoofCheck {
  suspicious: boolean;
  reason?: string;
}

/**
 * Heuristic GPS spoof detection. Real anti-spoof needs sensor fusion / device
 * attestation; this catches the most common fake-GPS signatures.
 */
export function detectSpoofing(
  accuracy: number | null | undefined,
  mocked?: boolean,
): SpoofCheck {
  if (mocked) return { suspicious: true, reason: "Device reports mock location" };
  if (accuracy != null && accuracy === 0) {
    return { suspicious: true, reason: "Impossible perfect accuracy (0m)" };
  }
  if (accuracy != null && accuracy > 500) {
    return { suspicious: true, reason: `Low GPS accuracy (${accuracy}m)` };
  }
  return { suspicious: false };
}

/** Reverse geocoding. Uses Google when a key is set, otherwise OSM Nominatim. */
export async function reverseGeocode(
  lat: number,
  lng: number,
): Promise<string | null> {
  const key = env.googleMapsApiKey();
  try {
    if (key) {
      const res = await fetch(
        `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${key}`,
      );
      const json = (await res.json()) as {
        results?: { formatted_address?: string }[];
      };
      return json.results?.[0]?.formatted_address ?? null;
    }
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`,
      { headers: { "User-Agent": "pokladna1-workforce/1.0" } },
    );
    const json = (await res.json()) as { display_name?: string };
    return json.display_name ?? null;
  } catch {
    return null;
  }
}
