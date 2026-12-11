import { describe, expect, it } from "vitest";
import { buildEdgePaths } from "../src/core/jumps.ts";

describe("buildEdgePaths", () => {
  it("should add an arc on the horizontal segment where it crosses another edge", () => {
    // GIVEN
    const horizontal = { id: "h", points: [{ x: 0, y: 50 }, { x: 100, y: 50 }] };
    const vertical = { id: "v", points: [{ x: 40, y: 0 }, { x: 40, y: 100 }] };

    // WHEN
    const paths = buildEdgePaths([horizontal, vertical]);

    // THEN
    expect(paths.get("h")).toBe("M0 50 L35 50 A5 5 0 0 1 45 50 L100 50");
    expect(paths.get("v")).toBe("M40 0 L40 100");
  });

  it("should flip the arc sweep when the segment goes right to left so the jump still bulges up", () => {
    // GIVEN
    const horizontal = { id: "h", points: [{ x: 100, y: 50 }, { x: 0, y: 50 }] };
    const vertical = { id: "v", points: [{ x: 40, y: 0 }, { x: 40, y: 100 }] };

    // WHEN
    const paths = buildEdgePaths([horizontal, vertical]);

    // THEN
    expect(paths.get("h")).toBe("M100 50 L45 50 A5 5 0 0 0 35 50 L0 50");
  });

  it("should not jump over its own segments or crossings near segment ends", () => {
    // GIVEN
    const selfCrossing = {
      id: "s",
      points: [{ x: 0, y: 50 }, { x: 100, y: 50 }, { x: 100, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 100 }],
    };
    const touching = { id: "t", points: [{ x: 3, y: 0 }, { x: 3, y: 100 }] };

    // WHEN
    const paths = buildEdgePaths([selfCrossing, touching]);

    // THEN
    expect(paths.get("s")).not.toContain("A");
  });

  it("should skip a jump that would overlap the previous one", () => {
    // GIVEN
    const horizontal = { id: "h", points: [{ x: 0, y: 50 }, { x: 100, y: 50 }] };
    const first = { id: "a", points: [{ x: 40, y: 0 }, { x: 40, y: 100 }] };
    const second = { id: "b", points: [{ x: 46, y: 0 }, { x: 46, y: 100 }] };

    // WHEN
    const paths = buildEdgePaths([horizontal, first, second]);

    // THEN
    expect(paths.get("h")!.match(/A/g)).toHaveLength(1);
  });
});
