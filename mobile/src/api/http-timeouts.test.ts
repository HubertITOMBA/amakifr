import { describe, expect, it } from "vitest";
import {
  MOBILE_GET_TIMEOUT_MS,
  MOBILE_POST_TIMEOUT_MS,
  isClientRequestTimeout,
  resolveHttpTimeoutMs,
} from "./http-timeouts";

describe("http-timeouts", () => {
  it("GET / HEAD → 10 s ; écritures → 15 s", () => {
    expect(resolveHttpTimeoutMs("GET")).toBe(MOBILE_GET_TIMEOUT_MS);
    expect(resolveHttpTimeoutMs("HEAD")).toBe(MOBILE_GET_TIMEOUT_MS);
    expect(resolveHttpTimeoutMs("POST")).toBe(MOBILE_POST_TIMEOUT_MS);
    expect(resolveHttpTimeoutMs("PUT")).toBe(MOBILE_POST_TIMEOUT_MS);
    expect(MOBILE_GET_TIMEOUT_MS).toBe(10_000);
    expect(MOBILE_POST_TIMEOUT_MS).toBe(15_000);
  });

  it("surcharge explicite et désactivation (0)", () => {
    expect(resolveHttpTimeoutMs("GET", 5_000)).toBe(5_000);
    expect(resolveHttpTimeoutMs("POST", 0)).toBeUndefined();
  });

  it("détecte timeout / AbortError", () => {
    expect(isClientRequestTimeout(new Error("REQUEST_TIMEOUT"))).toBe(true);
    expect(isClientRequestTimeout({ code: "REQUEST_TIMEOUT" })).toBe(true);
    expect(isClientRequestTimeout({ name: "AbortError" })).toBe(true);
    expect(isClientRequestTimeout(new Error("other"))).toBe(false);
  });
});
