import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

export const runtime = "nodejs";
export const maxDuration = 30;

const schema = z.object({
  start: z.string().trim().min(2).max(200),
  destination: z.string().trim().min(2).max(200),
  maxDriveMinutes: z.number().int().min(60).max(600),
});

type Coordinate = [number, number]; // longitude, latitude
type GeocodedPoint = { label: string; latitude: number; longitude: number };
type RoutePoint = { coordinates: Coordinate; distanceFromStart: number };

function distanceMeters(a: Coordinate, b: Coordinate) {
  const radians = (value: number) => value * Math.PI / 180;
  const lat1 = radians(a[1]);
  const lat2 = radians(b[1]);
  const dLat = lat2 - lat1;
  const dLon = radians(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

async function geocode(query: string): Promise<GeocodedPoint> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "1");
  const response = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "RoadtripPlanner/0.1 (personal trip planning)" },
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Geocoding service returned HTTP ${response.status}`);
  const results = await response.json() as Array<{ lat: string; lon: string; display_name: string }>;
  if (!results.length) throw new Error(`Could not find “${query}”. Try a more specific city, address, or landmark.`);
  return { label: results[0].display_name, latitude: Number(results[0].lat), longitude: Number(results[0].lon) };
}

function pointAtDistance(points: RoutePoint[], target: number): Coordinate {
  if (target <= 0) return points[0].coordinates;
  for (let i = 1; i < points.length; i++) {
    if (points[i].distanceFromStart >= target) {
      const previous = points[i - 1];
      const current = points[i];
      const segment = current.distanceFromStart - previous.distanceFromStart;
      const fraction = segment === 0 ? 0 : (target - previous.distanceFromStart) / segment;
      return [
        previous.coordinates[0] + (current.coordinates[0] - previous.coordinates[0]) * fraction,
        previous.coordinates[1] + (current.coordinates[1] - previous.coordinates[1]) * fraction,
      ];
    }
  }
  return points[points.length - 1].coordinates;
}

export async function POST(request: NextRequest) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter a starting point, destination, and valid daily driving limit." }, { status: 400 });
  }

  try {
    // Nominatim's public service asks clients to keep requests to one per second.
    const start = await geocode(parsed.data.start);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const destination = await geocode(parsed.data.destination);
    const routeUrl = new URL(`https://router.project-osrm.org/route/v1/driving/${start.longitude},${start.latitude};${destination.longitude},${destination.latitude}`);
    routeUrl.searchParams.set("overview", "full");
    routeUrl.searchParams.set("geometries", "geojson");
    routeUrl.searchParams.set("steps", "false");

    const routeResponse = await fetch(routeUrl, {
      headers: { Accept: "application/json", "User-Agent": "RoadtripPlanner/0.1 (personal trip planning)" },
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
    if (!routeResponse.ok) throw new Error(`Routing service returned HTTP ${routeResponse.status}`);
    const routeData = await routeResponse.json() as {
      code: string;
      message?: string;
      routes?: Array<{ distance: number; duration: number; geometry: { coordinates: Coordinate[] } }>;
    };
    const route = routeData.routes?.[0];
    if (routeData.code !== "Ok" || !route) {
      throw new Error(routeData.message ?? "No driving route could be found between those locations.");
    }

    const points: RoutePoint[] = [];
    let distance = 0;
    route.geometry.coordinates.forEach((coordinate, index) => {
      if (index > 0) distance += distanceMeters(route.geometry.coordinates[index - 1], coordinate);
      points.push({ coordinates: coordinate, distanceFromStart: distance });
    });

    const maxSeconds = parsed.data.maxDriveMinutes * 60;
    const dayCount = Math.max(1, Math.ceil(route.duration / maxSeconds));
    const days = Array.from({ length: dayCount }, (_, index) => {
      const elapsedBefore = index * maxSeconds;
      const elapsedAfter = Math.min((index + 1) * maxSeconds, route.duration);
      const fromRatio = elapsedBefore / route.duration;
      const toRatio = elapsedAfter / route.duration;
      const startPoint = pointAtDistance(points, route.distance * fromRatio);
      const endPoint = pointAtDistance(points, route.distance * toRatio);
      const durationSeconds = elapsedAfter - elapsedBefore;
      return {
        dayNumber: index + 1,
        start: { longitude: startPoint[0], latitude: startPoint[1] },
        end: { longitude: endPoint[0], latitude: endPoint[1] },
        driveMinutes: Math.round(durationSeconds / 60),
        distanceMiles: Math.round((route.distance * (toRatio - fromRatio)) / 1609.344),
        isFinalDay: index === dayCount - 1,
      };
    });

    return NextResponse.json({
      start,
      destination,
      distanceMiles: Math.round(route.distance / 1609.344),
      durationMinutes: Math.round(route.duration / 60),
      geometry: route.geometry,
      days,
      routingProvider: "OpenStreetMap / OSRM",
    });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Unable to calculate this route.",
    }, { status: 502 });
  }
}
