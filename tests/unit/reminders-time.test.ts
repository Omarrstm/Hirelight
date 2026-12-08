import { describe, expect, it } from "vitest";
import {
  addDays,
  dateIn,
  daysBetween,
  formatDay,
  formatInterview,
  isDateString,
  isValidTimeZone,
  localInputToUtc,
  safeTimeZone,
  todayIn,
  utcToLocalInput,
} from "@/lib/reminders/time";

const at = (iso: string) => Date.parse(iso);

describe("todayIn: the user's calendar day, not the server's", () => {
  it.each([
    // Istanbul: UTC+3 all year, no DST
    ["Europe/Istanbul", "2026-12-09T20:59:00Z", "2026-12-09"],
    ["Europe/Istanbul", "2026-12-09T21:00:00Z", "2026-12-10"],
    ["Europe/Istanbul", "2026-07-01T20:59:00Z", "2026-07-01"],
    ["Europe/Istanbul", "2026-07-01T21:00:00Z", "2026-07-02"],
    // Beirut winter: UTC+2
    ["Asia/Beirut", "2026-12-09T21:59:00Z", "2026-12-09"],
    ["Asia/Beirut", "2026-12-09T22:00:00Z", "2026-12-10"],
    // Beirut summer: UTC+3, so midnight comes an hour earlier in UTC
    ["Asia/Beirut", "2026-07-01T20:59:00Z", "2026-07-01"],
    ["Asia/Beirut", "2026-07-01T21:00:00Z", "2026-07-02"],
    // Beirut spring forward (29 Mar 2026, 00:00 -> 01:00)
    ["Asia/Beirut", "2026-03-28T21:59:00Z", "2026-03-28"],
    ["Asia/Beirut", "2026-03-28T22:00:00Z", "2026-03-29"],
    // Beirut fall back (25 Oct 2026, 00:00 -> 24 Oct 23:00): the repeated hour is still the 24th
    ["Asia/Beirut", "2026-10-24T20:30:00Z", "2026-10-24"],
    ["Asia/Beirut", "2026-10-24T21:30:00Z", "2026-10-24"],
    ["Asia/Beirut", "2026-10-24T22:00:00Z", "2026-10-25"],
    // New Year arrives earlier in Beirut than in UTC
    ["Asia/Beirut", "2026-12-31T22:00:00Z", "2027-01-01"],
    ["UTC", "2026-12-31T22:00:00Z", "2026-12-31"],
    ["America/New_York", "2027-01-01T03:00:00Z", "2026-12-31"],
  ])("%s at %s is %s", (tz, iso, expected) => {
    expect(todayIn(tz, at(iso))).toBe(expected);
  });

  it("dateIn gives the day an instant falls on", () => {
    expect(dateIn("Asia/Beirut", "2026-12-09T22:30:00Z")).toBe("2026-12-10");
    expect(dateIn("UTC", "2026-12-09T22:30:00Z")).toBe("2026-12-09");
  });
});

describe("localInputToUtc: what the user typed, in their zone -> UTC", () => {
  it.each([
    ["Europe/Istanbul", "2026-12-15T14:00", "2026-12-15T11:00:00.000Z"],
    ["Europe/Istanbul", "2026-07-01T14:00", "2026-07-01T11:00:00.000Z"],
    ["Asia/Beirut", "2026-12-15T14:00", "2026-12-15T12:00:00.000Z"], // winter +2
    ["Asia/Beirut", "2026-07-01T14:00", "2026-07-01T11:00:00.000Z"], // summer +3
    ["Asia/Beirut", "2026-03-28T23:30", "2026-03-28T21:30:00.000Z"], // just before the gap
    ["Asia/Beirut", "2026-03-29T01:00", "2026-03-28T22:00:00.000Z"], // first minute after it
    ["Asia/Beirut", "2026-10-24T22:30", "2026-10-24T19:30:00.000Z"], // before the repeated hour
    ["Asia/Beirut", "2026-10-25T00:30", "2026-10-24T22:30:00.000Z"], // after it, now +2
    ["UTC", "2026-12-15T14:00", "2026-12-15T14:00:00.000Z"],
    ["Asia/Beirut", "2028-02-29T09:15", "2028-02-29T07:15:00.000Z"], // leap day
  ])("%s %s -> %s", (tz, local, expected) => {
    expect(localInputToUtc(local, tz)).toBe(expected);
  });

  it("moves a time skipped by spring-forward later, like browsers do", () => {
    // Beirut has no 00:00–00:59 on 29 Mar 2026
    expect(localInputToUtc("2026-03-29T00:00", "Asia/Beirut")).toBe("2026-03-28T22:00:00.000Z"); // = 01:00
    expect(localInputToUtc("2026-03-29T00:30", "Asia/Beirut")).toBe("2026-03-28T22:30:00.000Z"); // = 01:30
    // London has no 01:00–01:59 on 29 Mar 2026
    expect(localInputToUtc("2026-03-29T01:30", "Europe/London")).toBe("2026-03-29T01:30:00.000Z"); // = 02:30 BST
  });

  it("takes the earlier of a time that happens twice at fall-back", () => {
    // Beirut 24 Oct 23:30 happens at 20:30Z (summer time) and again at 21:30Z
    expect(localInputToUtc("2026-10-24T23:30", "Asia/Beirut")).toBe("2026-10-24T20:30:00.000Z");
    // London 25 Oct 01:30 happens at 00:30Z (BST) and again at 01:30Z
    expect(localInputToUtc("2026-10-25T01:30", "Europe/London")).toBe("2026-10-25T00:30:00.000Z");
  });

  it.each(["2026-02-30T10:00", "2026-12-15 14:00", "2026-12-15T24:00", "2026-12-15T14:60", "2026-12-15", "", "tomorrow"])(
    "rejects %j",
    (bad) => {
      expect(localInputToUtc(bad, "Asia/Beirut")).toBeNull();
    },
  );

  it("round-trips through the datetime-local value", () => {
    for (const tz of ["Asia/Beirut", "Europe/Istanbul", "UTC", "America/New_York"]) {
      for (const local of ["2026-12-15T14:00", "2026-07-01T09:05", "2027-01-01T00:00"]) {
        expect(utcToLocalInput(localInputToUtc(local, tz)!, tz)).toBe(local);
      }
    }
  });
});

describe("calendar arithmetic", () => {
  it("adds days across month, year and leap-day boundaries", () => {
    expect(addDays("2026-12-09", 7)).toBe("2026-12-16");
    expect(addDays("2026-12-28", 7)).toBe("2027-01-04");
    expect(addDays("2026-01-31", 7)).toBe("2026-02-07");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2028-02-29", 1)).toBe("2028-03-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("counts calendar days, not 24-hour periods (a DST day is 23 h in Beirut)", () => {
    expect(daysBetween("2026-03-28", "2026-03-30")).toBe(2);
    expect(daysBetween("2026-10-24", "2026-10-26")).toBe(2);
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
    expect(daysBetween("2026-12-10", "2026-12-09")).toBe(-1);
  });

  it("knows real dates", () => {
    expect(isDateString("2028-02-29")).toBe(true);
    expect(isDateString("2027-02-29")).toBe(false);
    expect(isDateString("2026-02-30")).toBe(false);
    expect(isDateString("2026-13-01")).toBe(false);
    expect(isDateString("2026-1-1")).toBe(false);
    expect(isDateString(null)).toBe(false);
  });
});

describe("formatInterview", () => {
  const now = at("2026-12-09T10:00:00Z"); // Wed 9 Dec, 12:00 in Beirut

  it.each([
    ["2026-12-09T12:00:00Z", "Wed 14:00"], // later today
    ["2026-12-10T07:30:00Z", "Thu 09:30"],
    ["2026-12-15T12:00:00Z", "Tue 14:00"], // 6 days ahead: still a weekday
    ["2026-12-16T12:00:00Z", "16 Dec 14:00"], // a week ahead: the date
    ["2026-12-03T12:00:00Z", "3 Dec 14:00"], // past: the date, never a misleading weekday
    ["2027-01-20T10:00:00Z", "20 Jan 2027 12:00"], // next year
  ])("%s -> %s in Beirut", (iso, expected) => {
    expect(formatInterview(iso, "Asia/Beirut", now)).toBe(expected);
  });

  it("uses the user's zone for both the day and the time", () => {
    // 22:30Z on Wed 9 Dec is already Thu 00:30 in Beirut
    expect(formatInterview("2026-12-09T22:30:00Z", "Asia/Beirut", now)).toBe("Thu 00:30");
    expect(formatInterview("2026-12-09T22:30:00Z", "UTC", now)).toBe("Wed 22:30");
    // summer: +3
    expect(formatInterview("2026-07-01T11:00:00Z", "Asia/Beirut", at("2026-06-29T09:00:00Z"))).toBe("Wed 14:00");
  });

  it("formats a follow-up day", () => {
    expect(formatDay("2026-12-16")).toBe("Wed 16 Dec");
  });
});

describe("time zone names", () => {
  it.each(["Asia/Beirut", "Europe/Istanbul", "UTC", "America/Argentina/Buenos_Aires", "Etc/GMT+3"])("accepts %s", (tz) => {
    expect(isValidTimeZone(tz)).toBe(true);
  });

  it.each(["Mars/Phobos", "+03:00", "", " Asia/Beirut", "Asia/Beirut; drop table", "a".repeat(65), 3, null, undefined])(
    "rejects %j",
    (tz) => {
      expect(isValidTimeZone(tz)).toBe(false);
    },
  );

  it("falls back to UTC for anything unusable", () => {
    expect(safeTimeZone(null)).toBe("UTC");
    expect(safeTimeZone("Mars/Phobos")).toBe("UTC");
    expect(safeTimeZone("Asia/Beirut")).toBe("Asia/Beirut");
  });
});
