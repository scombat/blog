import { describe, expect, it } from "vitest";
import { withUtf8 } from "../src/headers";

describe("withUtf8", () => {
  it("adds the charset to a text file served without one", () => {
    expect(withUtf8("text/plain")).toBe("text/plain; charset=utf-8");
    expect(withUtf8("text/markdown")).toBe("text/markdown; charset=utf-8");
  });

  it("changes nothing else", () => {
    expect(withUtf8("text/plain; charset=utf-8")).toBeNull();
    expect(withUtf8("text/markdown; charset=UTF-8")).toBeNull();
    expect(withUtf8("text/html")).toBeNull();
    expect(withUtf8("application/xml")).toBeNull();
    expect(withUtf8("image/png")).toBeNull();
    expect(withUtf8(null)).toBeNull();
  });
});
