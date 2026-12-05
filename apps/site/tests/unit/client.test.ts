import { describe, expect, it } from "vitest";
import { activeIndex } from "../../src/scripts/toc";
import { readRatio } from "../../src/scripts/progress";
import { nextPref } from "../../src/scripts/theme";
import { codeToCopy } from "../../src/scripts/copy";
import { markWords } from "../../src/scripts/search";
import { titleSize } from "../../src/lib/og";

describe("table of contents scroll spy", () => {
  it("picks the last heading above 40 % of the viewport", () => {
    expect(activeIndex([-500, 100, 450, 900], 1000, false)).toBe(1);
    expect(activeIndex([500, 900], 1000, false)).toBe(0);
  });
  it("picks the last visible heading at the bottom of the page", () => {
    expect(activeIndex([-500, 100, 600, 900], 1000, true)).toBe(3);
  });
});

describe("reading progress", () => {
  it("is clamped between 0 and 1", () => {
    expect(readRatio(0, 800, 2800)).toBe(0);
    expect(readRatio(1000, 800, 2800)).toBe(0.5);
    expect(readRatio(5000, 800, 2800)).toBe(1);
    expect(readRatio(0, 800, 600)).toBe(1);
  });
});

describe("theme toggle", () => {
  it("cycles system → light → dark → system", () => {
    expect(nextPref("system")).toBe("light");
    expect(nextPref("light")).toBe("dark");
    expect(nextPref("dark")).toBe("system");
  });
});

describe("copy", () => {
  it("never copies terminal output or deleted lines", () => {
    expect(
      codeToCopy([
        { text: "ls", classes: ["ln", "cmdl"] },
        { text: "a.txt", classes: ["ln", "o"] },
        { text: "old", classes: ["ln", "del"] },
        { text: "new", classes: ["ln", "ins"] },
      ]),
    ).toBe("ls\nnew");
  });
});

describe("search highlighting", () => {
  it("marks query words and escapes HTML", () => {
    expect(markWords("<b>Durcir</b> un pipeline", "pipe")).toBe(
      "&#60;b&#62;Durcir&#60;/b&#62; un <mark>pipe</mark>line",
    );
  });
});

describe("Open Graph title size", () => {
  it("shrinks long titles", () => {
    expect(titleSize("Court")).toBeGreaterThan(titleSize("x".repeat(90)));
  });
});
