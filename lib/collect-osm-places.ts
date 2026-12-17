import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { places } from "@/db/schema";
import { normalizePlaceType } from "@/lib/normalize-place";
type Element = { type: "node" | "way" | "relation"; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> };
const endpoint = process.env.OVERPASS_API_URL ?? "https://overpass-api.de/api/interpreter";
const chainPattern = /cracker barrel|planet fitness|walmart|bass pro|cabela|love.?s|pilot|flying j|ta petro/i;
const delay = () => new Promise((resolve) => setTimeout(resolve, 1100));
export async function collectOsmPlaces(db: ReturnType<typeof getDb>, days: Array<{ end: { latitude: number; longitude: number }; isFinalDay: boolean }>, radiusMiles: number, includePaid: boolean) {
 let requests = 0, imported = 0; const warnings: string[] = [];
 for (const day of days.filter((item) => !item.isFinalDay).slice(0, 3)) {
  if (requests) await delay();
  const radius = Math.round(radiusMiles * 1609.344), lat = day.end.latitude, lon = day.end.longitude;
  const selectors = ["node[highway=rest_area]","way[highway=rest_area]","node[highway=services]","way[highway=services]","node[amenity=fuel]","way[amenity=fuel]","node[tourism=camp_site]","way[tourism=camp_site]","node[tourism=caravan_site]","way[tourism=caravan_site]","node[leisure=fitness_centre]","way[leisure=fitness_centre]","node[shop=department_store]","way[shop=department_store]","node[shop=supermarket]","way[shop=supermarket]","node[shop=sports]","way[shop=sports]","node[amenity=restaurant]","way[amenity=restaurant]"];
  const query = "[out:json][timeout:20];(" + selectors.map((s) => s + "(around:" + radius + "," + lat + "," + lon + ");").join("") + ");out center tags;";
  try {
   const response = await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded","Accept":"application/json","User-Agent":"RoadtripPlanner/0.2 (open source project)"},body:new URLSearchParams({data:query}),cache:"no-store",signal:AbortSignal.timeout(25000)}); requests++;
   if (!response.ok) { warnings.push("Overpass returned HTTP " + response.status + "."); continue; }
   const payload = await response.json() as { elements?: Element[] };
   const rows = (payload.elements ?? []).flatMap((el) => {
    const tags = el.tags ?? {}, name = tags.name ?? tags.brand ?? tags.operator ?? "", latitude = el.lat ?? el.center?.lat, longitude = el.lon ?? el.center?.lon;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return [];
    const campground = tags.tourism === "camp_site" || tags.tourism === "caravan_site", fee = (tags.fee ?? "").toLowerCase();
    const rest = tags.highway === "rest_area" || tags.highway === "services", fuel = tags.amenity === "fuel";
    const chain = chainPattern.test(name + " " + (tags.brand ?? "") + " " + (tags.operator ?? ""));
    if (!(rest || fuel || (campground && (fee === "no" || includePaid)) || (chain && (tags.amenity === "restaurant" || tags.leisure === "fitness_centre" || ["department_store","supermarket","sports"].includes(tags.shop ?? ""))))) return [];
    const type = campground ? (fee === "no" ? "public-campground" : "private-campground") : normalizePlaceType(name,[tags.amenity,tags.highway,tags.leisure,tags.shop].filter(Boolean).join(" "));
    const sourceUrl = "https://www.openstreetmap.org/" + el.type + "/" + el.id;
    const amenities = ["toilets","shower","drinking_water","internet_access","electricity"].filter((key) => tags[key]).map((key) => key + ": " + tags[key]);
    return [{guid:"osm-" + el.type + "-" + el.id,name:name || (rest ? "Highway rest area" : fuel ? "Fuel / travel stop" : "Campground"),category:campground ? (fee === "no" ? "Free campground" : "Paid campground") : rest ? "Highway rest area" : fuel ? "Travel center" : "Known business",normalizedType:type,latitude:latitude!,longitude:longitude!,country:null,verifiedAt:null,amenities,openStatus:tags.opening_hours ?? null,overnightPermission:"unknown",sourcePayload:{source:"openstreetmap",tags,sourceUrl},sourceUpdatedAt:null}];
   });
   for (let i=0;i<rows.length;i+=100) { const batch=rows.slice(i,i+100); if(batch.length) await db.insert(places).values(batch).onConflictDoUpdate({target:places.guid,set:{name:sql`excluded.name`,category:sql`excluded.category`,normalizedType:sql`excluded.normalized_type`,latitude:sql`excluded.latitude`,longitude:sql`excluded.longitude`,amenities:sql`excluded.amenities`,openStatus:sql`excluded.open_status`,sourcePayload:sql`excluded.source_payload`,importedAt:new Date()}}); imported+=batch.length; }
  } catch(error) { warnings.push(error instanceof Error ? "OpenStreetMap lookup failed: " + error.message : "OpenStreetMap lookup failed."); }
 }
 return {provider:"OpenStreetMap / Overpass",areasChecked:requests,placesImported:imported,warnings};
}