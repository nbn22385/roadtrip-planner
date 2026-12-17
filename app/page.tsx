"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, SlidersHorizontal, TentTree, Route, Clock3, LoaderCircle, Navigation, CalendarDays } from "lucide-react";
import { DEFAULT_PREFERENCES, PLACE_TYPES, type PreferenceLevel } from "@/lib/preferences";
import LocationAutocomplete, { type SelectedLocation } from "./location-autocomplete";

const RouteMap = dynamic(() => import("./route-map"), {
  ssr: false,
  loading: () => <div className="map-loading">Loading map…</div>,
});

type RouteResult = {
  start: { label: string };
  destination: { label: string };
  distanceMiles: number;
  durationMinutes: number;
  geometry: { coordinates: [number, number][] };
  days: Array<{
    dayNumber: number;
    start: { latitude: number; longitude: number };
    end: { latitude: number; longitude: number };
    driveMinutes: number;
    distanceMiles: number;
    isFinalDay: boolean;
  }>;
  routingProvider: string;
};
type OvernightCandidate = {
  guid: string; name: string; category: string; normalizedType: string;
  latitude: number; longitude: number; country: string | null;
  verifiedAt: string | null; amenities: string[]; openStatus: string | null;
  overnightPermission: string; distanceMiles: number; preference: PreferenceLevel;
  score: number; cost: string | null; sourceUrl: string;
};

function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  return remaining ? `${hours}h ${remaining}m` : `${hours}h`;
}

export default function HomePage() {
  const [start, setStart] = useState<SelectedLocation | null>(null);
  const [destination, setDestination] = useState<SelectedLocation | null>(null);
  const [maxHours, setMaxHours] = useState(4);
  const [preferences, setPreferences] = useState(DEFAULT_PREFERENCES);
  const [showAllTypes, setShowAllTypes] = useState(false);
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [candidates, setCandidates] = useState<Record<number, OvernightCandidate[]>>({});
  const [candidateError, setCandidateError] = useState("");
  const [collectionMessage, setCollectionMessage] = useState("");
  const [collectionWarning, setCollectionWarning] = useState("");
  const [selectedStops, setSelectedStops] = useState<Record<number, string>>({});

  const enabledCount = useMemo(
    () => Object.values(preferences).filter((level) => level !== "exclude").length,
    [preferences],
  );

  function setLevel(id: string, level: PreferenceLevel) {
    setPreferences((current) => ({ ...current, [id]: level }));
  }

  async function planRoute() {
    setLoading(true);
    setError("");
    setRoute(null);
    setCandidates({});
    setSelectedStops({});
    setCandidateError("");
    setCollectionMessage("");
    setCollectionWarning("");
    try {
      const response = await fetch("/api/route", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ start, destination, maxDriveMinutes: Math.round(maxHours * 60) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not calculate this route.");
      const routeResult = result as RouteResult;
      setRoute(routeResult);
      try {
        const suggestionResponse = await fetch("/api/places/suggest", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ days: routeResult.days, preferences, radiusMiles: 45 }),
        });
        const suggestionData = await suggestionResponse.json() as { days?: Array<{ dayNumber: number; candidates: OvernightCandidate[] }>; error?: string; detail?: string; collection?: { collectedAreas: number; cachedAreas: number; resumedAreas: number; skippedAreas: number; requests: number; placesFound: number; unresolvedClusters: number; pendingAreas: number; warning: string | null; failureReason: string | null } };
        if (!suggestionResponse.ok) {
          const message = suggestionData.detail
            ? `${suggestionData.error ?? "Could not load overnight suggestions."} (${suggestionData.detail})`
            : suggestionData.error ?? "Could not load overnight suggestions.";
          throw new Error(message);
        }
        setCandidates(Object.fromEntries((suggestionData.days ?? []).map((day) => [day.dayNumber, day.candidates])));
        const collection = suggestionData.collection;
        if (collection) {
          const parts = [];
          if (collection.collectedAreas) parts.push(`checked ${collection.collectedAreas} new area${collection.collectedAreas === 1 ? "" : "s"} (${collection.requests} iOverlander requests)`);
          if (collection.resumedAreas) parts.push(`resumed ${collection.resumedAreas} partial area${collection.resumedAreas === 1 ? "" : "s"}`);
          if (collection.cachedAreas) parts.push(`reused ${collection.cachedAreas} completed cached area${collection.cachedAreas === 1 ? "" : "s"}`);
          if (collection.placesFound) parts.push(`found ${collection.placesFound} place record${collection.placesFound === 1 ? "" : "s"}`);
          if (collection.unresolvedClusters) parts.push(`${collection.unresolvedClusters} clustered place(s) still unresolved`);
          if (collection.pendingAreas) parts.push(`${collection.pendingAreas} sub-area(s) queued for the next search`);
          if (collection.failureReason) setCandidateError(`iOverlander collection detail: ${collection.failureReason}`);
          if (collection.skippedAreas) parts.push(`${collection.skippedAreas} area${collection.skippedAreas === 1 ? "" : "s"} deferred by the request limit`);
          setCollectionMessage(parts.join(" · ") || "No new iOverlander collection was needed.");
          if (collection.warning) setCollectionWarning(collection.warning);
        }
      } catch (cause) {
        setCandidateError(cause instanceof Error ? cause.message : "Could not load overnight suggestions.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not calculate this route.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <Link className="brand" href="/" aria-label="Roadtrip Planner home">
          <span className="brand-mark"><Route size={19} /></span>
          <span>roadtrip<span className="brand-light">planner</span></span>
        </Link>
        <span className="topbar-note">A better way to find your next stop</span>
      </header>

      <div className="page-content">
        <section className="intro">
          <div className="eyebrow">YOUR NEXT ADVENTURE STARTS HERE</div>
          <h1>Plan the drive.<br /><span>Find your place to stay.</span></h1>
          <p>Build a comfortable daily route and compare overnight options along the way.</p>
        </section>

        <section className="planner-grid">
          <div className="panel route-panel">
            <div className="panel-heading">
              <div><div className="section-kicker">01 / THE ROUTE</div><h2>Where are you headed?</h2></div>
              <div className="heading-icon"><Route size={20} /></div>
            </div>
            <LocationAutocomplete id="start" label="STARTING POINT" value={start} onChange={setStart} placeholder="Search city, address, or landmark" />
            <div className="route-connector"><span /></div>
            <p className="location-attribution">Location search by Photon · OpenStreetMap contributors</p>
            <LocationAutocomplete id="destination" label="DESTINATION" value={destination} onChange={setDestination} bias={start} placeholder="Search where you want to go" />
            <div className="drive-limit">
              <div><Clock3 size={17} /><span>Max driving per day</span></div>
              <strong>{maxHours} hours</strong>
            </div>
            <input className="range" type="range" min="2" max="10" step="0.5" value={maxHours} onChange={(e) => setMaxHours(Number(e.target.value))} aria-label="Maximum driving hours per day" />
            <button className="primary-button" disabled={!start || !destination || loading} onClick={() => void planRoute()}>
              {loading ? <><LoaderCircle className="spin" size={17} /> Calculating route…</> : <>Plan my route <ArrowRight size={17} /></>}
            </button>
            {error && <p className="error-message" role="alert">{error}</p>}
            <p className="hint">Daily driving time is an estimate based on the selected route.</p>
          </div>

          <div className="panel preference-panel">
            <div className="panel-heading">
              <div><div className="section-kicker">02 / YOUR PREFERENCES</div><h2>What makes a good stop?</h2></div>
              <div className="heading-icon"><SlidersHorizontal size={20} /></div>
            </div>
            <p className="panel-description">Choose the kinds of places you want to see. You can change these for each trip.</p>
            <div className="preference-summary"><span>{enabledCount} place types included</span><span>Customizable</span></div>
            <div className="preference-list">
              {PLACE_TYPES.filter((type) => showAllTypes || type.common).map((type) => (
                <div className="preference-row" key={type.id}>
                  <div className="type-info"><span className="type-emoji">{type.icon}</span><div><strong>{type.label}</strong><small>{type.description}</small></div></div>
                  <select aria-label={type.label + " preference"} value={preferences[type.id] ?? "neutral"} onChange={(e) => setLevel(type.id, e.target.value as PreferenceLevel)}>
                    <option value="strong">Strong</option>
                    <option value="prefer">Prefer</option>
                    <option value="neutral">Neutral</option>
                    <option value="avoid">Avoid</option>
                    <option value="exclude">Exclude</option>
                  </select>
                </div>
              ))}
            </div>
            <button className="text-button" onClick={() => setShowAllTypes((value) => !value)}>
              {showAllTypes ? "Show common types" : "Show all place types"}
            </button>
            <div className="preference-footnote"><TentTree size={16} /> Preferences rank suggestions; they do not guarantee permission to park overnight.</div>
          </div>
        </section>

        {route && (
          <section className="route-results">
            <div className="results-heading">
              <div><div className="section-kicker">03 / YOUR JOURNEY</div><h2>{route.start.label.split(",").slice(0, 2).join(",")} to {route.destination.label.split(",").slice(0, 2).join(",")}</h2></div>
              <div className="route-total"><strong>{route.distanceMiles.toLocaleString()} mi</strong><span>{formatDuration(route.durationMinutes)} driving</span></div>
            </div>
            <div className="map-frame">
              <RouteMap coordinates={route.geometry.coordinates} days={route.days} />
            </div>
            {collectionMessage && <p className="collection-status">{collectionMessage}</p>}
            {collectionWarning && <p className="candidate-note" role="status">{collectionWarning}</p>}
            <div className="day-list">
              {route.days.map((day) => (
                <article className="day-card" key={day.dayNumber}>
                  <div className="day-number"><CalendarDays size={16} /><span>DAY {day.dayNumber}</span></div>
                  <div className="day-distance"><strong>{day.distanceMiles.toLocaleString()} mi</strong><span>{formatDuration(day.driveMinutes)} driving</span></div>
                  <div className="day-stop">
                    <Navigation size={15} />
                    <span>{day.isFinalDay ? "Arrive at destination" : "Suggested overnight area"}</span>
                  </div>
                  {!day.isFinalDay && (
                <div className="candidate-list">
                  {candidateError ? <p className="candidate-note">{candidateError}</p> : (candidates[day.dayNumber] ?? []).length === 0 ? (
                    <p className="candidate-note">No individual places found within 45 miles of this day’s estimated endpoint yet. If clusters remain, another route search can resume the saved collection.</p>
                  ) : (candidates[day.dayNumber] ?? []).map((candidate) => (
                    <div className={"candidate-item " + (selectedStops[day.dayNumber] === candidate.guid ? "candidate-selected" : "")} key={candidate.guid}>
                      <label className="candidate-choice">
                        <input
                          type="radio"
                          name={"overnight-" + day.dayNumber}
                          checked={selectedStops[day.dayNumber] === candidate.guid}
                          onChange={() => setSelectedStops((current) => ({ ...current, [day.dayNumber]: candidate.guid }))}
                        />
                        <span className="candidate-main">
                          <strong>{candidate.name}</strong>
                          <small>{candidate.category} · {candidate.distanceMiles} mi from estimated endpoint</small>
                          <small>{candidate.verifiedAt ? "Verified " + new Date(candidate.verifiedAt).toLocaleDateString() : "Verification date unavailable"} · {candidate.amenities.length ? candidate.amenities.join(", ") : "No amenities listed"}</small>
                        </span>
                      </label>
                      <a href={candidate.sourceUrl} target="_blank" rel="noreferrer">iOverlander ↗</a>
                      {candidate.overnightPermission !== "confirmed" && <span className="permission-note">Overnight permission not confirmed</span>}
                    </div>
                  ))}
                </div>
              )}
                </article>
              ))}
            </div>
            <p className="route-disclaimer">Route and travel times are estimates from OpenStreetMap routing data. Daily segments are evenly apportioned by route duration; actual traffic, stops, and road conditions will vary.</p>
          </section>
        )}
        <footer className="footer">Built for the open road <span>·</span> iOverlander data integration in progress</footer>
      </div>
    </main>
  );
}
