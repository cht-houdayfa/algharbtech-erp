import { describe, expect, it } from "vitest";
import { addDays, admissionFilter, weekDays, weekStart, classFill, formatHours, monthStart, normalizeMassar, parseAmount, parsePercent, parseTime, paymentTone, shiftMonth, validMassar, weekdayName } from "./school-query";

describe("school helpers", () => {
  it("reads months", () => {
    expect(monthStart("2026-09")).toBe("2026-09-01");
    expect(monthStart("2026-09-17")).toBe("2026-09-01");
    expect(monthStart("2026-13")).toBeNull();
    expect(monthStart("sept")).toBeNull();
    expect(shiftMonth("2026-12-01", 1)).toBe("2027-01-01");
    expect(shiftMonth("2027-01-01", -1)).toBe("2026-12-01");
    expect(shiftMonth("2026-09-01", 10)).toBe("2027-07-01");
  });
  it("reads amounts and percentages", () => {
    expect(parseAmount("1 500,50")).toBe(1500.5);
    expect(parseAmount("")).toBe(0);
    expect(parseAmount("-3")).toBeNull();
    expect(parsePercent("50")).toBe(50);
    expect(parsePercent("120")).toBeNull();
  });
  it("checks Massar codes", () => {
    expect(normalizeMassar(" g1345678 90")).toBe("G134567890");
    expect(validMassar("g134567890")).toBe(true);
    expect(validMassar("")).toBe(true);
    expect(validMassar("1234567890")).toBe(false);
  });
  it("fills classes and colours payment states", () => {
    expect(classFill(30, 30)).toEqual({ share: 1, full: true });
    expect(classFill(12, 0)).toEqual({ share: null, full: false });
    expect(paymentTone("partial")).toBe("warning");
    expect(paymentTone("in_payment")).toBe("success");
  });
});

describe("timetable helpers", () => {
  it("reads lesson hours", () => {
    expect(parseTime("8:30")).toBe("08:30");
    expect(parseTime("14h05")).toBe("14:05");
    expect(parseTime(" 9.00 ")).toBe("09:00");
    for (const bad of ["", "24:00", "8:60", "8", null]) expect(parseTime(bad)).toBeNull();
  });
  it("names the weekdays from Monday", () => {
    expect(weekdayName("en", "0")).toBe("Monday");
    expect(weekdayName("fr", 5)).toBe("samedi");
    expect(weekdayName("ar", "4")).toBe("الجمعة");
  });
  it("formats hours", () => {
    expect(formatHours(2)).toBe("\u20662 h\u2069");
    expect(formatHours(1.5).slice(1, -1)).toBe("1 h 30");
    expect(formatHours(0.25).slice(1, -1)).toBe("0 h 15");
  });
});

describe("admissionFilter", () => {
  it("defaults to the applications still to decide", () => {
    expect(admissionFilter(undefined)).toBe("open");
    expect(admissionFilter("drop table")).toBe("open");
    expect(admissionFilter("waitlist")).toBe("waitlist");
    expect(admissionFilter("all")).toBe("all");
  });
});

describe("school weeks", () => {
  it("finds the Monday of a day's school week", () => {
    expect(weekStart("2026-12-11")).toBe("2026-12-07"); // Friday
    expect(weekStart("2026-12-07")).toBe("2026-12-07"); // Monday
    expect(weekStart("2026-12-13")).toBe("2026-12-07"); // Sunday: the week before
    expect(weekStart("2026-13-01")).toBeNull();
    expect(weekStart(undefined)).toBeNull();
  });
  it("lists Monday to Saturday and moves across months", () => {
    expect(weekDays("2026-12-28")).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(addDays("2026-12-07", -7)).toBe("2026-11-30");
  });
});
