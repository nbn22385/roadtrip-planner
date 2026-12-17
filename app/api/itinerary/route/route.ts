import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

export const runtime = "nodejs";
export const maxDuration = 30;

const locationSchema = z.object({
  label: z.string().trim().min(1).max(300),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

const schema = z.object({
  start: locationSchema,
  destination: locationSchema,
  stops: z.array(locationSchema).max(12),
});

type Coordinate = [number, number];

export async function POST(request: NextRequest) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "The selected overnight stops could not be read. Please review your selections and try again." }, { status: 400 });
  }

  try {
    const { start, destination, stops } = parsed.data;
    const waypoints = [start, ...stops, destination];
    const coordinates = waypoints.map((point) => `${point.longitude},${point.latitude}`).join(";");
    const routeUrl = new URL(`https://router.project-osrm.org/route/v1/driving/${coordinates}`);
    routeUrl.searchParams.set("overview", "full");
    routeUrl.searchParams.set("geometries", "geojson");
    routeUrl.searchParams.set("steps", "false");

    const response = await fetch(routeUrl, {
      headers: { Accept: "application/json", "User-Agent": "RoadtripPlanner/0.1 (personal trip planning)" },
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error(`Routing service returned HTTP ${response.status}`);
    const data = await response.json() as {
      code: string;
      message?: string;
      routes?: Array<{
        distance: number;
        duration: number;
        geometry: { coordinates: Coordinate[] };
        legs: Array<{ distance: number; duration: number }>;
      }>;
    };
    const route = data.routes?.[0];
    if (data.code !== "Ok" || !route || route.legs.length !== waypoints.length - 1) {
      throw new Error(data.message ?? "No driving route could be found through all selected overnight stops.");
    }

    const legs = route.legs.map((leg, index) => ({
      dayNumber: index + 1,
      start: { latitude: waypoints[index].latitude, longitude: waypoints[index].longitude },
      end: { latitude: waypoints[index + 1].latitude, longitude: waypoints[index + 1].longitude },
      driveMinutes: Math.round(leg.duration / 60),
      distanceMiles: Math.round(leg.distance / 1609.344),
      stopName: waypoints[index + 1].label,
      isFinalDay: index === waypoints.length - 2,
    }));

    return NextResponse.json({
      distanceMiles: Math.round(route.distance / 1609.344),
      durationMinutes: Math.round(route.duration / 60),
      geometry: route.geometry,
      legs,
      routingProvider: "OpenStreetMap / OSRM",
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to finalize this itinerary." }, { status: 502 });
  }
}
