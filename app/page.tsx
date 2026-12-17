"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, SlidersHorizontal, TentTree, Route, Clock3, LoaderCircle, Navigation, CalendarDays, Bookmark, Map, Smartphone, Sun, Moon, Monitor } from "lucide-react";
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
type FinalizedItinerary = {
  distanceMiles: number;
  durationMinutes: number;
  geometry: { coordinates: [number, number][] };
  legs: Array<{ dayNumber: number; start: { latitude: number; longitude: number }; end: { latitude: number; longitude: number }; driveMinutes: number; distanceMiles: number; stopName: string; isFinalDay: boolean }>;
};
type OvernightCandidate = {
  guid: string; name: string; category: string; normalizedType: string;
  latitude: number; longitude: number; country: string | null;
  verifiedAt: string | null; amenities: string[]; openStatus: string | null;
  overnightPermission: string; distanceMiles: number; preference: PreferenceLevel;
  score: number; cost: string | null; sourceUrl: string;
};

type SavedTrip = { id: string; name: string; savedAt: string; start: SelectedLocation; destination: SelectedLocation; minHours: number; maxHours: number; preferences: typeof DEFAULT_PREFERENCES; includePaid: boolean; route: RouteResult; candidates: Record<number, OvernightCandidate[]>; searchedDays?: Record<number, boolean>; selectedStops: Record<number, string>; finalizedItinerary: FinalizedItinerary | null; };

function navigationUrls(start: { latitude: number; longitude: number }, end: { latitude: number; longitude: number }) {
  const origin = `${start.latitude},${start.longitude}`;
  const destination = `${end.latitude},${end.longitude}`;
  return {
    google: `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}&travelmode=driving`,
    apple: `https://maps.apple.com/?saddr=${encodeURIComponent(origin)}&daddr=${encodeURIComponent(destination)}&dirflg=d`,
  };
}

function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  return remaining ? `${hours}h ${remaining}m` : `${hours}h`;
}

export default function HomePage() {
  const [start, setStart] = useState<SelectedLocation | null>(null);
  const [destination, setDestination] = useState<SelectedLocation | null>(null);
  const [minHours, setMinHours] = useState(3);
  const [maxHours, setMaxHours] = useState(4);
  const [preferences, setPreferences] = useState(DEFAULT_PREFERENCES);
  const [showAllTypes, setShowAllTypes] = useState(false);
  const [includePaid, setIncludePaid] = useState(false);
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [retryingDays, setRetryingDays] = useState<Record<number, boolean>>({});
  const [daySearchErrors, setDaySearchErrors] = useState<Record<number, string>>({});
  const [candidates, setCandidates] = useState<Record<number, OvernightCandidate[]>>({});
  const [searchedDays, setSearchedDays] = useState<Record<number, boolean>>({});
  const [collectionMessage, setCollectionMessage] = useState("");
  const [collectionWarning, setCollectionWarning] = useState("");
  const [selectedStops, setSelectedStops] = useState<Record<number, string>>({});
  const [visibleCounts, setVisibleCounts] = useState<Record<number, number>>({});
  const [finalizedItinerary, setFinalizedItinerary] = useState<FinalizedItinerary | null>(null);
  const [finalizing, setFinalizing] = useState(false);
  const [finalizeError, setFinalizeError] = useState("");
  const [savedTrips, setSavedTrips] = useState<SavedTrip[]>([]);
  const [savedTripMessage, setSavedTripMessage] = useState("");
  const [savedTripName, setSavedTripName] = useState("");
  const [showSavedTrips, setShowSavedTrips] = useState(false);
  const [theme, setTheme] = useState<"system" | "light" | "dark">("system");
  const finalizedRef = useRef<HTMLElement | null>(null);
  const routeResultsRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (route) routeResultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [route]);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem("roadtrip-planner-saved-trips");
      if (stored) setSavedTrips(JSON.parse(stored) as SavedTrip[]);
    } catch { /* Ignore unavailable or invalid local saves. */ }
  }, []);

  useEffect(() => {
    const storedTheme = window.localStorage.getItem("roadtrip-planner-theme");
    if (storedTheme === "light" || storedTheme === "dark" || storedTheme === "system") {
      setTheme(storedTheme);
      document.documentElement.dataset.theme = storedTheme;
    } else {
      document.documentElement.dataset.theme = "system";
    }
  }, []);

  function changeTheme(nextTheme: "system" | "light" | "dark") {
    setTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    window.localStorage.setItem("roadtrip-planner-theme", nextTheme);
  }

  function saveCurrentTrip() {
    if (!route || !start || !destination) return;
    const defaultName = `${start.label.split(",")[0]} to ${destination.label.split(",")[0]}`;
    const trip: SavedTrip = {
      id: crypto.randomUUID(), name: savedTripName.trim() || defaultName,
      savedAt: new Date().toISOString(), start, destination, minHours, maxHours,
      preferences, includePaid, route, candidates, searchedDays, selectedStops, finalizedItinerary,
    };
    const updated = [trip, ...savedTrips].slice(0, 30);
    setSavedTrips(updated);
    try {
      window.localStorage.setItem("roadtrip-planner-saved-trips", JSON.stringify(updated));
      setSavedTripMessage("Trip saved on this device.");
      setSavedTripName("");
    } catch {
      setSavedTripMessage("Could not save this trip. Your browser may be out of storage space.");
    }
  }

  function loadSavedTrip(trip: SavedTrip) {
    setStart(trip.start);
    setDestination(trip.destination);
    setMinHours(trip.minHours ?? 3);
    setMaxHours(trip.maxHours);
    setPreferences(trip.preferences);
    setIncludePaid(trip.includePaid);
    setRoute(trip.route);
    setCandidates(trip.candidates);
    setSearchedDays(trip.searchedDays ?? Object.fromEntries(Object.keys(trip.candidates).map((day) => [Number(day), true])));
    setDaySearchErrors({});
    setRetryingDays({});
    setCandidatesLoading(false);
    setSelectedStops(trip.selectedStops);
    setFinalizedItinerary(trip.finalizedItinerary);
    setFinalizeError("");
    setShowSavedTrips(false);
    setSavedTripMessage(`Loaded “${trip.name}”. You can change stops and finalize it again.`);
    window.setTimeout(() => routeResultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
  }

  function deleteSavedTrip(id: string) {
    const updated = savedTrips.filter((trip) => trip.id !== id);
    setSavedTrips(updated);
    window.localStorage.setItem("roadtrip-planner-saved-trips", JSON.stringify(updated));
  }

  const enabledCount = useMemo(
    () => Object.values(preferences).filter((level) => level !== "exclude").length,
    [preferences],
  );

  function setLevel(id: string, level: PreferenceLevel) {
    setPreferences((current) => ({ ...current, [id]: level }));
  }

  function chooseStop(dayNumber: number, guid: string) {
    setSelectedStops((current) => ({ ...current, [dayNumber]: guid }));
    setFinalizedItinerary(null);
    setFinalizeError("");
  }

  async function finalizeItinerary() {
    if (!route) return;
    const requiredDays = route.days.filter((day) => !day.isFinalDay);
    const missingDay = requiredDays.find((day) => !selectedStops[day.dayNumber]);
    if (missingDay) {
      setFinalizeError(`Choose an overnight stop for Day ${missingDay.dayNumber} before finalizing.`);
      return;
    }
    setFinalizing(true);
    setFinalizeError("");
    setFinalizedItinerary(null);
    try {
      const stops = requiredDays.map((day) => {
        const candidate = (candidates[day.dayNumber] ?? []).find((item) => item.guid === selectedStops[day.dayNumber]);
        if (!candidate) throw new Error(`The selected stop for Day ${day.dayNumber} is no longer available. Please select it again.`);
        return { label: candidate.name, latitude: candidate.latitude, longitude: candidate.longitude };
      });
      const response = await fetch("/api/itinerary/route", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ start, destination, stops }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Could not finalize this itinerary.");
      setFinalizedItinerary(body as FinalizedItinerary);
      window.setTimeout(() => finalizedRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    } catch (cause) {
      setFinalizeError(cause instanceof Error ? cause.message : "Could not finalize this itinerary.");
    } finally {
      setFinalizing(false);
    }
  }

  async function retryDaySearch(day: RouteResult["days"][number]) {
    if (!route || day.isFinalDay || candidatesLoading || Object.values(retryingDays).some(Boolean)) return;
    setRetryingDays((current) => ({ ...current, [day.dayNumber]: true }));
    setDaySearchErrors((current) => ({ ...current, [day.dayNumber]: "" }));
    try {
      const response = await fetch("/api/places/suggest", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ days: [day], preferences, radiusMiles: 45, includePaid }) });
      const responseText = await response.text();
      let data: { days?: Array<{ dayNumber: number; candidates: OvernightCandidate[] }>; error?: string; detail?: string; collection?: { provider: string; areasChecked: number; placesImported: number; warnings: string[] } };
      try { data = JSON.parse(responseText) as typeof data; } catch { throw new Error("The overnight search returned an unexpected server response. Please retry."); }
      if (!response.ok) throw new Error(data.detail ? (data.error ?? "Search failed") + " (" + data.detail + ")" : data.error ?? "Search failed. Please retry.");
      const found = data.days?.find((item) => item.dayNumber === day.dayNumber);
      setCandidates((current) => ({ ...current, [day.dayNumber]: found?.candidates ?? [] }));
      setSearchedDays((current) => ({ ...current, [day.dayNumber]: true }));
      if (data.collection?.warnings.length && !(found?.candidates.length)) throw new Error(data.collection.warnings.join(" "));
      setDaySearchErrors((current) => ({ ...current, [day.dayNumber]: "" }));
      setCollectionMessage("Retried Day " + day.dayNumber + " using " + (data.collection?.provider ?? "OpenStreetMap / Overpass") + ".");
    } catch (cause) {
      setDaySearchErrors((current) => ({ ...current, [day.dayNumber]: cause instanceof Error ? cause.message : "Search failed. Please retry." }));
    } finally {
      setRetryingDays((current) => ({ ...current, [day.dayNumber]: false }));
    }
  }

  async function searchNextDay() {
    if (!route || candidatesLoading || Object.values(retryingDays).some(Boolean)) return;
    const nextDay = route.days.find((day) => !day.isFinalDay && !searchedDays[day.dayNumber]);
    if (nextDay) await retryDaySearch(nextDay);
  }

  async function planRoute() {
    setLoading(true);
    setError("");
    setRoute(null);
    setFinalizedItinerary(null);
    setFinalizeError("");
    setCandidates({});
    setSearchedDays({});
    setSelectedStops({});
    setVisibleCounts({});
    setDaySearchErrors({});
    setRetryingDays({});
    setCandidatesLoading(false);
    setCollectionMessage("");
    setCollectionWarning("");
    try {
      const response = await fetch("/api/route", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ start, destination, minDriveMinutes: Math.round(minHours * 60), maxDriveMinutes: Math.round(maxHours * 60) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not calculate this route.");
      const routeResult = result as RouteResult;
      setRoute(routeResult);
      const firstOvernightDay = routeResult.days.find((day) => !day.isFinalDay);
      if (firstOvernightDay) {
        setCandidatesLoading(true);
        setRetryingDays((current) => ({ ...current, [firstOvernightDay.dayNumber]: true }));
      }
      try {
        if (!firstOvernightDay) return;
        const suggestionResponse = await fetch("/api/places/suggest", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ days: [firstOvernightDay], preferences, radiusMiles: 45, includePaid }),
        });
        const suggestionBody = await suggestionResponse.text();
        let suggestionData: { days?: Array<{ dayNumber: number; candidates: OvernightCandidate[] }>; error?: string; detail?: string; collection?: { provider: string; areasChecked: number; placesImported: number; warnings: string[] } };
        try {
          suggestionData = JSON.parse(suggestionBody) as typeof suggestionData;
        } catch {
          throw new Error(`Overnight search returned an unexpected server response (HTTP ${suggestionResponse.status}). The route was calculated, but nearby places could not be loaded. Try again shortly.`);
        }
        if (!suggestionResponse.ok) {
          const message = suggestionData.detail
            ? `${suggestionData.error ?? "Could not load overnight suggestions."} (${suggestionData.detail})`
            : suggestionData.error ?? "Could not load overnight suggestions.";
          throw new Error(message);
        }
        const returnedDays = suggestionData.days ?? [];
        setCandidates(Object.fromEntries(returnedDays.map((day) => [day.dayNumber, day.candidates])));
        setSearchedDays(Object.fromEntries(returnedDays.map((day) => [day.dayNumber, true])));
        const collection = suggestionData.collection;
        if (collection?.warnings.length) {
          setDaySearchErrors(Object.fromEntries(returnedDays.filter((day) => day.candidates.length === 0).map((day) => [day.dayNumber, collection.warnings.join(" ")])));
        }
        if (collection) {
          setCollectionMessage("Searched " + collection.areasChecked + " nearby area(s) using " + collection.provider + "; imported or refreshed " + collection.placesImported + " place(s).");
          if (collection.warnings.length) setCollectionWarning(collection.warnings.join(" "));
        }
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : "Could not load overnight suggestions.";
        if (firstOvernightDay) setDaySearchErrors({ [firstOvernightDay.dayNumber]: message });
      } finally {
        setCandidatesLoading(false);
        if (firstOvernightDay) setRetryingDays((current) => ({ ...current, [firstOvernightDay.dayNumber]: false }));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not calculate this route.");
    } finally {
      setLoading(false);
    }
  }

  const overnightDays = route?.days.filter((day) => !day.isFinalDay) ?? [];
  const searchedCount = overnightDays.filter((day) => searchedDays[day.dayNumber]).length;
  const remainingCount = overnightDays.length - searchedCount;
  const nextUnsearchedDay = overnightDays.find((day) => !searchedDays[day.dayNumber]);
  const searchInProgress = candidatesLoading || Object.values(retryingDays).some(Boolean);

  return (
    <main className="app-shell">
      <header className="topbar">
        <Link className="brand" href="/" aria-label="Roadtrip Planner home">
          <span className="brand-mark"><Route size={19} /></span>
          <span>roadtrip<span className="brand-light">planner</span></span>
        </Link>
        <span className="topbar-note">A better way to find your next stop</span>
        <label className="theme-picker" aria-label="Color theme">
          {theme === "light" ? <Sun size={14} /> : theme === "dark" ? <Moon size={14} /> : <Monitor size={14} />}
          <select value={theme} onChange={(event) => changeTheme(event.target.value as "system" | "light" | "dark")} aria-label="Choose color theme">
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        <button className="saved-trips-toggle" onClick={() => setShowSavedTrips((value) => !value)}>
          <Bookmark size={15} /> Saved trips{savedTrips.length ? ` (${savedTrips.length})` : ""}
        </button>
      </header>

      <div className="page-content">
        {showSavedTrips && (
          <section className="saved-trips-panel">
            <div className="saved-trips-heading"><strong>Your saved trips</strong><button className="text-button" onClick={() => setShowSavedTrips(false)}>Close</button></div>
            {savedTrips.length === 0 ? <p>No saved trips on this device yet. Plan a route and save it to return to it later.</p> : savedTrips.map((trip) => (
              <div className="saved-trip-row" key={trip.id}>
                <button className="saved-trip-load" onClick={() => loadSavedTrip(trip)}><strong>{trip.name}</strong><small>{new Date(trip.savedAt).toLocaleDateString()} · {trip.finalizedItinerary ? "Finalized itinerary" : "Route in progress"}</small></button>
                <button className="saved-trip-delete" aria-label={`Delete ${trip.name}`} onClick={() => deleteSavedTrip(trip.id)}>Delete</button>
              </div>
            ))}
          </section>
        )}

        <section className="planner-grid">
          <div className="panel route-panel">
            <div className="panel-heading">
              <div><div className="section-kicker">01 / THE ROUTE</div><h2>Where are you headed?</h2></div>
              <div className="heading-icon"><Route size={20} /></div>
            </div>
            <LocationAutocomplete id="start" label="STARTING POINT" value={start} onChange={setStart} allowCurrentLocation placeholder="Search city, address, or landmark" />
            <div className="route-connector"><span /></div>
            <p className="location-attribution">Location search by Photon · OpenStreetMap contributors</p>
            <LocationAutocomplete id="destination" label="DESTINATION" value={destination} onChange={setDestination} bias={start} placeholder="Search where you want to go" />
            <div className="drive-limit">
              <div><Clock3 size={17} /><span>Daily driving range</span></div>
              <strong>{minHours}–{maxHours} hours</strong>
            </div>
            <label className="drive-range-label">Minimum preferred</label>
            <input className="range" type="range" min="2" max="10" step="0.5" value={minHours} onChange={(e) => setMinHours(Math.min(Number(e.target.value), maxHours))} aria-label="Minimum preferred driving hours per day" />
            <label className="drive-range-label">Maximum per day</label>
            <input className="range" type="range" min="2" max="10" step="0.5" value={maxHours} onChange={(e) => setMaxHours(Math.max(Number(e.target.value), minHours))} aria-label="Maximum driving hours per day" />
            <button className="primary-button" disabled={!start || !destination || loading} onClick={() => void planRoute()}>
              {loading ? <><LoaderCircle className="spin" size={17} /> Calculating route…</> : <>Plan my route <ArrowRight size={17} /></>}
            </button>
            {error && <p className="error-message" role="alert">{error}</p>}
            <p className="hint">The planner aims for days within this range. The final day may be shorter.</p>
          </div>

          <div className="panel preference-panel">
            <div className="panel-heading">
              <div><div className="section-kicker">02 / YOUR PREFERENCES</div><h2>What makes a good stop?</h2></div>
              <div className="heading-icon"><SlidersHorizontal size={20} /></div>
            </div>
            <p className="panel-description">Choose the kinds of places you want to see. Paid campgrounds are optional and off by default.</p>
            <label className="paid-toggle"><input type="checkbox" checked={includePaid} onChange={(event) => setIncludePaid(event.target.checked)} /> Include paid campgrounds</label>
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
          <section className="route-results" ref={routeResultsRef}>
            <div className="results-heading">
              <div><div className="section-kicker">03 / YOUR JOURNEY</div><h2>{route.start.label.split(",").slice(0, 2).join(",")} to {route.destination.label.split(",").slice(0, 2).join(",")}</h2></div>
              <div className="route-total"><strong>{route.distanceMiles.toLocaleString()} mi</strong><span>{formatDuration(route.durationMinutes)} driving</span></div>
            </div>
            <div className="map-frame">
              <RouteMap coordinates={route.geometry.coordinates} days={route.days} candidates={Object.fromEntries(Object.entries(candidates).map(([day, items]) => [day, items.slice(0, visibleCounts[Number(day)] ?? 5)]))} selectedStops={selectedStops} onCandidateSelect={chooseStop} />
            </div>
            {candidatesLoading && <div className="overnight-search-banner" role="status"><LoaderCircle className="spin" size={20} /><div><strong>Finding overnight destinations</strong><span>Searching the first overnight area only. You can search the remaining days when you’re ready.</span></div></div>}
            {overnightDays.length > 0 && (
              <section className="search-progress" aria-label="Overnight search progress">
                <div className="search-progress-heading"><div><strong>Overnight search progress</strong><span>{searchedCount} of {overnightDays.length} areas searched</span></div><strong className="search-progress-count">{Math.round((searchedCount / overnightDays.length) * 100)}%</strong></div>
                <div className="search-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={overnightDays.length} aria-valuenow={searchedCount}><span style={{ width: `${(searchedCount / overnightDays.length) * 100}%` }} /></div>
                <div className="search-progress-footer"><span>{remainingCount} {remainingCount === 1 ? "day" : "days"} remaining</span>{nextUnsearchedDay ? <button className="retry-search-button" disabled={searchInProgress} onClick={() => void searchNextDay()}>{searchInProgress ? <><LoaderCircle className="spin" size={14} /> Searching…</> : <>Search next day · Day {nextUnsearchedDay.dayNumber} <ArrowRight size={14} /></>}</button> : <span className="search-complete">All overnight areas searched</span>}</div>
              </section>
            )}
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
                  {retryingDays[day.dayNumber] ? <div className="day-searching" role="status"><LoaderCircle className="spin" size={16} /><span>Searching Day {day.dayNumber} for overnight destinations…</span></div> : daySearchErrors[day.dayNumber] ? <div className="day-search-failed"><p>{daySearchErrors[day.dayNumber]}</p><button className="retry-search-button" disabled={searchInProgress} onClick={() => void retryDaySearch(day)}><ArrowRight size={14} /> Retry Day {day.dayNumber}</button></div> : !searchedDays[day.dayNumber] ? <div className="day-search-prompt"><p>Search this area when you’re ready. Only one day is searched per request.</p><button className="retry-search-button" disabled={searchInProgress} onClick={() => void retryDaySearch(day)}><ArrowRight size={14} /> Search Day {day.dayNumber}</button></div> : (candidates[day.dayNumber] ?? []).length === 0 ? (
                    <p className="candidate-note">No matching overnight places were returned within 45 miles of this day’s estimated endpoint. The current OpenStreetMap search has limited coverage, so this does not mean there are no suitable places nearby.</p>
                  ) : (candidates[day.dayNumber] ?? []).slice(0, visibleCounts[day.dayNumber] ?? 5).map((candidate, index) => (
                    <div className={"candidate-item " + (selectedStops[day.dayNumber] === candidate.guid ? "candidate-selected" : "")} key={candidate.guid}>
                      <label className="candidate-choice">
                        <input
                          type="radio"
                          name={"overnight-" + day.dayNumber}
                          checked={selectedStops[day.dayNumber] === candidate.guid}
                          onChange={() => chooseStop(day.dayNumber, candidate.guid)}
                        />
                        <span className="candidate-main">
                          <strong><span className="candidate-index">{index + 1}</span>{candidate.name}</strong>
                          <small>{candidate.category} · {candidate.distanceMiles} mi from estimated endpoint{candidate.cost ? " · " + candidate.cost : ""}</small>
                        </span>
                      </label>
                      <a href={candidate.sourceUrl} target="_blank" rel="noreferrer">OpenStreetMap ↗</a>
                    </div>
                  ))}
                  {(candidates[day.dayNumber] ?? []).length > (visibleCounts[day.dayNumber] ?? 5) && (
                    <button className="text-button candidate-more" onClick={() => setVisibleCounts((current) => ({ ...current, [day.dayNumber]: Math.min((current[day.dayNumber] ?? 5) + 5, (candidates[day.dayNumber] ?? []).length) }))}>
                      Show {Math.min(5, (candidates[day.dayNumber] ?? []).length - (visibleCounts[day.dayNumber] ?? 5))} more options ({(candidates[day.dayNumber] ?? []).length - (visibleCounts[day.dayNumber] ?? 5)} remaining)
                    </button>
                  )}
                  {(visibleCounts[day.dayNumber] ?? 5) > 5 && (
                    <button className="text-button candidate-more" onClick={() => setVisibleCounts((current) => ({ ...current, [day.dayNumber]: 5 }))}>Show fewer options</button>
                  )}
                </div>
              )}
                </article>
              ))}
            </div>
            <div className="finalize-panel">
              <div>
                <strong>Ready to build your itinerary?</strong>
                <p>Select one overnight stop for each driving day. We&apos;ll route the trip through those exact locations.</p>
              </div>
              <button className="primary-button finalize-button" disabled={finalizing || candidatesLoading || Object.values(retryingDays).some(Boolean) || route.days.some((day) => !day.isFinalDay && !selectedStops[day.dayNumber])} onClick={() => void finalizeItinerary()}>
                {finalizing ? <><LoaderCircle className="spin" size={17} /> Recalculating route…</> : <>Finalize itinerary <ArrowRight size={17} /></>}
              </button>
              {finalizeError && <p className="error-message" role="alert">{finalizeError}</p>}
            </div>
            <p className="route-disclaimer">Route and travel times are estimates from OpenStreetMap routing data. Daily segments are evenly apportioned by route duration until you finalize your selected overnight stops.</p>
          </section>
        )}

        {finalizedItinerary && (
          <section className="route-results finalized-results" ref={finalizedRef}>
            <div className="results-heading">
              <div><div className="section-kicker">04 / FINALIZED ITINERARY</div><h2>Your route, with selected stops</h2></div>
              <div className="route-total"><strong>{finalizedItinerary.distanceMiles.toLocaleString()} mi</strong><span>{formatDuration(finalizedItinerary.durationMinutes)} total driving</span></div>
            </div>
            <div className="map-frame">
              <RouteMap coordinates={finalizedItinerary.geometry.coordinates} days={finalizedItinerary.legs} candidates={{}} selectedStops={{}} onCandidateSelect={() => undefined} />
            </div>
            <div className="day-list finalized-day-list">
              {finalizedItinerary.legs.map((leg) => (
                <article className="day-card finalized-day-card" key={leg.dayNumber}>
                  <div className="day-number"><CalendarDays size={16} /><span>DAY {leg.dayNumber}</span></div>
                  <div className="day-distance"><strong>{leg.distanceMiles.toLocaleString()} mi</strong><span>{formatDuration(leg.driveMinutes)} driving</span></div>
                  <div className="final-stop-name"><Navigation size={15} /><strong>{leg.stopName}</strong></div>
                  <small className="final-stop-caption">{leg.isFinalDay ? "Destination" : "Selected overnight stop"}</small>
                  <div className="navigation-actions">
                    <a href={navigationUrls(leg.start, leg.end).google} target="_blank" rel="noreferrer"><Map size={14} /> Google Maps</a>
                    <a href={navigationUrls(leg.start, leg.end).apple} target="_blank" rel="noreferrer"><Smartphone size={14} /> Apple Maps</a>
                  </div>
                </article>
              ))}
            </div>
            <div className="save-trip-panel">
              <div><strong>Save this trip</strong><p>Keep the route and selected stops so you can return and edit them later on this device.</p></div>
              <div className="save-trip-controls"><input aria-label="Trip name" placeholder={`${start?.label.split(",")[0] ?? "My"} to ${destination?.label.split(",")[0] ?? "destination"}`} value={savedTripName} onChange={(event) => setSavedTripName(event.target.value)} /><button className="primary-button save-trip-button" onClick={saveCurrentTrip}><Bookmark size={15} /> Save trip</button></div>
              {savedTripMessage && <p className="saved-trip-message" role="status">{savedTripMessage}</p>}
            </div>
            <p className="route-disclaimer">These daily distances and times are recalculated between your selected stops using OSRM. Overnight permission and site availability are not verified; confirm with the property before staying.</p>
          </section>
        )}
        <footer className="footer">Built for the open road <span>·</span> OpenStreetMap data · verify overnight permission before staying</footer>
      </div>
    </main>
  );
}
