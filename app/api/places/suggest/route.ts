import { NextRequest, NextResponse } from "next/server";
import { and, gte, lte } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { places } from "@/db/schema";
import { collectOvernightAreas } from "@/lib/collect-overnight-areas";
import type { PreferenceLevel } from "@/lib/preferences";

export const runtime = "nodejs";
export const maxDuration = 60;

const coordinate = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
const schema = z.object({
  days: z.array(z.object({
    dayNumber: z.number().int().positive(),
    end: coordinate,
    isFinalDay: z.boolean(),
  })).min(1).max(30),
  preferences: z.record(z.string(), z.enum(["strong", "prefer", "neutral", "avoid", "exclude"])),
  radiusMiles: z.number().min(5).max(100).default(45),
});

function milesBetween(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const radians = (n: number) => n * Math.PI / 180;
  const dLat = radians(b.latitude - a.latitude);
  const dLon = radians(b.longitude - a.longitude);
  const lat1 = radians(a.latitude);
  const lat2 = radians(b.latitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 3958.8 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

const preferenceWeight: Record<PreferenceLevel, number> = {
  strong: 5, prefer: 3, neutral: 0, avoid: -5, exclude: -100,
};

export async function POST(request: NextRequest) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid overnight-candidate request." }, { status: 400 });

  try {
    const db = getDb();
    const collection = await collectOvernightAreas(db, parsed.data.days, parsed.data.radiusMiles);
    const results = await Promise.all(parsed.data.days.map(async (day) => {
      if (day.isFinalDay) return { dayNumber: day.dayNumber, candidates: [] };
      const latDelta = parsed.data.radiusMiles / 69;
      const lonDelta = parsed.data.radiusMiles / Math.max(20, 69 * Math.cos(day.end.latitude * Math.PI / 180));
      const rows = await db.select().from(places).where(and(
        gte(places.latitude, day.end.latitude - latDelta),
        lte(places.latitude, day.end.latitude + latDelta),
        gte(places.longitude, day.end.longitude - lonDelta),
        lte(places.longitude, day.end.longitude + lonDelta),
      )).limit(1000);

      const candidates = rows.flatMap((place) => {
        const distanceMiles = milesBetween(day.end, { latitude: place.latitude, longitude: place.longitude });
        if (distanceMiles > parsed.data.radiusMiles) return [];
        const level = parsed.data.preferences[place.normalizedType] ?? "neutral";
        if (level === "exclude") return [];
        const distanceScore = Math.max(0, 5 - distanceMiles / 10);
        const score = preferenceWeight[level] + distanceScore;
        const payload = place.sourcePayload as Record<string, unknown>;
        return [{
          guid: place.guid,
          name: place.name,
          category: place.category,
          normalizedType: place.normalizedType,
          latitude: place.latitude,
          longitude: place.longitude,
          country: place.country,
          verifiedAt: place.verifiedAt?.toISOString() ?? null,
          amenities: place.amenities,
          openStatus: place.openStatus,
          overnightPermission: place.overnightPermission,
          distanceMiles: Math.round(distanceMiles * 10) / 10,
          preference: level,
          score: Math.round(score * 100) / 100,
          cost: typeof payload.cost === "string" ? payload.cost : null,
          sourceUrl: `https://ioverlander.com/places/${place.guid}`,
        }];
      }).sort((a, b) => b.score - a.score || a.distanceMiles - b.distanceMiles).slice(0, 5);
      return { dayNumber: day.dayNumber, candidates };
    }));
    return NextResponse.json({ days: results, radiusMiles: parsed.data.radiusMiles, collection });
  } catch (error) {
    return NextResponse.json({
      error: "Could not search imported overnight places. Make sure the Neon schema has been migrated and places have been imported.",
      detail: error instanceof Error ? error.message : "Database error",
    }, { status: 503 });
  }
}
