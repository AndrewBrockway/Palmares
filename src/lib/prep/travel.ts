import { haversineKm } from "../readiness/engine";

/** Rough travel planning from straight-line distance. No routing service is called. */
export interface TravelPlan {
  crowKm: number;
  roadKm: number;
  driveHours: number;
  /** A sea or Channel crossing between home and the event. */
  crossing: boolean;
  mode: "ride" | "drive" | "drive-stay" | "fly-or-drive";
  advice: string[];
  mapsDriveUrl: string;
  mapsTransitUrl: string;
}

export const TRAVEL = {
  roadFactor: 1.3, // roads are longer than the crow flies
  avgKmh: 75,
  rideThereKm: 25,
  dayTripHours: 2.5,
  flyKm: 900,
  crossingHours: 2.5,
} as const;

// Great Britain and Ireland as rough boxes: enough to tell whether a trip crosses water.
const inGB = (lat: number, lng: number) => lat > 49.9 && lat < 60.9 && lng > -6.5 && lng < 1.8 && !(lat < 55.4 && lat > 51.4 && lng < -5.4);
const inIreland = (lat: number, lng: number) => lat > 51.3 && lat < 55.5 && lng > -10.7 && lng <= -5.4;
const island = (lat: number, lng: number) => (inIreland(lat, lng) ? "ireland" : inGB(lat, lng) ? "gb" : "mainland");

export function travelPlan(home: { lat: number; lng: number }, event: { lat: number; lng: number; startTown: string | null }, startHour = 7): TravelPlan {
  const crowKm = haversineKm(home.lat, home.lng, event.lat, event.lng);
  const crossing = island(home.lat, home.lng) !== island(event.lat, event.lng);
  const roadKm = crowKm * TRAVEL.roadFactor;
  const driveHours = roadKm / TRAVEL.avgKmh + (crossing ? TRAVEL.crossingHours : 0);
  const town = event.startTown ?? "the start";
  const advice: string[] = [];
  let mode: TravelPlan["mode"];
  const h = (v: number) => (v < 1 ? `${Math.round(v * 60)} minutes` : v >= 3 ? `${Math.round(v)} hours` : `${(Math.round(v * 2) / 2).toString()} hours`.replace(/^1 hours/, "1 hour"));

  if (crowKm <= TRAVEL.rideThereKm && !crossing) {
    mode = "ride";
    advice.push(`${town} is about ${Math.round(roadKm)} km away: close enough to ride to the start as a warm-up, or a short drive.`);
  } else if (driveHours <= TRAVEL.dayTripHours && !crossing) {
    mode = "drive";
    const leave = startHour - driveHours - 1.25;
    advice.push(`About ${h(driveHours)} by car. Leave by ${Math.floor(leave)}:${String(Math.round((leave % 1) * 60)).padStart(2, "0")} to park, sign on and be ready for a ${startHour}:00 start.`);
    advice.push("Check the organiser's site for event parking: car parks near the start often fill early.");
  } else if (crowKm < TRAVEL.flyKm) {
    mode = "drive-stay";
    advice.push(`About ${h(driveHours)} by car${crossing ? ", including a ferry or Channel Tunnel crossing" : ""}. Travel the day before and stay near ${town}.`);
    advice.push("Book accommodation early. Rooms near big events sell out months ahead and prices climb.");
    if (crossing) advice.push("Book the crossing when you book the room, and check your car insurance and breakdown cover apply abroad.");
  } else {
    mode = "fly-or-drive";
    advice.push(`${Math.round(crowKm).toLocaleString("en-GB")} km away. Flying is quicker, but driving (about ${h(driveHours)} at the wheel, best split over two days) saves boxing the bike.`);
    advice.push("If you fly: book the bike onto the flight when you buy the ticket, use a hard case or well-padded bag, and arrive two days early in case it is delayed.");
    advice.push("Consider hiring a bike at the event, or a tour operator that carries bikes by road.");
  }
  const o = `${home.lat},${home.lng}`;
  const d = `${event.lat},${event.lng}`;
  const maps = (m: string) => `https://www.google.com/maps/dir/?api=1&origin=${o}&destination=${d}&travelmode=${m}`;
  return { crowKm, roadKm, driveHours, crossing, mode, advice, mapsDriveUrl: maps("driving"), mapsTransitUrl: maps("transit") };
}
