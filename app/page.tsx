"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, MapPin, SlidersHorizontal, TentTree, Route, Clock3 } from "lucide-react";
import { DEFAULT_PREFERENCES, PLACE_TYPES, type PreferenceLevel } from "@/lib/preferences";

export default function HomePage() {
  const [start, setStart] = useState("Orlando, FL");
  const [destination, setDestination] = useState("");
  const [maxHours, setMaxHours] = useState(4);
  const [preferences, setPreferences] = useState(DEFAULT_PREFERENCES);
  const [showAllTypes, setShowAllTypes] = useState(false);

  const enabledCount = useMemo(
    () => Object.values(preferences).filter((level) => level !== "exclude").length,
    [preferences],
  );

  function setLevel(id: string, level: PreferenceLevel) {
    setPreferences((current) => ({ ...current, [id]: level }));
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
            <label className="field-label" htmlFor="start">STARTING POINT</label>
            <div className="field-wrap"><MapPin size={17} /><input id="start" value={start} onChange={(e) => setStart(e.target.value)} placeholder="City, address, or landmark" /></div>
            <div className="route-connector"><span /></div>
            <label className="field-label" htmlFor="destination">DESTINATION</label>
            <div className="field-wrap"><MapPin size={17} /><input id="destination" value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Where do you want to go?" /></div>
            <div className="drive-limit">
              <div><Clock3 size={17} /><span>Max driving per day</span></div>
              <strong>{maxHours} hours</strong>
            </div>
            <input className="range" type="range" min="2" max="10" step="0.5" value={maxHours} onChange={(e) => setMaxHours(Number(e.target.value))} aria-label="Maximum driving hours per day" />
            <button className="primary-button" disabled={!start.trim() || !destination.trim()} onClick={() => alert("Route planning is the next milestone. Your route preferences are ready to use.")}>
              Plan my route <ArrowRight size={17} />
            </button>
            <p className="hint">Route calculation and daily stop suggestions are coming next.</p>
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
        <footer className="footer">Built for the open road <span>·</span> iOverlander data integration in progress</footer>
      </div>
    </main>
  );
}
