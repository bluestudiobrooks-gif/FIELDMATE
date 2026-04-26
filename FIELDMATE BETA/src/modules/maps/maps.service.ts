// ============================================================
// FIELDMATE BETA 1 — Google Maps Service
// Reverse Geocoding, Distance Matrix, Static Maps
// ============================================================

const GOOGLE_MAPS_API_KEY = process.env.GOOGLE_MAPS_API_KEY || '';
const MAPS_BASE_URL = 'https://maps.googleapis.com/maps/api';

// ============================================================
// INTERFACES
// ============================================================

export interface GeocodingResult {
  formattedAddress: string;
  streetNumber?: string;
  street?: string;
  city?: string;
  province?: string;
  postalCode?: string;
  country?: string;
  lat: number;
  lng: number;
}

export interface DistanceResult {
  distanceMeters: number;
  distanceText: string;
  durationSeconds: number;
  durationText: string;
  status: string;
}

export interface StaticMapOptions {
  centerLat: number;
  centerLng: number;
  zoom?: number;
  width?: number;
  height?: number;
  markers?: Array<{
    lat: number;
    lng: number;
    label?: string;
    color?: string;
  }>;
  geofenceRadius?: number;
}

// ============================================================
// REVERSE GEOCODING
// Convert GPS coordinates → human-readable address
// ============================================================

export async function reverseGeocode(
  lat: number,
  lng: number
): Promise<GeocodingResult> {
  if (!GOOGLE_MAPS_API_KEY) {
    // Fallback when no API key — return coords as address
    return {
      formattedAddress: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
      lat,
      lng,
    };
  }

  const url = `${MAPS_BASE_URL}/geocode/json?latlng=${lat},${lng}&key=${GOOGLE_MAPS_API_KEY}&result_type=street_address|route`;

  const response = await fetch(url);
  const data: any = await response.json();

  if (data.status !== 'OK' || !data.results?.length) {
    return {
      formattedAddress: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
      lat,
      lng,
    };
  }

  const result = data.results[0];
  const components = result.address_components || [];

  const getComponent = (type: string): string | undefined => {
    const comp = components.find((c: any) => c.types.includes(type));
    return comp?.long_name;
  };

  return {
    formattedAddress: result.formatted_address,
    streetNumber: getComponent('street_number'),
    street: getComponent('route'),
    city: getComponent('locality') || getComponent('sublocality'),
    province: getComponent('administrative_area_level_1'),
    postalCode: getComponent('postal_code'),
    country: getComponent('country'),
    lat,
    lng,
  };
}

// ============================================================
// DISTANCE MATRIX
// Calculate driving/walking distance between two points
// ============================================================

export async function getDistanceMatrix(
  originLat: number,
  originLng: number,
  destLat: number,
  destLng: number,
  mode: 'driving' | 'walking' = 'driving'
): Promise<DistanceResult> {
  if (!GOOGLE_MAPS_API_KEY) {
    // Fallback: use Haversine from our existing engine
    const { haversineDistance } = await import('./maps.haversine');
    const dist = haversineDistance(originLat, originLng, destLat, destLng);
    return {
      distanceMeters: Math.round(dist),
      distanceText: `${(dist / 1000).toFixed(1)} km`,
      durationSeconds: 0,
      durationText: 'N/A',
      status: 'HAVERSINE_FALLBACK',
    };
  }

  const url =
    `${MAPS_BASE_URL}/distancematrix/json` +
    `?origins=${originLat},${originLng}` +
    `&destinations=${destLat},${destLng}` +
    `&mode=${mode}` +
    `&units=metric` +
    `&key=${GOOGLE_MAPS_API_KEY}`;

  const response = await fetch(url);
  const data: any = await response.json();

  if (data.status !== 'OK') {
    throw new Error(`Distance Matrix API error: ${data.status}`);
  }

  const element = data.rows?.[0]?.elements?.[0];
  if (!element || element.status !== 'OK') {
    throw new Error(`No route found: ${element?.status || 'UNKNOWN'}`);
  }

  return {
    distanceMeters: element.distance.value,
    distanceText: element.distance.text,
    durationSeconds: element.duration.value,
    durationText: element.duration.text,
    status: 'OK',
  };
}

// ============================================================
// STATIC MAP URL GENERATION
// Generate a static map image URL with markers + geofence
// No client-side Maps JS library needed in data tables
// ============================================================

export function generateStaticMapUrl(options: StaticMapOptions): string {
  const {
    centerLat,
    centerLng,
    zoom = 15,
    width = 600,
    height = 300,
    markers = [],
    geofenceRadius,
  } = options;

  if (!GOOGLE_MAPS_API_KEY) {
    // Return a placeholder URL when no API key
    return `https://via.placeholder.com/${width}x${height}?text=Map+${centerLat.toFixed(4)},${centerLng.toFixed(4)}`;
  }

  let url =
    `${MAPS_BASE_URL}/staticmap` +
    `?center=${centerLat},${centerLng}` +
    `&zoom=${zoom}` +
    `&size=${width}x${height}` +
    `&scale=2` +
    `&maptype=roadmap` +
    `&key=${GOOGLE_MAPS_API_KEY}`;

  // Add markers
  for (const marker of markers) {
    const color = marker.color || 'red';
    const label = marker.label || '';
    url += `&markers=color:${color}|label:${label}|${marker.lat},${marker.lng}`;
  }

  // Draw geofence circle as a polygon (approximation)
  if (geofenceRadius && geofenceRadius > 0) {
    const circlePoints = generateCirclePolygon(
      centerLat,
      centerLng,
      geofenceRadius,
      36 // 36-point polygon ≈ circle
    );
    const pathStr = circlePoints
      .map((p) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`)
      .join('|');

    url += `&path=color:0x4285F480|weight:2|fillcolor:0x4285F420|${pathStr}`;
  }

  return url;
}

/**
 * Generate a project overview map with the site marker and geofence.
 */
export function generateSiteMapUrl(
  siteLat: number,
  siteLng: number,
  radiusMeters: number,
  checkInPoints?: Array<{ lat: number; lng: number; label?: string }>
): string {
  const markers = [
    { lat: siteLat, lng: siteLng, label: 'S', color: 'blue' },
    ...(checkInPoints || []).map((p, i) => ({
      lat: p.lat,
      lng: p.lng,
      label: p.label || String(i + 1),
      color: 'green',
    })),
  ];

  return generateStaticMapUrl({
    centerLat: siteLat,
    centerLng: siteLng,
    zoom: radiusMeters > 500 ? 14 : 16,
    width: 640,
    height: 400,
    markers,
    geofenceRadius: radiusMeters,
  });
}

// ============================================================
// VALIDATE CHECKIN AGAINST GEOFENCE (Enhanced with Google Maps)
// ============================================================

export interface GeofenceValidation {
  isWithinFence: boolean;
  distanceMeters: number;
  address: string;
  staticMapUrl: string;
  drivingDistance?: DistanceResult;
}

/**
 * Full geofence validation with reverse geocoding and map generation.
 * Called after the basic Haversine check for enriched data.
 */
export async function validateCheckinWithMaps(
  deviceLat: number,
  deviceLng: number,
  siteLat: number,
  siteLng: number,
  geoRadiusMeters: number
): Promise<GeofenceValidation> {
  // Haversine distance (always works, no API needed)
  const { haversineDistance } = await import('./maps.haversine');
  const distanceMeters = haversineDistance(deviceLat, deviceLng, siteLat, siteLng);
  const isWithinFence = distanceMeters <= geoRadiusMeters;

  // Reverse geocode the check-in location
  const geocoded = await reverseGeocode(deviceLat, deviceLng);

  // Generate static map with check-in point and geofence
  const staticMapUrl = generateSiteMapUrl(
    siteLat,
    siteLng,
    geoRadiusMeters,
    [{ lat: deviceLat, lng: deviceLng, label: 'E' }]
  );

  return {
    isWithinFence,
    distanceMeters: parseFloat(distanceMeters.toFixed(2)),
    address: geocoded.formattedAddress,
    staticMapUrl,
  };
}

// ============================================================
// HELPER: Generate circle polygon points for Static Maps
// ============================================================

function generateCirclePolygon(
  centerLat: number,
  centerLng: number,
  radiusMeters: number,
  numPoints: number
): Array<{ lat: number; lng: number }> {
  const points: Array<{ lat: number; lng: number }> = [];
  const R = 6371000; // Earth's radius in meters

  for (let i = 0; i <= numPoints; i++) {
    const angle = (2 * Math.PI * i) / numPoints;
    const latRad = (centerLat * Math.PI) / 180;
    const lngRad = (centerLng * Math.PI) / 180;

    const lat =
      Math.asin(
        Math.sin(latRad) * Math.cos(radiusMeters / R) +
        Math.cos(latRad) * Math.sin(radiusMeters / R) * Math.cos(angle)
      ) * (180 / Math.PI);

    const lng =
      (lngRad +
        Math.atan2(
          Math.sin(angle) * Math.sin(radiusMeters / R) * Math.cos(latRad),
          Math.cos(radiusMeters / R) - Math.sin(latRad) * Math.sin((lat * Math.PI) / 180)
        )) *
      (180 / Math.PI);

    points.push({ lat, lng });
  }

  return points;
}
