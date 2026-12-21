import { describe, expect, it } from "vitest";
import { crewParams, crewPoints, isCrewOp, MAX_POINTS } from "./bus-types";

describe("crew calls", () => {
  it("knows its operations only", () => {
    expect(["start", "ping", "mark", "drop_all", "stop_here", "finish"].every(isCrewOp)).toBe(true);
    expect(isCrewOp("toString")).toBe(false);
    expect(isCrewOp("unlink")).toBe(false);
  });

  it("keeps the parameters of the operation, as numbers", () => {
    expect(crewParams("ping", { run_id: "7", lat: 33.5, lon: -7.6, accuracy: 12, speed: null, extra: "x" }))
      .toEqual({ run_id: 7, lat: 33.5, lon: -7.6, accuracy: 12, speed: null });
    expect(crewParams("ping", { run_id: 7, lat: "abc", lon: -7.6 })).toBeNull();
    expect(crewParams("start", {})).toBeNull();
    expect(crewParams("mark", { run_id: 1, student_id: 2, mark: "boarded" })).toEqual({ run_id: 1, student_id: 2, mark: "boarded", at: null });
    expect(crewParams("mark", { run_id: 1, student_id: 2, mark: null, at: 4000000000 }))
      .toEqual({ run_id: 1, student_id: 2, mark: null, at: 4000000000 });
    expect(crewParams("mark", { run_id: 1, student_id: 2, mark: "boarded", at: "soon" })).toBeNull();
    expect(crewParams("drop_all", { run_id: 1 })).toEqual({ run_id: 1, at: null });
    expect(crewParams("mark", { run_id: 1, student_id: 2, mark: "unlink" })).toBeNull();
  });

  it("takes a batch of kept positions, numbers only and not too many", () => {
    const p = { seq: 1, at: 4000000000, lat: 33.5, lon: -7.6, accuracy: 10, speed: 5, extra: "x" };
    expect(crewParams("positions", { run_id: 3, points: [p] }))
      .toEqual({ run_id: 3, points: [{ seq: 1, at: 4000000000, lat: 33.5, lon: -7.6, accuracy: 10, speed: 5 }] });
    expect(crewPoints([{ ...p, accuracy: "x" }])).toEqual([{ seq: 1, at: 4000000000, lat: 33.5, lon: -7.6, accuracy: null, speed: 5 }]);
    expect(crewPoints([{ ...p, seq: 1.5 }])).toBeNull();
    expect(crewPoints([{ ...p, lat: "33" }])).toBeNull();
    expect(crewPoints([])).toBeNull();
    expect(crewPoints(Array(MAX_POINTS + 1).fill(p))).toBeNull();
    expect(crewParams("positions", { run_id: 3, points: "x" })).toBeNull();
  });
});
