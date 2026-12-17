import { and, eq, gte, lte, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { collectionAreas, places } from "@/db/schema";
import { normalizePlaceType } from "@/lib/normalize-place";

const CATEGORIES = ["Wild Camping", "Informal Campsite"] as const;
const CACHE_DAYS = 14;
const MAX_AREAS_PER_ROUTE = 3;
const MAX_REQUESTS_PER_AREA = 6;
const MAX_REQUESTS_PER_ROUTE = 12;
const MAX_DEPTH = 4;
const MIN_SPAN = 0.004;
const REQUEST_GAP_MS = 1100;

type Bounds = { south: number; west: number; north: number; east: number };
type PendingArea = Bounds & { depth: number };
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

function areaId(bounds: Bounds) {
  return [bounds.south, bounds.west, bounds.north, bounds.east].map((v) => v.toFixed(3)).join(":");
}

async function collectArea(
  db: ReturnType<typeof getDb>,
  bounds: Bounds,
  initialPending: PendingArea[],
  initialPlacesFound: number,
  initialUnresolved: number,
  requestBudget: number,
) {
  const id = areaId(bounds);
  const queue = [...initialPending];
  let requests = 0;
  let placesFound = initialPlacesFound;
  let unresolvedClusters = initialUnresolved;
  let failed = false;
  let failureReason: string | null = null;

  while (queue.length && requests < requestBudget) {
    const current = queue.shift()!;
    if (requests > 0) await pause();
    requests += 1;

    try {
      const response = await fetch(viewportUrl(current), {
        headers: { Accept: "application/json", "User-Agent": "RoadtripPlanner/0.1 (personal trip planning)" },
        cache: "no-store",
        signal: AbortSignal.timeout(7000),
      });
      if (!response.ok) {
        const body = (await response.text().catch(() => "")).slice(0, 240);
        queue.unshift(current);
        failed = true;
        failureReason = `iOverlander returned HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}${body ? `: ${body.replace(/\\s+/g, " ")}` : ""}`;
        break;
      }

      const data = await response.json() as ApiResponse;
      const found = new Map<string, SourcePlace>();
      for (const place of data.places ?? []) {
        if (place.guid && place.location &&
            Number.isFinite(place.location.latitude) && Number.isFinite(place.location.longitude)) {
          found.set(place.guid, place);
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
      placesFound += rows.length;

      const clusters = data.clusters ?? [];
      if (clusters.length) {
        if (current.depth < MAX_DEPTH && !tooSmall(current)) {
          queue.push(...splitBounds(current).map((child) => ({ ...child, depth: current.depth + 1 })));
        } else {
          unresolvedClusters += clusters.reduce((sum, cluster) => sum + cluster.count, 0);
        }
      }
    } catch (error) {
      queue.unshift(current);
      failed = true;
      failureReason = error instanceof Error ? `Request failed: ${error.message}` : "Request failed with an unknown error.";
      break;
    }

    await db.update(collectionAreas).set({
      pendingBounds: queue,
      complete: queue.length === 0,
      requestCount: sql`${collectionAreas.requestCount} + 1`,
      placesFound,
      unresolvedClusters,
      collectedAt: new Date(),
    }).where(eq(collectionAreas.id, id));
  }

  const complete = queue.length === 0;
  await db.update(collectionAreas).set({
    pendingBounds: queue,
    complete,
    placesFound,
    unresolvedClusters,
    collectedAt: new Date(),
  }).where(eq(collectionAreas.id, id));

  return {
    requests,
    placesFound: placesFound - initialPlacesFound,
    complete,
    unresolvedClusters,
    failed,
    failureReason,
    pendingAreas: queue.length,
  };
}

export async function collectOvernightAreas(
  db: ReturnType<typeof getDb>,
  days: Array<{ dayNumber: number; end: { latitude: number; longitude: number }; isFinalDay: boolean }>,
  radiusMiles: number,
) {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS places (
    guid text PRIMARY KEY, name text NOT NULL, category text NOT NULL,
    normalized_type text NOT NULL DEFAULT 'other', latitude real NOT NULL, longitude real NOT NULL,
    country text, verified_at timestamptz, amenities jsonb NOT NULL DEFAULT '[]'::jsonb,
    open_status text, overnight_permission text NOT NULL DEFAULT 'unknown',
    source_payload jsonb NOT NULL DEFAULT '{}'::jsonb, imported_at timestamptz NOT NULL DEFAULT now(),
    source_updated_at timestamptz
  )`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS collection_areas (
    id text PRIMARY KEY, south real NOT NULL, west real NOT NULL, north real NOT NULL, east real NOT NULL,
    categories jsonb NOT NULL DEFAULT '[]'::jsonb, complete boolean NOT NULL DEFAULT false,
    request_count integer NOT NULL DEFAULT 0, collected_at timestamptz NOT NULL DEFAULT now(),
    pending_bounds jsonb NOT NULL DEFAULT '[]'::jsonb, places_found integer NOT NULL DEFAULT 0,
    unresolved_clusters integer NOT NULL DEFAULT 0
  )`);
  await db.execute(sql`ALTER TABLE collection_areas ADD COLUMN IF NOT EXISTS pending_bounds jsonb NOT NULL DEFAULT '[]'::jsonb`);
  await db.execute(sql`ALTER TABLE collection_areas ADD COLUMN IF NOT EXISTS places_found integer NOT NULL DEFAULT 0`);
  await db.execute(sql`ALTER TABLE collection_areas ADD COLUMN IF NOT EXISTS unresolved_clusters integer NOT NULL DEFAULT 0`);

  const cutoff = new Date(Date.now() - CACHE_DAYS * 24 * 60 * 60 * 1000);
  const targets = days.filter((day) => !day.isFinalDay).map((day) => {
    const latDelta = radiusMiles / 69;
    const lonDelta = radiusMiles / Math.max(20, 69 * Math.cos(day.end.latitude * Math.PI / 180));
    return {
      bounds: {
        south: Math.max(-90, day.end.latitude - latDelta),
        north: Math.min(90, day.end.latitude + latDelta),
        west: Math.max(-180, day.end.longitude - lonDelta),
        east: Math.min(180, day.end.longitude + lonDelta),
      },
    };
  });
  const uniqueTargets = [...new Map(targets.map((target) => [areaId(target.bounds), target])).values()];

  let totalRequests = 0;
  let collectedAreas = 0;
  let cachedAreas = 0;
  let resumedAreas = 0;
  let skippedAreas = 0;
  let placesFound = 0;
  let unresolvedClusters = 0;
  let pendingAreas = 0;
  let collectionWarning: string | null = null;
  let failureReason: string | null = null;

  for (const target of uniqueTargets) {
    const id = areaId(target.bounds);
    const cached = await db.select().from(collectionAreas).where(eq(collectionAreas.id, id)).limit(1);
    let area = cached[0];

    if (area && area.complete && area.collectedAt >= cutoff &&
        CATEGORIES.every((category) => area.categories.includes(category))) {
      cachedAreas += 1;
      placesFound += area.placesFound;
      unresolvedClusters += area.unresolvedClusters;
      continue;
    }

    if (collectedAreas >= MAX_AREAS_PER_ROUTE || totalRequests >= MAX_REQUESTS_PER_ROUTE) {
      skippedAreas += 1;
      continue;
    }

    if (!area) {
      await db.insert(collectionAreas).values({
        id, ...target.bounds, categories: [...CATEGORIES], complete: false,
        requestCount: 0, collectedAt: new Date(), pendingBounds: [{ ...target.bounds, depth: 0 }],
        placesFound: 0, unresolvedClusters: 0,
      });
      const inserted = await db.select().from(collectionAreas).where(eq(collectionAreas.id, id)).limit(1);
      area = inserted[0];
    } else if (!area.pendingBounds?.length && !area.complete) {
      area = { ...area, pendingBounds: [{ ...target.bounds, depth: 0 }] };
    } else {
      resumedAreas += 1;
    }

    try {
      const budget = Math.min(MAX_REQUESTS_PER_AREA, MAX_REQUESTS_PER_ROUTE - totalRequests);
      const result = await collectArea(
        db, target.bounds, area.pendingBounds as PendingArea[],
        area.placesFound, area.unresolvedClusters, budget,
      );
      totalRequests += result.requests;
      collectedAreas += 1;
      placesFound += result.placesFound;
      unresolvedClusters += result.unresolvedClusters;
      pendingAreas += result.pendingAreas;
      if (result.failed || !result.complete || result.unresolvedClusters > 0) {
        collectionWarning = "Collection is still partial. Remaining map clusters are saved and will resume on a later route search; clusters at the maximum detail level are reported separately.";
      }
      if (result.failureReason) failureReason = result.failureReason;
    } catch (error) {
      collectionWarning = error instanceof Error ? error.message : "Automatic iOverlander collection failed.";
      skippedAreas += 1;
      break;
    }
  }

  return {
    collectedAreas, cachedAreas, resumedAreas, skippedAreas, requests: totalRequests,
    placesFound, unresolvedClusters, pendingAreas, warning: collectionWarning, failureReason,
  };
}
