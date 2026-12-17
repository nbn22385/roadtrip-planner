import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { places } from "@/db/schema";
import { normalizePlaceType } from "@/lib/normalize-place";
type Element = { type: "node" | "way" | "relation"; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> };
const endpoints = [
 process.env.OVERPASS_API_URL,
 "https://overpass.private.coffee/api/interpreter",
 "https://ovp.dresel.systems/api-na/interpreter",
 "https://overpass-api.de/api/interpreter",
].filter((value, index, all): value is string => Boolean(value) && all.indexOf(value) === index);
const chainPattern = /cracker barrel|planet fitness|walmart|bass pro|cabela|love.?s|pilot|flying j|ta petro/i;
const delay = () => new Promise((resolve) => setTimeout(resolve, 1100));
export async function collectOsmPlaces(db: ReturnType<typeof getDb>, days: Array<{ end: { latitude: number; longitude: number }; isFinalDay: boolean }>, radiusMiles: number, includePaid: boolean) {
 let requests = 0, imported = 0; const warnings: string[] = [];
 // Keep provider retries comfortably inside the Vercel function time limit.
 const deadline = Date.now() + 42_000;
 await db.execute(sql`CREATE TABLE IF NOT EXISTS places (guid text PRIMARY KEY, name text NOT NULL, category text NOT NULL, normalized_type text NOT NULL DEFAULT 'other', latitude real NOT NULL, longitude real NOT NULL, country text, verified_at timestamptz, amenities jsonb NOT NULL DEFAULT '[]'::jsonb, open_status text, overnight_permission text NOT NULL DEFAULT 'unknown', source_payload jsonb NOT NULL DEFAULT '{}'::jsonb, imported_at timestamptz NOT NULL DEFAULT now(), source_updated_at timestamptz)`);
 for (const day of days.filter((item) => !item.isFinalDay).slice(0, 3)) {
  if (Date.now() >= deadline) {
   warnings.push("Stopped the Overpass search early to stay within the server time limit; some route areas were not searched.");
   break;
  }
  if (requests && deadline - Date.now() > 1_500) await delay();
  const radius = Math.round(radiusMiles * 1609.344), lat = day.end.latitude, lon = day.end.longitude;
  const filters = ["[highway=rest_area]","[highway=services]","[amenity=fuel]","[tourism=camp_site]","[tourism=caravan_site]","[leisure=fitness_centre]","[shop=department_store]","[shop=supermarket]","[shop=sports]","[amenity=restaurant]"];
  const selectors = ["node","way"].flatMap((kind) => filters.map((filter) => kind + "(around:" + radius + "," + lat + "," + lon + ")" + filter + ";"));
  const query = "[out:json][timeout:12];(" + selectors.join("") + ");out center tags;";
  try {
   let payload: { elements?: Element[] } | null = null;
   const endpointErrors: string[] = [];
   for (const url of endpoints) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 500) {
     endpointErrors.push("Search time budget reached before all providers could be tried");
     break;
    }
    try {
     requests++;
     const response = await fetch(url,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded","Accept":"application/json","User-Agent":"RoadtripPlanner/0.3 (open source road trip planner)"},body:new URLSearchParams({data:query}),cache:"no-store",signal:AbortSignal.timeout(Math.min(8500, remainingMs))});
     const host = new URL(url).host;
     const contentType = response.headers.get("content-type") ?? "";
     const bodyText = await response.text();
     if (!response.ok) {
      endpointErrors.push(host + " returned HTTP " + response.status);
      continue;
     }
     // Some Overpass instances return an XML/HTML overload page with HTTP 200.
     // Treat that as a provider failure and continue to the next endpoint.
     if (!contentType.toLowerCase().includes("json") || !bodyText.trimStart().startsWith("{")) {
      const format = bodyText.trimStart().startsWith("<?xml") || contentType.includes("xml")
       ? "XML error response"
       : "non-JSON response";
      endpointErrors.push(host + " returned " + format + " (provider may be overloaded)");
      continue;
     }
     try {
      payload = JSON.parse(bodyText) as { elements?: Element[] };
     } catch {
      endpointErrors.push(host + " returned invalid JSON");
      continue;
     }
     break;
    } catch (error) {
     endpointErrors.push(new URL(url).host + ": " + (error instanceof Error ? error.message : "request failed"));
    }
   }
   if (!payload) {
    warnings.push("All Overpass providers failed (" + endpointErrors.join("; ") + ").");
    continue;
   }
   const rows = (payload.elements ?? []).flatMap((el) => {
    const tags = el.tags ?? {}, name = tags.name ?? tags.brand ?? tags.operator ?? "", latitude = el.lat ?? el.center?.lat, longitude = el.lon ?? el.center?.lon;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return [];
    const campground = tags.tourism === "camp_site" || tags.tourism === "caravan_site", fee = (tags.fee ?? "").toLowerCase();
    const rest = tags.highway === "rest_area" || tags.highway === "services";
    const chain = chainPattern.test(name + " " + (tags.brand ?? "") + " " + (tags.operator ?? ""));
    const fuel = tags.amenity === "fuel" && chain;
    if (!(rest || fuel || (campground && (fee === "no" || includePaid)) || (chain && (tags.amenity === "restaurant" || tags.leisure === "fitness_centre" || ["department_store","supermarket","sports"].includes(tags.shop ?? ""))))) return [];
    const type = campground ? (fee === "no" ? "public-campground" : "private-campground") : normalizePlaceType(name,[tags.amenity,tags.highway,tags.leisure,tags.shop].filter(Boolean).join(" "));
    const sourceUrl = "https://www.openstreetmap.org/" + el.type + "/" + el.id;
    const amenities = ["toilets","shower","drinking_water","internet_access","electricity"].filter((key) => tags[key]).map((key) => key + ": " + tags[key]);
    return [{guid:"osm-" + el.type + "-" + el.id,name:name || (rest ? "Highway rest area" : fuel ? "Fuel / travel stop" : "Campground"),category:campground ? (fee === "no" ? "Free campground" : fee === "yes" ? "Paid campground" : "Campground (fee unknown)") : rest ? "Highway rest area" : fuel ? "Travel center" : "Known business",normalizedType:type,latitude:latitude!,longitude:longitude!,country:null,verifiedAt:null,amenities,openStatus:tags.opening_hours ?? null,overnightPermission:"unknown",sourcePayload:{source:"openstreetmap",tags,sourceUrl},sourceUpdatedAt:null}];
   });
   for (let i=0;i<rows.length;i+=100) { const batch=rows.slice(i,i+100); if(batch.length) await db.insert(places).values(batch).onConflictDoUpdate({target:places.guid,set:{name:sql`excluded.name`,category:sql`excluded.category`,normalizedType:sql`excluded.normalized_type`,latitude:sql`excluded.latitude`,longitude:sql`excluded.longitude`,amenities:sql`excluded.amenities`,openStatus:sql`excluded.open_status`,sourcePayload:sql`excluded.source_payload`,importedAt:new Date()}}); imported+=batch.length; }
  } catch(error) { warnings.push(error instanceof Error ? "OpenStreetMap lookup failed: " + error.message : "OpenStreetMap lookup failed."); }
 }
 return {provider:"OpenStreetMap / Overpass",areasChecked:requests,placesImported:imported,warnings};
}