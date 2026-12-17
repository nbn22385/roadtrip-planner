import { and, gte, lte, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { collectionAreas, places } from "@/db/schema";
import { normalizePlaceType } from "@/lib/normalize-place";

const CATEGORIES = ["Wild Camping", "Informal Campsite"] as const;
const CACHE_DAYS = 14;
const MAX_AREAS_PER_ROUTE = 3;
const MAX_REQUESTS_PER_AREA = 2;
const MAX_REQUESTS_PER_ROUTE = 6;
const MAX_DEPTH = 2;
const MIN_SPAN = 0.015;
const REQUEST_GAP_MS = 1100;

type Bounds = { south: number; west: number; north: number; east: number };
type SourcePlace = {
  guid: string;
  name: string;
  category: string;
  location: { latitude: number; longitude: number };
  [key: string]: unknown;
};
type ApiResponse = { places?: SourcePlace[]; clusters?: Array<{ h3: string; count: number }> };

function splitBounds(bounds: Bounds): Bounds[] {
  const midLat = (bounds.south + bounds.north) / 2;
  const midLon = (bounds.west + bounds.east) / 2;
  return [
    { south: bounds.south, west: bounds.west, north: midLat, east: midLon },
    { south: bounds.south, west: midLon, north: midLat, east: bounds.east },
    { south: midLat, west: bounds.west, north: bounds.north, east: midLon },
    { south: midLat, west: midLon, north: bounds.north, east: bounds.east },
  ];
}

function tooSmall(bounds: Bounds) {
  return bounds.north - bounds.south <= MIN_SPAN || bounds.east - bounds.west <= MIN_SPAN;
}

function viewportUrl(bounds: Bounds) {
  const url = new URL(process.env.IOVERLANDER_API_URL ?? "https://ioverlander.com/api/maps/viewport_places.json");
  url.searchParams.set("searchboxmin", `${bounds.south},${bounds.west}`);
  url.searchParams.set("searchboxmax", `${bounds.north},${bounds.east}`);
  url.searchParams.set("resolution", "7");
  url.searchParams.set("categories", CATEGORIES.join(","));
  url.searchParams.set("amenities", "");
  url.searchParams.set("last_verified", "63113904");
  return url;
}

async function pause() {
  await new Promise((resolve) => setTimeout(resolve, REQUEST_GAP_MS));
}

async function collectArea(db: ReturnType<typeof getDb>, bounds: Bounds) {
  const queue: Array<{ bounds: Bounds; depth: number }> = [{ bounds, depth: 0 }];
  const found = new Map<string, SourcePlace>();
  let requests = 0;
  let unresolved = 0;
  let failed = false;

  while (queue.length && requests < MAX_REQUESTS_PER_AREA && requests < MAX_REQUESTS_PER_ROUTE) {
    const current = queue.shift()!;
    if (requests > 0) await pause();
    requests += 1;
    const response = await fetch(viewportUrl(current.bounds), {
      headers: { Accept: "application/json", "User-Agent": "RoadtripPlanner/0.1 (personal trip planning)" },
      cache: "no-store",
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) {
      failed = true;
      break;
    }
    const data = await response.json() as ApiResponse;
    for (const place of data.places ?? []) {
      if (place.guid && place.location &&
          Number.isFinite(place.location.latitude) && Number.isFinite(place.location.longitude)) {
        found.set(place.guid, place);
      }
    }
    const clusters = data.clusters ?? [];
    if (clusters.length) {
      if (current.depth < MAX_DEPTH && !tooSmall(current.bounds)) {
        queue.push(...splitBounds(current.bounds).map((child) => ({ bounds: child, depth: current.depth + 1 })));
      } else {
        unresolved += clusters.length;
      }
    }
  }

  const rows = [...found.values()].map((place) => ({
    guid: place.guid,
    name: place.name || "Unnamed place",
    category: place.category || "Unknown",
    normalizedType: normalizePlaceType(place.name || "", place.category || ""),
    latitude: place.location.latitude,
    longitude: place.location.longitude,
    country: typeof place.country === "string" ? place.country : null,
    verifiedAt: typeof place.verified_at === "string" ? new Date(place.verified_at) : null,
    amenities: Array.isArray(place.amenities) ? place.amenities.filter((v): v is string => typeof v === "string") : [],
    openStatus: typeof place.open === "string" ? place.open : null,
    sourcePayload: place as Record<string, unknown>,
    sourceUpdatedAt: typeof place.verified_at === "string" ? new Date(place.verified_at) : null,
  }));

  for (let offset = 0; offset < rows.length; offset += 100) {
    const batch = rows.slice(offset, offset + 100);
    if (batch.length) {
      await db.insert(places).values(batch).onConflictDoUpdate({
        target: places.guid,
        set: {
          name: sql`excluded.name`,
          category: sql`excluded.category`,
          normalizedType: sql`excluded.normalized_type`,
          latitude: sql`excluded.latitude`,
          longitude: sql`excluded.longitude`,
          country: sql`excluded.country`,
          verifiedAt: sql`excluded.verified_at`,
          amenities: sql`excluded.amenities`,
          openStatus: sql`excluded.open_status`,
          sourcePayload: sql`excluded.source_payload`,
          sourceUpdatedAt: sql`excluded.source_updated_at`,
        },
      });
    }
  }

  const complete = !failed && queue.length === 0 && unresolved === 0;
  const id = [bounds.south, bounds.west, bounds.north, bounds.east].map((v) => v.toFixed(3)).join(":");
  await db.insert(collectionAreas).values({
    id,
    ...bounds,
    categories: [...CATEGORIES],
    complete,
    requestCount: requests,
    collectedAt: new Date(),
  }).onConflictDoUpdate({
    target: collectionAreas.id,
    set: {
      complete,
      requestCount: requests,
      categories: [...CATEGORIES],
      collectedAt: new Date(),
    },
  });

  return { requests, places: rows.length, complete, unresolved, failed, truncated: queue.length > 0 };
}

export async function collectOvernightAreas(
  db: ReturnType<typeof getDb>,
  days: Array<{ dayNumber: number; end: { latitude: number; longitude: number }; isFinalDay: boolean }>,
  radiusMiles: number,
) {
  // This table is intentionally initialized lazily so existing deployments need no separate
  // migration step for the collection cache.
  // Bootstrap the two tables required by overnight discovery. This keeps a fresh
  // Neon database usable without requiring a separate manual migration step.
  await db.execute(sql`CREATE TABLE IF NOT EXISTS places (
    guid text PRIMARY KEY,
    name text NOT NULL,
    category text NOT NULL,
    normalized_type text NOT NULL DEFAULT 'other',
    latitude real NOT NULL,
    longitude real NOT NULL,
    country text,
    verified_at timestamptz,
    amenities jsonb NOT NULL DEFAULT '[]'::jsonb,
    open_status text,
    overnight_permission text NOT NULL DEFAULT 'unknown',
    source_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
    imported_at timestamptz NOT NULL DEFAULT now(),
    source_updated_at timestamptz
  )`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS collection_areas (
    id text PRIMARY KEY,
    south real NOT NULL, west real NOT NULL, north real NOT NULL, east real NOT NULL,
    categories jsonb NOT NULL DEFAULT '[]'::jsonb,
    complete boolean NOT NULL DEFAULT false,
    request_count integer NOT NULL DEFAULT 0,
    collected_at timestamptz NOT NULL DEFAULT now()
  )`);

  const cutoff = new Date(Date.now() - CACHE_DAYS * 24 * 60 * 60 * 1000);
  const incompleteRetryCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const targets = days.filter((day) => !day.isFinalDay).map((day) => {
    const latDelta = radiusMiles / 69;
    const lonDelta = radiusMiles / Math.max(20, 69 * Math.cos(day.end.latitude * Math.PI / 180));
    return {
      dayNumber: day.dayNumber,
      bounds: {
        south: Math.max(-90, day.end.latitude - latDelta),
        north: Math.min(90, day.end.latitude + latDelta),
        west: Math.max(-180, day.end.longitude - lonDelta),
        east: Math.min(180, day.end.longitude + lonDelta),
      },
    };
  });

  const uniqueTargets = [...new Map(targets.map((target) => [
    [target.bounds.south, target.bounds.west, target.bounds.north, target.bounds.east].map((v) => v.toFixed(2)).join(":"),
    target,
  ])).values()];

  let totalRequests = 0;
  let collectedAreas = 0;
  let cachedAreas = 0;
  let skippedAreas = 0;
  let collectionWarning: string | null = null;

  for (const target of uniqueTargets) {
    const cached = await db.select().from(collectionAreas).where(and(
      lte(collectionAreas.south, target.bounds.south),
      lte(collectionAreas.west, target.bounds.west),
      gte(collectionAreas.north, target.bounds.north),
      gte(collectionAreas.east, target.bounds.east),
      gte(collectionAreas.collectedAt, cutoff),
    )).limit(20);
    const usableCache = cached.find((area) =>
      CATEGORIES.every((category) => area.categories.includes(category)) &&
      (area.complete || area.collectedAt >= incompleteRetryCutoff)
    );
    if (usableCache) {
      cachedAreas += 1;
      if (!usableCache.complete) collectionWarning = "Some previously collected areas were incomplete; they are temporarily cached to avoid repeatedly querying iOverlander.";
      continue;
    }
    if (collectedAreas >= MAX_AREAS_PER_ROUTE || totalRequests >= MAX_REQUESTS_PER_ROUTE) {
      skippedAreas += 1;
      continue;
    }
    try {
      if (totalRequests > 0) await pause();
      const result = await collectArea(db, target.bounds);
      totalRequests += result.requests;
      collectedAreas += 1;
      if (result.failed || !result.complete) {
        collectionWarning = "Some iOverlander areas could not be fully collected. Existing and partially collected results are still shown.";
      }
    } catch (error) {
      collectionWarning = error instanceof Error ? error.message : "Automatic iOverlander collection failed.";
      skippedAreas += 1;
      break;
    }
  }

  return { collectedAreas, cachedAreas, skippedAreas, requests: totalRequests, warning: collectionWarning };
}
