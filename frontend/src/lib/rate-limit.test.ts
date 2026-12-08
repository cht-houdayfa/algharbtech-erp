import { beforeEach, describe, expect, it } from "vitest";
import { LIMITS, lockedFor, recordFailure, recordSuccess, resetRateLimits, resetSignupLimits, SIGNUP_LIMITS, takePayLinkSlot, takeSignupSlot } from "./rate-limit";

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
