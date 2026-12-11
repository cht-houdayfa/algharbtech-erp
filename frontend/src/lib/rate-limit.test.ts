import { beforeEach, describe, expect, it } from "vitest";
import { ADMISSION_LIMITS, LIMITS, lockedFor, recordFailure, recordSuccess, resetAdmissionLimits, resetRateLimits, resetSignupLimits, SIGNUP_LIMITS, BUS_LIMITS, resetBusLimits, takeBusSlot, takeAdmissionSlot, takePayLinkSlot, takeSignupSlot } from "./rate-limit";

const T0 = 1_800_000_000_000;

describe("login rate limit", () => {
  beforeEach(resetRateLimits);

  it("locks an account after 5 failures, whatever the IP", () => {
    for (let i = 0; i < LIMITS.account; i++) recordFailure("salma@atlas.ma", `10.0.0.${i}`, T0 + i);
    expect(lockedFor("salma@atlas.ma", "10.9.9.9", T0 + 10)).toBe(15);
    expect(lockedFor("SALMA@atlas.ma", null, T0 + 10)).toBe(15);
    expect(lockedFor("other@atlas.ma", "10.9.9.9", T0 + 10)).toBe(0);
  });

  it("locks an IP after 20 failures across accounts", () => {
    for (let i = 0; i < LIMITS.ip; i++) recordFailure(`user${i}@x.ma`, "10.0.0.1", T0 + i);
    expect(lockedFor("new@x.ma", "10.0.0.1", T0 + 30)).toBeGreaterThan(0);
    expect(lockedFor("new@x.ma", "10.0.0.2", T0 + 30)).toBe(0);
  });

  it("unlocks once the 15-minute window has passed", () => {
    for (let i = 0; i < LIMITS.account; i++) recordFailure("a@x.ma", null, T0);
    expect(lockedFor("a@x.ma", null, T0 + 14 * 60_000)).toBe(1);
    expect(lockedFor("a@x.ma", null, T0 + 15 * 60_000)).toBe(0);
  });

  it("clears the account counter on success", () => {
    for (let i = 0; i < 4; i++) recordFailure("a@x.ma", null, T0);
    recordSuccess("a@x.ma");
    recordFailure("a@x.ma", null, T0 + 1);
    expect(lockedFor("a@x.ma", null, T0 + 2)).toBe(0);
  });
});

describe("signup rate limit", () => {
  beforeEach(resetSignupLimits);

  it("allows 3 signups per address and hour", () => {
    for (let i = 0; i < SIGNUP_LIMITS.ip; i++) expect(takeSignupSlot("10.0.0.1", T0 + i)).toBe(true);
    expect(takeSignupSlot("10.0.0.1", T0 + 10)).toBe(false);
    expect(takeSignupSlot("10.0.0.2", T0 + 10)).toBe(true);
    expect(takeSignupSlot("10.0.0.1", T0 + SIGNUP_LIMITS.windowMs + 5)).toBe(true);
  });

  it("caps all signups together", () => {
    for (let i = 0; i < SIGNUP_LIMITS.all; i++) expect(takeSignupSlot(null, T0 + i)).toBe(true);
    expect(takeSignupSlot("10.9.9.9", T0 + 100)).toBe(false);
  });
});

describe("payment link limit", () => {
  it("allows 2 emails per company and hour", () => {
    expect(takePayLinkSlot("souk", T0)).toBe(true);
    expect(takePayLinkSlot("souk", T0 + 1)).toBe(true);
    expect(takePayLinkSlot("souk", T0 + 2)).toBe(false);
    expect(takePayLinkSlot("other", T0 + 2)).toBe(true);
    expect(takePayLinkSlot("souk", T0 + 60 * 60 * 1000 + 1)).toBe(true);
  });
});

describe("admission form limit", () => {
  beforeEach(resetAdmissionLimits);

  it("allows a few applications per visitor and a ceiling per school", () => {
    for (let i = 0; i < ADMISSION_LIMITS.ip; i++) expect(takeAdmissionSlot("alamal", "10.0.0.1", T0 + i)).toBe(true);
    expect(takeAdmissionSlot("alamal", "10.0.0.1", T0 + 10)).toBe(false);
    expect(takeAdmissionSlot("alamal", "10.0.0.2", T0 + 10)).toBe(true);
    expect(takeAdmissionSlot("alamal", "10.0.0.1", T0 + ADMISSION_LIMITS.windowMs + 10)).toBe(true);
  });

  it("caps each school separately", () => {
    for (let i = 0; i < ADMISSION_LIMITS.school; i++) expect(takeAdmissionSlot("alamal", null, T0 + i)).toBe(true);
    expect(takeAdmissionSlot("alamal", "10.9.9.9", T0 + 100)).toBe(false);
    expect(takeAdmissionSlot("other", "10.9.9.9", T0 + 100)).toBe(true);
  });
});

describe("bus crew link limit", () => {
  beforeEach(resetBusLimits);

  it("caps each link per minute, whatever the address", () => {
    for (let i = 0; i < BUS_LIMITS.link; i++) expect(takeBusSlot("tok", `10.0.0.${i}`, T0 + i)).toBe(true);
    expect(takeBusSlot("tok", "10.9.9.9", T0 + 100)).toBe(false);
    expect(takeBusSlot("other", "10.9.9.9", T0 + 100)).toBe(true);
    expect(takeBusSlot("tok", "10.9.9.9", T0 + BUS_LIMITS.windowMs + 100)).toBe(true);
  });
});
