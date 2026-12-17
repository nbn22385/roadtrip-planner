import type { PreferenceLevel } from "./preferences";

export type IOverlanderCategory = "Wild Camping" | "Informal Campsite" | string;

export type OvernightPlace = {
  guid: string;
  name: string;
  category: IOverlanderCategory;
  location: { latitude: number; longitude: number };
  country?: string;
  verified_at?: string | null;
  amenities?: string[];
  open?: string | null;
  source_url: string;
  normalized_type: string;
  overnight_permission: "confirmed" | "prohibited" | "unknown";
  preference?: PreferenceLevel;
};

export type ViewportPlacesResponse = {
  type: "places" | "clusters";
  resolution: number;
  places: Array<{
    guid: string;
    name: string;
    category: IOverlanderCategory;
    location: { latitude: number; longitude: number };
    country?: string;
    verified_at?: string | null;
    amenities?: string[];
    open?: string | null;
  }>;
  clusters: Array<{ h3: string; count: number }>;
};
