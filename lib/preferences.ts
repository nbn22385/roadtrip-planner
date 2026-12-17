export type PreferenceLevel = "strong" | "prefer" | "neutral" | "avoid" | "exclude";
export type PlaceType = { id: string; label: string; description: string; icon: string; common: boolean };
export const PLACE_TYPES: PlaceType[] = [
{id:"rest-area",label:"Highway rest area",description:"Highway rest stops and welcome centers",icon:"🅿️",common:true},
{id:"travel-center",label:"Travel centers",description:"Love's, Pilot, Flying J, TA and truck stops",icon:"🚚",common:true},
{id:"gym-parking",label:"Gym parking",description:"Planet Fitness and other fitness clubs",icon:"🏋️",common:true},
{id:"retail-parking",label:"Retail parking",description:"Walmart, Bass Pro Shops, Cabela's and similar stores",icon:"🛒",common:true},
{id:"restaurant-parking",label:"Restaurant parking",description:"Cracker Barrel and other restaurants",icon:"🍽️",common:true},
{id:"public-campground",label:"Free campground",description:"Campgrounds tagged as free in OpenStreetMap",icon:"🌲",common:true},
{id:"private-campground",label:"Paid campground",description:"Fee-based and private campgrounds",icon:"🏕️",common:false},
{id:"rv-park",label:"RV park",description:"Established RV parks and resorts",icon:"🚐",common:false},
{id:"casino",label:"Casino parking",description:"Casino and entertainment parking",icon:"🎰",common:false},
{id:"other",label:"Other",description:"Unclassified places",icon:"📍",common:false}
];
export const DEFAULT_PREFERENCES: Record<string, PreferenceLevel> = {
"rest-area":"prefer","travel-center":"prefer","gym-parking":"strong","retail-parking":"prefer","restaurant-parking":"strong","public-campground":"prefer","private-campground":"neutral","rv-park":"neutral",casino:"neutral",other:"neutral"
};