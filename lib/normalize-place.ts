const rules: Array<[string, RegExp]> = [
  ["gym-parking", /planet fitness|gym|fitness center|fitness club/i],
  ["retail-parking", /walmart|home depot|lowe'?s|cabela'?s|bass pro|retail|shopping center/i],
  ["travel-center", /truck stop|travel center|pilot|flying j|loves travel|ta petro/i],
  ["rest-area", /rest area|welcome center|rest stop|wayside/i],
  ["restaurant-parking", /cracker barrel|restaurant|diner/i],
  ["casino", /casino/i],
  ["church", /church|chapel/i],
  ["public-campground", /national forest|state park|county park|recreation area|corps of engineers/i],
  ["rv-park", /rv park|rv resort/i],
  ["private-campground", /campground|camping resort/i],
];

export function normalizePlaceType(name: string, category: string): string {
  const text = `${name} ${category}`;
  for (const [type, pattern] of rules) {
    if (pattern.test(text)) return type;
  }
  if (/wild camping/i.test(category)) return "wild-camping";
  if (/informal campsite/i.test(category)) return "informal-campsite";
  return "other";
}
