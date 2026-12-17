"use client";

import { useEffect, useRef, useState } from "react";
import { Crosshair, LoaderCircle, MapPin, Search, X } from "lucide-react";

export type SelectedLocation = {
  label: string;
  latitude: number;
  longitude: number;
};

type PhotonFeature = {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    name?: string;
    street?: string;
    housenumber?: string;
    city?: string;
    district?: string;
    locality?: string;
    state?: string;
    postcode?: string;
    osm_value?: string;
  };
};

function featureLabel(properties: NonNullable<PhotonFeature["properties"]>) {
  const street = [properties.housenumber, properties.street].filter(Boolean).join(" ");
  const locality = properties.city ?? properties.locality ?? properties.district;
  const parts = [properties.name, street, locality, properties.state]
    .filter((part, index, all): part is string => Boolean(part) && all.indexOf(part) === index);
  return parts.join(", ");
}

export default function LocationAutocomplete({
  id,
  label,
  placeholder,
  value,
  onChange,
  bias,
  allowCurrentLocation = false,
}: {
  id: string;
  label: string;
  placeholder: string;
  value: SelectedLocation | null;
  onChange: (location: SelectedLocation | null) => void;
  bias?: { latitude: number; longitude: number } | null;
  allowCurrentLocation?: boolean;
}) {
  const [query, setQuery] = useState(value?.label ?? "");
  const [results, setResults] = useState<SelectedLocation[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [locating, setLocating] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef(0);

  useEffect(() => {
    const trimmed = query.trim();
    if (value?.label === trimmed || trimmed.length < 3) {
      setResults([]);
      setLoading(false);
      return;
    }
    const requestId = ++requestRef.current;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({ q: trimmed });
        if (bias) {
          params.set("lat", String(bias.latitude));
          params.set("lon", String(bias.longitude));
        }
        const response = await fetch(`/api/geocode?${params.toString()}`, { signal: controller.signal });
        const data = await response.json() as { features?: PhotonFeature[]; error?: string };
        if (!response.ok) throw new Error(data.error ?? "Location search failed.");
        if (requestId === requestRef.current) {
          const suggestions = (data.features ?? []).flatMap((feature) => {
            const coordinates = feature.geometry?.coordinates;
            const properties = feature.properties;
            if (!coordinates || !properties || !Number.isFinite(coordinates[0]) || !Number.isFinite(coordinates[1])) return [];
            const label = featureLabel(properties);
            return label ? [{ label, longitude: coordinates[0], latitude: coordinates[1] }] : [];
          });
          setResults(suggestions);
          setOpen(true);
        }
      } catch (cause) {
        if (!controller.signal.aborted && requestId === requestRef.current) {
          setError(cause instanceof Error ? cause.message : "Location search failed.");
          setResults([]);
        }
      } finally {
        if (requestId === requestRef.current) setLoading(false);
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, bias?.latitude, bias?.longitude, value?.label]);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  function useCurrentLocation() {
    if (!navigator.geolocation) {
      setError("Your browser does not support location access.");
      return;
    }
    setLocating(true);
    setError("");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const location = {
          label: "Current location",
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };
        onChange(location);
        setQuery(location.label);
        setResults([]);
        setOpen(false);
        setLocating(false);
      },
      (cause) => {
        setLocating(false);
        setError(cause.code === cause.PERMISSION_DENIED
          ? "Location access was denied. Allow location access in your browser and try again."
          : cause.code === cause.TIMEOUT
            ? "Your location could not be determined in time. Please try again."
            : "Could not determine your current location. Check your device location settings.");
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  }

  function edit(next: string) {
    setQuery(next);
    setOpen(true);
    setError("");
    if (value) onChange(null);
  }

  return (
    <div className="location-field" ref={wrapperRef}>
      <label className="field-label" htmlFor={id}>{label}</label>
      <div className="field-wrap">
        <MapPin size={17} />
        <input
          id={id}
          value={query}
          onChange={(event) => edit(event.target.value)}
          onFocus={() => { if (query.trim().length >= 3 && !value) setOpen(true); }}
          placeholder={placeholder}
          autoComplete="off"
          role="combobox"
          aria-expanded={open && results.length > 0}
          aria-controls={`${id}-suggestions`}
          aria-autocomplete="list"
        />
        {loading ? <LoaderCircle className="spin" size={16} /> : query ? (
          <button type="button" className="clear-location" aria-label={`Clear ${label.toLowerCase()}`} onClick={() => { edit(""); setResults([]); setOpen(false); }}> <X size={15} /> </button>
        ) : <Search size={15} />}
      </div>
      {allowCurrentLocation && (
        <button type="button" className="current-location-button" onClick={useCurrentLocation} disabled={locating}>
          {locating ? <LoaderCircle className="spin" size={14} /> : <Crosshair size={14} />}
          {locating ? "Finding your location…" : "Use current location"}
        </button>
      )}
      {open && results.length > 0 && (
        <ul className="location-suggestions" id={`${id}-suggestions`} role="listbox">
          {results.map((result, index) => (
            <li key={`${result.latitude}:${result.longitude}:${index}`} role="option" aria-selected={false}>
              <button type="button" onClick={() => { onChange(result); setQuery(result.label); setResults([]); setOpen(false); setError(""); }}>
                <MapPin size={15} />
                <span>{result.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && error && <p className="location-error">{error}</p>}
      {!value && query.trim().length > 0 && query.trim().length < 3 && <p className="location-help">Type at least 3 characters to search.</p>}
      {value && <p className="location-selected">Location selected</p>}
    </div>
  );
}
