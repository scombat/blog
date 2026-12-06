import { describe, expect, it } from "vitest";
import { markdownPath, prefersMarkdown } from "../src/markdown";

describe("prefersMarkdown", () => {
  it.each([
    ["text/markdown", true],
    ["text/markdown, text/html;q=0.5", true],
    ["text/html, text/markdown;q=0.9", false],
    ["text/html,application/xhtml+xml,*/*;q=0.8", false],
    ["*/*", false],
    ["text/*", false],
    ["text/markdown;q=0", false],
    ["text/markdown;q=0.5, */*;q=0.1", true],
    ["", false],
  ])("%j → %s", (accept, expected) => {
    expect(prefersMarkdown(accept)).toBe(expected);
  });

  it("is false without an Accept header", () => {
    expect(prefersMarkdown(null)).toBe(false);
  });
});

describe("markdownPath", () => {
  it("maps a page to its index.md", () => {
    expect(markdownPath("/articles/hello/")).toBe("/articles/hello/index.md");
    expect(markdownPath("/")).toBe("/index.md");
  });

  it("ignores files", () => {
    expect(markdownPath("/rss.xml")).toBeNull();
  });
});
