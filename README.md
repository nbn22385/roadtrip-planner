# Road Trip Planner

An open-source campervan road-trip planner that builds day-by-day driving routes and helps compare overnight options.

## Development

Requirements: Node.js 20.9+.

```bash
cp .env.example .env.local
npm install
npm run dev
```

Configure a Neon PostgreSQL connection as `DATABASE_URL`. Optional service overrides include `PHOTON_API_URL`, `OVERPASS_API_URL`, and routing-provider settings documented in the source. Never commit credentials.

## Route planning

The route form uses Photon (OpenStreetMap-based) for location autocomplete and OSRM for driving routes. Leaflet displays the route and estimated daily segments. Public demo services are suitable for prototypes and reasonable use, not production availability guarantees.

## Overnight discovery

Overnight suggestions use OpenStreetMap data queried through the Overpass API. The first implementation searches around each non-final daily endpoint for mapped highway rest areas, travel services, fuel/travel stops, campgrounds, and selected business categories. Known business brands are recognized when the relevant OSM tags include their names, brands, or operators. Coverage depends on community mapping and is not guaranteed.

Paid campgrounds are disabled by default. The UI has an opt-in control to include fee-based campgrounds in the same ranked list as free options. Free/paid classification is based on the OSM `fee` tag; missing or incomplete tags can cause omissions or misclassification. The app does not infer overnight permission from a business or parking listing. Permission remains `unknown` unless verified independently.

OpenStreetMap data is available under the Open Database License (ODbL). Attribute OpenStreetMap contributors wherever data is displayed. The Overpass public instances have usage policies, capacity limits, and no availability SLA. Keep requests bounded and sequential; for sustained use, consider a self-hosted Overpass instance or another provider with suitable terms.

## Future data providers

The provider boundary is intended to support additional sources such as Recreation.gov RIDB and the National Park Service API. Those integrations should be added using their documented APIs and applicable terms. FreeCampsites.net is not currently queried; its internal endpoint is undocumented and should only be integrated with permission.

## Data and safety notes

- Search radius is measured as straight-line distance from estimated daily endpoints, not driving detour.
- Up to five candidates are shown per non-final day.
- Place preferences rank results and can exclude types.
- A mapped business, parking area, or campground is not proof that overnight stays are allowed. Confirm rules with the property or managing agency before staying.
- The app does not currently persist selected overnight stops.

## Database

The Drizzle schema is in `db/schema.ts`. Generate and apply migrations with:

```bash
npm run db:generate
npm run db:migrate
```
