import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { places } from "@/db/schema";
import { normalizePlaceType } from "@/lib/normalize-place";

export const runtime = "nodejs";

const placeSchema = z.object({
  guid: z.string().min(1),
  name: z.string().default("Unnamed place"),
  category: z.string().default("Unknown"),
  location: z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
  }),
  country: z.string().optional(),
  verified_at: z.string().datetime().nullable().optional(),
  amenities: z.array(z.string()).optional(),
  open: z.string().nullable().optional(),
}).passthrough();

const bodySchema = z.object({ places: z.array(placeSchema).min(1).max(5000) });

export async function POST(request: NextRequest) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid import payload", details: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const db = getDb();
    const mappedRows = parsed.data.places.map((place) => ({
      guid: place.guid,
      name: place.name,
      category: place.category,
      normalizedType: normalizePlaceType(place.name, place.category),
      latitude: place.location.latitude,
      longitude: place.location.longitude,
      country: place.country ?? null,
      verifiedAt: place.verified_at ? new Date(place.verified_at) : null,
      amenities: place.amenities ?? [],
      openStatus: place.open ?? null,
      sourcePayload: place as Record<string, unknown>,
      sourceUpdatedAt: place.verified_at ? new Date(place.verified_at) : null,
    }));

    const rows = [...new Map(mappedRows.map((row) => [row.guid, row])).values()];
    let imported = 0;
    for (let offset = 0; offset < rows.length; offset += 100) {
      const batch = rows.slice(offset, offset + 100);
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
      imported += batch.length;
    }

    return NextResponse.json({ imported, uniqueInPayload: rows.length });
  } catch (error) {
    return NextResponse.json({
      error: "Could not save places to the database",
      detail: error instanceof Error ? error.message : "Unknown database error",
    }, { status: 503 });
  }
}
