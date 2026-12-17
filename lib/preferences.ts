export type PreferenceLevel = "strong" | "prefer" | "neutral" | "avoid" | "exclude";

export type PlaceType = {
  id: string;
  label: string;
  description: string;
  icon: string;
  common: boolean;
};

export const PLACE_TYPES: PlaceType[] = [
  { id: "wild-camping", label: "Wild camping", description: "Remote, informal places to camp", icon: "🏕️", common: true },
  { id: "informal-campsite", label: "Informal campsite", description: "Unofficial and low-cost camping", icon: "⛺", common: true },
  { id: "rest-area", label: "Rest area", description: "Highway and roadside rest stops", icon: "🅿️", common: true },
  { id: "travel-center", label: "Travel center", description: "Truck stops and travel plazas", icon: "🚚", common: true },
  { id: "gym-parking", label: "Gym parking", description: "Gyms and fitness club parking", icon: "🏋️", common: true },
  { id: "retail-parking", label: "Retail parking", description: "Retailers and big-box stores", icon: "🛒", common: true },
  { id: "restaurant-parking", label: "Restaurant parking", description: "Restaurants that allow overnight stays", icon: "🍽️", common: true },
  { id: "rv-park", label: "RV park", description: "Established RV parks and resorts", icon: "🚐", common: false },
  { id: "public-campground", label: "Public campground", description: "National, state, and local campgrounds", icon: "🌲", common: false },
  { id: "private-campground", label: "Private campground", description: "Privately operated campgrounds", icon: "🏕️", common: false },
  { id: "casino", label: "Casino parking", description: "Casino and entertainment parking", icon: "🎰", common: false },
  { id: "church", label: "Church parking", description: "Churches and faith-community lots", icon: "⛪", common: false },
  { id: "street-parking", label: "Street parking", description: "Permitted urban or residential parking", icon: "🚙", common: false },
  { id: "other", label: "Other", description: "Unclassified or miscellaneous locations", icon: "📍", common: false },
];

export const DEFAULT_PREFERENCES: Record<string, PreferenceLevel> = {
  "wild-camping": "prefer",
  "informal-campsite": "prefer",
  "rest-area": "neutral",
  "travel-center": "neutral",
  "gym-parking": "strong",
  "retail-parking": "prefer",
  "restaurant-parking": "neutral",
  "rv-park": "neutral",
  "public-campground": "prefer",
  "private-campground": "neutral",
  casino: "neutral",
  church: "neutral",
  "street-parking": "avoid",
  other: "neutral",
};
