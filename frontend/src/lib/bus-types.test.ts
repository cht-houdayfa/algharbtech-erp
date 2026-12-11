import { describe, expect, it } from "vitest";
import { crewParams, isCrewOp, validCrewToken } from "./bus-types";

describe("crew calls", () => {
  it("knows its operations only", () => {
    expect(["start", "ping", "mark", "stop_here", "finish"].every(isCrewOp)).toBe(true);
    expect(isCrewOp("toString")).toBe(false);
    expect(isCrewOp("unlink")).toBe(false);
  });

  it("accepts Odoo's link secrets only", () => {
    expect(validCrewToken("Ab3_x-".repeat(6))).toBe(true);
    expect(validCrewToken("short")).toBe(false);
    expect(validCrewToken("a".repeat(30) + "/..")).toBe(false);
    expect(validCrewToken(42)).toBe(false);
  });

  it("keeps the parameters of the operation, as numbers", () => {
    expect(crewParams("ping", { run_id: "7", lat: 33.5, lon: -7.6, accuracy: 12, speed: null, extra: "x" }))
      .toEqual({ run_id: 7, lat: 33.5, lon: -7.6, accuracy: 12, speed: null });
    expect(crewParams("ping", { run_id: 7, lat: "abc", lon: -7.6 })).toBeNull();
    expect(crewParams("start", {})).toBeNull();
    expect(crewParams("mark", { run_id: 1, student_id: 2, mark: "boarded" })).toEqual({ run_id: 1, student_id: 2, mark: "boarded" });
    expect(crewParams("mark", { run_id: 1, student_id: 2, mark: null })).toEqual({ run_id: 1, student_id: 2, mark: null });
    expect(crewParams("mark", { run_id: 1, student_id: 2, mark: "unlink" })).toBeNull();
  });
});
