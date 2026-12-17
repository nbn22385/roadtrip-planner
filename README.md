# Road Trip Planner

A campervan road-trip planner that helps build day-by-day routes and choose overnight stops from iOverlander listings.

## Product direction

- Plan a route from a start point to a destination.
- Break the drive into manageable days.
- Discover 3–5 overnight-stop candidates near each day's route, while retaining manual choice.
- Let the traveler configure preferred place types and avoid/exclude unsuitable types.
- Keep source category, normalized place type, verification date, cost, amenities, and permission status as separate data.

## Development

Requirements: Node.js 20.9+.

```bash
npm install
npm run dev
```

Then open http://localhost:3000.

## Data-source notes

The initial iOverlander research uses the viewport endpoint:

`/api/maps/viewport_places.json`

It returns individual `places` for sufficiently small viewports and H3 `clusters` for broader areas. The planned collector must subdivide clustered viewports, deduplicate records by `guid`, retain source fields, and link back to the original iOverlander listing.

The endpoint and its parameters were observed in a logged-in browser session. Before deploying automated collection, confirm iOverlander's current terms, access requirements, and rate limits. Do not bypass authentication or access controls. A listing does not, by itself, prove that overnight parking is permitted.

## Current status

The initial application foundation is being established. Route calculation, live iOverlander collection, candidate scoring, and saved trips are subsequent milestones.
