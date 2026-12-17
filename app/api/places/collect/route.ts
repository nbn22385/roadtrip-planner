import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

export const runtime = "nodejs";
export const maxDuration = 60;

const requestSchema = z.object({
  south: z.coerce.number().min(-90).max(90),
  west: z.coerce.number().min(-180).max(180),
  north: z.coerce.number().min(-90).max(90),
  east: z.coerce.number().min(-180).max(180),
  categories: z.array(z.enum(["Wild Camping", "Informal Campsite"])).default(["Wild Camping", "Informal Campsite"]),
  maxDepth: z.coerce.number().int().min(0).max(7).default(4),
  maxRequests: z.coerce.number().int().min(1).max(250).default(80),
  minSpan: z.coerce.number().positive().max(1).default(0.015),
}).refine((v) => v.south < v.north && v.west < v.east, "Bounds must have positive area.");

type Place = {
  guid: string;
  name: string;
  category: string;
  location: { latitude: number; longitude: number };
  [key: string]: unknown;
};
type ApiResponse = {
  type?: string;
  resolution?: number;
  places?: Place[];
  clusters?: Array<{ h3: string; count: number }>;
};

type Bounds = { south: number; west: number; north: number; east: number };

function splitBounds(b: Bounds): Bounds[] {
  const midLat = (b.south + b.north) / 2;
  const midLng = (b.west + b.east) / 2;
  return [
    { south: b.south, west: b.west, north: midLat, east: midLng },
    { south: b.south, west: midLng, north: midLat, east: b.east },
    { south: midLat, west: b.west, north: b.north, east: midLng },
    { south: midLat, west: midLng, north: b.north, east: b.east },
  ];
}

function boundsTooSmall(b: Bounds, minSpan: number) {
  return b.north - b.south <= minSpan || b.east - b.west <= minSpan;
}

function buildUrl(bounds: Bounds, categories: string[]) {
  const url = new URL(process.env.IOVERLANDER_API_URL ?? "https://ioverlander.com/api/maps/viewport_places.json");
  url.searchParams.set("searchboxmin", `${bounds.south},${bounds.west}`);
  url.searchParams.set("searchboxmax", `${bounds.north},${bounds.east}`);
  url.searchParams.set("resolution", "7");
  url.searchParams.set("categories", categories.join(","));
  url.searchParams.set("amenities", "");
  url.searchParams.set("last_verified", "63113904");
  return url;
}

export async function POST(request: NextRequest) {
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid collection request", details: parsed.error.flatten() }, { status: 400 });
  }

  const input = parsed.data;
  const initial: Bounds = { south: input.south, west: input.west, north: input.north, east: input.east };
  const queue: Array<{ bounds: Bounds; depth: number }> = [{ bounds: initial, depth: 0 }];
  const byGuid = new Map<string, Place>();
  const unresolved: Array<{ bounds: Bounds; clusters: number }> = [];
  let requests = 0;
  let clusterCount = 0;

  try {
    while (queue.length && requests < input.maxRequests) {
      const current = queue.shift()!;
      requests += 1;
      const response = await fetch(buildUrl(current.bounds, input.categories), {
        headers: { Accept: "application/json", "User-Agent": "RoadtripPlanner/0.1 (personal trip planning)" },
        cache: "no-store",
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) {
        return NextResponse.json({
          error: `iOverlander returned HTTP ${response.status}`,
          detail: "The endpoint may require a logged-in session or may limit automated requests. No authentication controls are bypassed.",
          requests,
        }, { status: 502 });
      }
      const data = await response.json() as ApiResponse;
      for (const place of data.places ?? []) {
        if (place.guid && place.location && Number.isFinite(place.location.latitude) && Number.isFinite(place.location.longitude)) {
          byGuid.set(place.guid, place);
        }
      }

      const clusters = data.clusters ?? [];
      if (clusters.length) {
        clusterCount += clusters.length;
        if (current.depth < input.maxDepth && !boundsTooSmall(current.bounds, input.minSpan)) {
          queue.push(...splitBounds(current.bounds).map((bounds) => ({ bounds, depth: current.depth + 1 })));
        } else {
          unresolved.push({ bounds: current.bounds, clusters: clusters.length });
        }
      }
    }
  } catch (error) {
    return NextResponse.json({
      error: "Unable to retrieve iOverlander data",
      detail: error instanceof Error ? error.message : "Unknown network or response error",
      requests,
    }, { status: 502 });
  }

  return NextResponse.json({
    places: [...byGuid.values()],
    stats: {
      uniquePlaces: byGuid.size,
      requests,
      clusterCellsSeen: clusterCount,
      unresolvedAreas: unresolved.length,
      remainingAreas: queue.length,
    },
    unresolved,
    truncated: queue.length > 0,
  });
}
