import { describe, expect, it } from "vitest";
import { hmacSha256, randomToken, safeEqual, toHex } from "../src/core/crypto";
import { errorRecord } from "../src/core/log";

describe("crypto", () => {
  it("safeEqual compares strings", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
    expect(safeEqual("", "")).toBe(true);
  });

  it("randomToken gives hex of the asked length", () => {
    const a = randomToken(16);
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(randomToken(16)).not.toBe(a);
  });

  it("hmacSha256 matches the RFC 4231 test vector", async () => {
    const key = new Uint8Array(20).fill(0x0b).buffer;
    expect(toHex(await hmacSha256(key, "Hi There"))).toBe("b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7");
  });
});

describe("log", () => {
  it("redacts bot tokens and initData hashes", () => {
    const r = errorRecord("bot", new Error("bad 12345:fake-token-for-tests-only-xx hash=0123456789abcdef0123456789abcdef"));
    expect(r.message).not.toContain("fake-token");
    expect(r.message).toContain("<token>");
    expect(r.message).toContain("hash=<redacted>");
  });

  it("does not echo JSON parse input", () => {
    expect(errorRecord("api", new SyntaxError("Unexpected token in +380501234567")).message).toBe("invalid JSON");
  });
});
