import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

export const runtime = "nodejs";

const querySchema = z.object({
  q: z.string().trim().min(3).max(200),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lon: z.coerce.number().min(-180).max(180).optional(),
});

export async function GET(request: NextRequest) {
  const parsed = querySchema.safeParse({
    q: request.nextUrl.searchParams.get("q"),
    lat: request.nextUrl.searchParams.get("lat") ?? undefined,
    lon: request.nextUrl.searchParams.get("lon") ?? undefined,
  });
  if (!parsed.success) return NextResponse.json({ error: "Enter at least 3 characters to search." }, { status: 400 });

  try {
    const endpoint = process.env.PHOTON_API_URL ?? "https://photon.komoot.io/api/";
    const url = new URL(endpoint);
    url.searchParams.set("q", parsed.data.q);
    url.searchParams.set("limit", "6");
    if (parsed.data.lat !== undefined && parsed.data.lon !== undefined) {
      url.searchParams.set("lat", String(parsed.data.lat));
      url.searchParams.set("lon", String(parsed.data.lon));
      url.searchParams.set("zoom", "8");
    }
    const response = await fetch(url, {
      headers: { Accept: "application/geo+json", "User-Agent": "RoadtripPlanner/0.1 (open-source road trip planner)" },
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return NextResponse.json({ error: `Location provider returned HTTP ${response.status}.` }, { status: 502 });
    return NextResponse.json(await response.json(), {
      headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" },
    });
  } catch {
    return NextResponse.json({ error: "Location search is temporarily unavailable. Please try again." }, { status: 502 });
  }
}
