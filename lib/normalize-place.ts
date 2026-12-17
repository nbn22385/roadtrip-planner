const rules: Array<[string, RegExp]> = [
["gym-parking",/planet fitness|gym|fitness center|fitness club/i],
["retail-parking",/walmart|home depot|lowe'?s|cabela'?s|bass pro|retail|department store/i],
["travel-center",/truck stop|travel center|pilot|flying j|love'?s|ta petro|fuel/i],
["rest-area",/rest area|welcome center|rest stop|wayside|services/i],
["restaurant-parking",/cracker barrel|restaurant|diner/i],
["casino",/casino/i],["public-campground",/free campground|national forest|state park|county park|recreation area/i],
["private-campground",/paid campground|campground|camping resort/i]
];
export function normalizePlaceType(name:string,category:string):string{const text=name+" "+category;for(const [type,pattern] of rules)if(pattern.test(text))return type;return "other";}