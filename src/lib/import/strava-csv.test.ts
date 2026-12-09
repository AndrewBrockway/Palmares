import { describe, expect, it } from "vitest";
import { parseCsv, parseStravaCsv, parseStravaDate } from "./strava-csv";

const HEADER =
  "Activity ID,Activity Date,Activity Name,Activity Type,Elapsed Time,Distance,Commute,Elapsed Time,Moving Time,Distance,Elevation Gain,Max Watts,Average Watts,Average Heart Rate,Weighted Average Power";

describe("Strava export CSV", () => {
  it("reads quoted fields with commas, quotes and line breaks", () => {
    expect(parseCsv('a,"b, ""c""\nd",e\r\n1,2,3\n')).toEqual([["a", 'b, "c"\nd', "e"], ["1", "2", "3"]]);
  });
  it("reads Strava's date format as UTC", () => {
    expect(parseStravaDate("Apr 11, 2026, 6:02:11 AM")?.toISOString()).toBe("2026-04-11T06:02:11.000Z");
    expect(parseStravaDate("Dec 1, 2019, 12:30:00 PM")?.toISOString()).toBe("2019-12-01T12:30:00.000Z");
    expect(parseStravaDate("Jan 5, 2020, 12:05:00 AM")?.toISOString()).toBe("2020-01-05T00:05:00.000Z");
    expect(parseStravaDate("2021-03-04 07:08:09")?.toISOString()).toBe("2021-03-04T07:08:09.000Z");
    expect(parseStravaDate("11 avr. 2026 à 06:02:11")).toBeNull();
  });
  it("keeps bike rides, using the precise repeated columns", () => {
    const csv = [
      HEADER,
      '123,"Apr 11, 2026, 6:02:11 AM","Hell, of the North",Ride,29760,172.9,false,29760.0,23880.0,172903.5,820.0,910.0,150.2,141.0,171.0',
      '124,"Apr 12, 2026, 7:00:00 PM",Zwift,Virtual Ride,3600,30.1,false,3600.0,3590.0,30100.0,210.0,,,,',
      '125,"Apr 13, 2026, 7:00:00 AM",Jog,Run,1800,5.0,false,1800.0,1790.0,5000.0,20.0,,,,',
      '126,"13 avr. 2026 à 07:00:00",Sortie,Ride,1800,5.0,true,1800.0,1790.0,5000.0,20.0,,,,',
    ].join("\n");
    const r = parseStravaCsv(csv);
    expect(r.otherSports).toBe(1);
    expect(r.unreadable).toBe(1);
    expect(r.rides).toHaveLength(2);
    expect(r.rides[0]).toMatchObject({
      externalId: "123",
      name: "Hell, of the North",
      sportType: "Ride",
      startAt: "2026-04-11T06:02:11.000Z",
      movingTimeS: 23880,
      elapsedTimeS: 29760,
      distanceM: 172903.5,
      elevationGainM: 820,
      weightedAvgWatts: 171,
      maxWatts: 910,
    });
    expect(r.rides[1]).toMatchObject({ sportType: "VirtualRide", avgWatts: null, maxWatts: null });
  });
  it("treats a single distance column as kilometres", () => {
    const r = parseStravaCsv('Activity ID,Activity Date,Activity Name,Activity Type,Elapsed Time,Distance\n9,"May 1, 2018, 8:00:00 AM",Loop,Ride,3600,25.5');
    expect(r.rides[0].distanceM).toBe(25500);
    expect(r.rides[0].movingTimeS).toBe(3600);
  });
  it("rejects a file that is not the export", () => {
    expect(() => parseStravaCsv("name,value\nx,1")).toThrow(/activities\.csv/);
  });
});
