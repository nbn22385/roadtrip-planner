# Road Trip Planner

A campervan road-trip planner that builds day-by-day routes and helps compare overnight stops.

## Development

Requirements: Node.js 20.9+.

```bash
cp .env.example .env.local
npm install
npm run dev
```

Add a Neon pooled PostgreSQL connection string as `DATABASE_URL` in `.env.local`. Optionally set `PHOTON_API_URL` to override the default `https://photon.komoot.io/api/` endpoint. Never commit real credentials.

## Database

The Drizzle schema is in `db/schema.ts`. Generate and apply migrations with:

```bash
npm run db:generate
npm run db:migrate
```

## iOverlander data flow

1. `POST /api/places/collect` accepts a bounding box and optional categories, then recursively subdivides areas that return H3 clusters. Records are deduplicated by `guid`; unresolved cluster areas and request limits are reported.
2. Send the returned `places` array to `POST /api/places/import` to validate, normalize, and upsert records into PostgreSQL.

Example collection request:

```json
{
  "south": 29.5,
  "west": -82.75,
  "north": 29.75,
  "east": -82.5,
  "categories": ["Wild Camping", "Informal Campsite"],
  "maxDepth": 4,
  "maxRequests": 80
}
```

The collector uses the viewport endpoint observed during manual inspection of a logged-in browser session. Its server-side availability is not yet confirmed. If the endpoint requires a session, the collector reports the HTTP failure; it does not attempt to bypass authentication or access controls. Confirm iOverlander's terms and rate limits before running large collections.

The API's observed `last_verified=63113904` parameter is retained from the initial investigation and should be validated against current site behavior.

Place-type normalization is intentionally conservative and keyword-based for now. Review and refine classifications as real records are imported. A listing does not prove that overnight parking is allowed; permission defaults to `unknown`.

## Route planning

The route form uses Photon (OpenStreetMap-based) for debounced location suggestions through `GET /api/geocode`. Select a suggestion to store its label and coordinates; `POST /api/route` sends those coordinates directly to the public OSRM demo service rather than geocoding the text again. The route is displayed with Leaflet/OpenStreetMap tiles and divided into daily segments based on the selected maximum driving time.

The default Photon endpoint is the public Komoot demo service. It is intended for reasonable, occasional use and has no availability guarantee; configure `PHOTON_API_URL` to point to another Photon instance if needed. Search requests are debounced, limited to six suggestions, and briefly cached by the Next.js server. The public OSRM demo is also suitable for an early prototype, not a production SLA. Add OpenStreetMap attribution wherever map/geocoding data is displayed. Daily segment endpoints are estimates apportioned along the route; they are not guaranteed overnight parking locations.

## Current milestones

- [x] Initial Next.js application and configurable place preferences
- [x] Initial PostgreSQL schema for places, trips, trip days, stops, and preferences
- [x] Bounded viewport collector with cluster subdivision and GUID deduplication
- [x] Place import endpoint with normalization and database upsert
- [x] Driving route calculation, interactive map, and daily driving segments
- [ ] Verify collector behavior against the live endpoint
- [ ] Apply schema to Neon and test persistence
- [x] Photon location autocomplete with coordinate-based route requests\n- [x] Search imported places near each day's estimated endpoint and rank by preference and distance
- [x] Automatically collect and cache bounded areas around daily overnight endpoints
- [ ] Expand place collection coverage and refine candidate ranking using road-network detours
- [ ] Persist trips and selected overnight stops


## Overnight suggestions

After route calculation, the app calls `POST /api/places/suggest` for each non-final day. It searches the imported `places` table within 45 straight-line miles of that day's estimated endpoint, excludes place types set to `exclude`, and ranks the remaining results using the configured preference level and distance. Up to five candidates are shown per day, with source links, verification dates, and amenities when available. Choosing a candidate is currently an in-page selection only; trip persistence and road-network detour calculations are later steps.

When the route is planned, the suggestion endpoint now automatically checks small areas around estimated overnight endpoints before searching Neon. Complete areas are cached in the `collection_areas` table for 14 days and reused by later routes when the cached rectangle fully covers the requested search area. Newly discovered records are normalized and upserted into `places` immediately; the user does not need to run the collector/import endpoints manually. To keep source traffic bounded, each route collects at most three new overnight areas, two viewport requests per area, and six iOverlander requests total. Requests are sequential and spaced by at least 1.1 seconds. Fully explored areas are cached for 14 days. Partial results are still imported and temporarily cached for one day to avoid repeatedly querying the same incomplete area. Days beyond the collection budget can still show previously imported places. Collection status and deferred areas are reported in the UI. Candidate proximity is measured from the estimated daily endpoint, not along the road network, and a listing does not establish overnight permission. The public endpoint may reject server-side requests because the observed API was inspected in a logged-in browser session; the app does not bypass authentication or access controls. Confirm iOverlander's terms and rate limits before wider use.
