"use client";

import { MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap } from "react-leaflet";
import L from "leaflet";
import { useEffect } from "react";

type Day = { dayNumber: number; end: { latitude: number; longitude: number }; driveMinutes: number; isFinalDay: boolean; stopName?: string };
type Candidate = { guid: string; name: string; latitude: number; longitude: number };
type Props = {
  coordinates: [number, number][];
  days: Day[];
  candidates: Record<number, Candidate[]>;
  selectedStops: Record<number, string>;
  onCandidateSelect: (dayNumber: number, guid: string) => void;
};

function FitRoute({ coordinates }: { coordinates: [number, number][] }) {
  const map = useMap();
  useEffect(() => {
    if (coordinates.length) {
      const bounds: [number, number][] = coordinates.map(([longitude, latitude]) => [latitude, longitude]);
      map.fitBounds(bounds, { padding: [35, 35] });
    }
  }, [map, coordinates]);
  return null;
}

const markerIcon = L.divIcon({
  className: "route-marker",
  html: '<span></span>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

function candidateIcon(number: number, selected: boolean) {
  return L.divIcon({
    className: selected ? "candidate-map-marker candidate-map-marker-selected" : "candidate-map-marker",
    html: String(number),
    iconSize: selected ? [32, 32] : [26, 26],
    iconAnchor: selected ? [16, 16] : [13, 13],
  });
}

export default function RouteMap({ coordinates, days, candidates, selectedStops, onCandidateSelect }: Props) {
  const line = coordinates.map(([longitude, latitude]) => [latitude, longitude] as [number, number]);
  const center = line[0] ?? [39, -98];

  return (
    <MapContainer center={center} zoom={5} scrollWheelZoom className="route-map">
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <Polyline positions={line} pathOptions={{ color: "#315e4b", weight: 5, opacity: 0.85 }} />
      {days.map((day) => (
        <Marker key={day.dayNumber} position={[day.end.latitude, day.end.longitude]} icon={markerIcon}>
          <Tooltip direction="top">{day.stopName ?? (day.isFinalDay ? "Destination" : `Day ${day.dayNumber} stop`)} · {Math.floor(day.driveMinutes / 60)}h {day.driveMinutes % 60}m</Tooltip>
        </Marker>
      ))}
      {days.filter((day) => !day.isFinalDay).flatMap((day) => (candidates[day.dayNumber] ?? []).map((candidate, index) => {
        const selected = selectedStops[day.dayNumber] === candidate.guid;
        return (
          <Marker
            key={candidate.guid}
            position={[candidate.latitude, candidate.longitude]}
            icon={candidateIcon(index + 1, selected)}
            eventHandlers={{ click: () => onCandidateSelect(day.dayNumber, candidate.guid) }}
            zIndexOffset={selected ? 1000 : 100}
          >
            <Tooltip direction="top">{candidate.name}{selected ? " · Selected" : ""}</Tooltip>
          </Marker>
        );
      }))}
      <FitRoute coordinates={coordinates} />
    </MapContainer>
  );
}
