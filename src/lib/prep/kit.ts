import type { Outlook } from "./weather";

/** Fixed rules that turn the weather and the route into a packing list. */
export interface KitInput {
  outlook: Outlook | null;
  distanceKm: number;
  elevationM: number | null;
  maxGradientPct: number | null;
  surfaceFactor: number;
  /** Predicted hours out on the road, stops included. */
  elapsedHours: number | null;
  /** ISO country code of the event, and whether that is abroad for this rider. */
  country: string;
  abroad: boolean;
  /** Event month, 0 to 11. */
  month: number;
}

export interface KitItem {
  item: string;
  why: string;
}

export interface KitList {
  wear: KitItem[];
  carry: KitItem[];
  bike: KitItem[];
  fuel: KitItem[];
  paperwork: KitItem[];
}

export const KIT_RULES = {
  rainLikely: 0.4,
  rainPossible: 0.2,
  windyKmh: 30,
  hotC: 24,
  bigMountainM: 2500,
  steepPct: 15,
  longDayHours: 8,
  carbsPerHour: [60, 90],
  roughSurface: 1.05,
} as const;

export function kitList(k: KitInput): KitList {
  const R = KIT_RULES;
  const o = k.outlook;
  const wear: KitItem[] = [];
  const carry: KitItem[] = [];
  const bike: KitItem[] = [];
  const fuel: KitItem[] = [];
  const paperwork: KitItem[] = [];
  const typical = o?.kind === "typical";
  const startC = o ? o.lowC : null;
  const deg = (v: number) => `${Math.round(v)}°C`;

  if (o && startC != null) {
    const morning = `${typical ? "Mornings are usually around" : "The start is forecast at"} ${deg(o.lowC)}`;
    if (startC < 4) {
      wear.push({ item: "Thermal base layer and winter jacket", why: `${morning}.` });
      wear.push({ item: "Winter gloves, overshoes and tights", why: "Hands and feet go first in the cold." });
    } else if (startC < 9) {
      wear.push({ item: "Base layer, arm and knee warmers", why: `${morning}, warming to ${deg(o.highC)}.` });
      wear.push({ item: "Gilet and full-finger gloves", why: "Easy to take off and pocket once it warms up." });
    } else if (startC < 14) {
      wear.push({ item: "Arm warmers and a gilet", why: `${morning}, warming to ${deg(o.highC)}.` });
    } else {
      wear.push({ item: "Summer jersey and shorts", why: `${morning} and ${deg(o.highC)} by the afternoon.` });
    }
    if (typical && o.coldestC < o.lowC - 4) {
      wear.push({ item: "A warmer option in the bag", why: `It has been as cold as ${deg(o.coldestC)} on this week in recent years. Decide on the morning.` });
    }
    const wet = `${Math.round(o.rainChance * 100)}% ${typical ? "of days this week have been wet in recent years" : "chance of rain"}`;
    if (o.rainChance >= R.rainLikely) {
      wear.push({ item: "Proper waterproof jacket", why: `${wet}.` });
      wear.push({ item: "Cap under the helmet and clear lenses", why: "Keeps spray out of your eyes." });
      bike.push({ item: "Clip-on rear mudguard", why: "A dry chamois over a long day, and friends behind you." });
    } else if (o.rainChance >= R.rainPossible) {
      carry.push({ item: "Packable rain jacket", why: `${wet}.` });
    }
    if (o.windKmh >= R.windyKmh) {
      bike.push({ item: "Shallow wheels if you have the choice", why: `Wind of ${o.windKmh} km/h${o.gustKmh ? `, gusting ${o.gustKmh}` : ""}. Deep rims are hard work in crosswinds.` });
    }
    if (o.highC >= R.hotC) {
      carry.push({ item: "Sun cream and two large bottles", why: `Up to ${deg(o.highC)}. Aim for a bottle an hour and use every feed station.` });
      fuel.push({ item: "Electrolyte tablets", why: "Replace salt on a hot day." });
    }
  } else {
    wear.push({ item: "Layers you can take off", why: "No weather outlook available, so check a forecast the week before." });
  }

  if ((k.elevationM ?? 0) >= R.bigMountainM) {
    const already = wear.some((w) => /gilet|jacket/i.test(w.item)) || carry.some((c) => /jacket/i.test(c.item));
    if (!already) carry.push({ item: "Gilet or light jacket for the descents", why: `${Math.round(k.elevationM!).toLocaleString("en-GB")} m of climbing means long descents, and it is colder at the top.` });
  }
  if ((k.maxGradientPct ?? 0) >= R.steepPct) {
    bike.push({ item: "Low gears: 34 at the front, 32 or bigger at the back", why: `Ramps reach ${k.maxGradientPct}%. Fit a bigger cassette before the day, not on it.` });
  }
  if (k.surfaceFactor >= R.roughSurface) {
    bike.push({ item: "Tyres of 30 mm or more, at lower pressure", why: "Cobbles and rough roads punish narrow, hard tyres." });
    bike.push({ item: "Double bar tape and tight bottle cages", why: "Saves your hands, and bottles are the first thing cobbles shake loose." });
    carry.push({ item: "A third inner tube", why: "Punctures are common on rough sectors." });
  }
  const darkMonths = k.month <= 2 || k.month >= 9;
  if ((k.elapsedHours ?? 0) >= R.longDayHours || darkMonths) {
    bike.push({ item: "Front and rear lights", why: (k.elapsedHours ?? 0) >= R.longDayHours ? `You are likely to be out for ${Math.round(k.elapsedHours!)} hours or more.` : "Short days at this time of year." });
  }
  bike.push({ item: "Service the bike a week before", why: "New cables, tyres or brake pads need a ride to bed in." });

  carry.push({ item: "Two inner tubes, tyre levers, pump or CO2, multitool", why: "Even with mechanical support on the route, it may be a long wait." });
  carry.push({ item: "Phone, bank card and some cash", why: "For emergencies and the cafe." });

  if (k.elapsedHours) {
    const moving = k.elapsedHours * 0.9;
    const [lo, hi] = R.carbsPerHour;
    fuel.push({
      item: `${Math.round((lo * moving) / 10) * 10} to ${Math.round((hi * moving) / 10) * 10} g of carbohydrate over the day`,
      why: `${lo} to ${hi} g an hour for about ${Math.round(k.elapsedHours)} hours. Carry the first three hours and top up at feed stations.`,
    });
  } else {
    fuel.push({ item: "60 to 90 g of carbohydrate an hour", why: "Start eating in the first hour, not when you feel empty." });
  }
  fuel.push({ item: "Food you have trained with", why: "Event day is not the time to try a new gel." });

  paperwork.push({ item: "Entry confirmation and photo ID", why: "Usually needed to collect your number." });
  if (k.abroad) {
    paperwork.push({ item: "Passport, travel insurance that covers cycling events, and a health card", why: "Check your passport's expiry date now." });
    if (k.country === "FR" || k.country === "IT") {
      paperwork.push({ item: "Medical certificate or racing licence", why: "Many French and Italian events ask for one. Check the organiser's rules well ahead: a doctor's appointment takes time." });
    }
  }
  return { wear, carry, bike, fuel, paperwork };
}
