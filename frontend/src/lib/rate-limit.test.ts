import { beforeEach, describe, expect, it } from "vitest";
import { LIMITS, lockedFor, recordFailure, recordSuccess, resetRateLimits } from "./rate-limit";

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
