import { describe, expect, it } from "vitest";
import { dbToPartialDate, parseCvDate, partialDateToDb } from "@/lib/cv/dates";
import { toSaveProfilePayload } from "@/lib/cv/profile-mapping";
import { ProfileInput } from "@/lib/cv/schema";

describe("parseCvDate", () => {
  it.each([
    ["Mar 2021", "2021-03"],
    ["March 2021", "2021-03"],
    ["Sept. 2020", "2020-09"],
    ["Mart 2021", "2021-03"],
    ["Ağustos 2019", "2019-08"],
    ["06/2019", "2019-06"],
    ["6-2019", "2019-06"],
    ["2019-06", "2019-06"],
    ["2018", "2018"],
    ["15/03/2021", "2021-03"],
    ["03/15/2021", "2021-03"],
    ["04/05/2021", "2021"], // day/month ambiguous -> year only, no guessing
    ["Summer 2021", "2021"], // no month in the text -> year only
  ])("%s -> %s", (raw, value) => {
    expect(parseCvDate(raw)).toEqual({ kind: "date", value });
  });

  it.each(["Present", "present", "Current", "NOW", "Halen", "Günümüz", "حتى الآن"])("%s -> present (end_date null)", (raw) => {
    expect(parseCvDate(raw)).toEqual({ kind: "present" });
  });

  it.each([null, "", "soon", "13/2021", "Q3", "1890"])("%s -> unknown", (raw) => {
    expect(parseCvDate(raw)).toEqual({ kind: "unknown" });
  });
});

describe("DB date precision", () => {
  it("round-trips year and month precision", () => {
    expect(partialDateToDb("2019")).toEqual({ date: "2019-01-01", precision: "year" });
    expect(partialDateToDb("2019-06")).toEqual({ date: "2019-06-01", precision: "month" });
    expect(dbToPartialDate("2019-01-01", "year")).toBe("2019");
    expect(dbToPartialDate("2019-06-01", "month")).toBe("2019-06");
    expect(partialDateToDb(null)).toEqual({ date: null, precision: null });
  });

  it("builds the save_profile payload (current role -> end null)", () => {
    const input = ProfileInput.parse({
      full_name: "L", headline: null, email: null, location: null, languages: [], skills: [], cv_path: "u/cv.pdf",
      experiences: [
        { id: "7f1f8f4e-3c0b-4a4c-9a55-0f2b6f0b8f11", role: "A", company: "B", start: "2022-03", end: null, bullets: [] },
        { role: "C", company: "D", start: "2018", end: "2018", bullets: ["x"] },
      ],
    });
    const p = toSaveProfilePayload(input);
    expect(p.experiences[0]).toMatchObject({ id: "7f1f8f4e-3c0b-4a4c-9a55-0f2b6f0b8f11", start_date: "2022-03-01", start_precision: "month", end_date: null, end_precision: null });
    expect(p.experiences[1]).toMatchObject({ start_date: "2018-01-01", start_precision: "year", end_date: "2018-01-01", end_precision: "year" });
    expect(p.experiences[1]).not.toHaveProperty("id");
  });
});
