import { beforeEach, describe, expect, it, vi } from "vitest";
import * as SecureStore from "expo-secure-store";

const store = new Map<string, string>();

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(async (key: string) => store.get(key) ?? null),
  setItemAsync: vi.fn(async (key: string, value: string) => {
    store.set(key, value);
  }),
  deleteItemAsync: vi.fn(async (key: string) => {
    store.delete(key);
  }),
}));

vi.stubEnv("EXPO_PUBLIC_API_URL", "http://example.test:9052");

import {
  __resetRefreshFlightForTests,
  __sessionEpochForTests,
  apiRequest,
  authenticatedBinaryFetch,
  authenticatedFetch,
  authenticatedRequest,
  fetchApiResponse,
  isFormDataBody,
  isRefreshInFlight,
  loginRequest,
  logoutRequest,
  refreshSession,
} from "@/auth/session";
import {
  ACCESS_KEY,
  REFRESH_KEY,
  saveTokens,
  getRefreshToken,
  getAccessToken,
  clearTokens,
} from "@/auth/token-storage";
import { shouldClearTokensAfterRefreshError } from "@/auth/refresh-error-policy";
import { ApiClientError } from "@/api/types";

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function sessionPayload(
  accessToken: string,
  refreshToken: string,
  userId = "u1"
) {
  return {
    accessToken,
    refreshToken,
    accessTokenExpiresAt: "2030-01-01T00:00:00.000Z",
    refreshTokenExpiresAt: "2030-02-01T00:00:00.000Z",
    user: {
      id: userId,
      name: "Ada",
      email: `${userId}@b.com`,
      role: "MEMBRE",
      status: "Actif",
    },
  };
}

describe("shouldClearTokensAfterRefreshError", () => {
  it("401 / UNAUTHENTICATED → true", () => {
    expect(
      shouldClearTokensAfterRefreshError(
        new ApiClientError(401, "UNAUTHENTICATED", "x")
      )
    ).toBe(true);
  });

  it("403 / FORBIDDEN → true", () => {
    expect(
      shouldClearTokensAfterRefreshError(
        new ApiClientError(403, "FORBIDDEN", "inactif")
      )
    ).toBe(true);
  });

  it("NETWORK_ERROR → false", () => {
    expect(
      shouldClearTokensAfterRefreshError(
        new ApiClientError(0, "NETWORK_ERROR", "down")
      )
    ).toBe(false);
  });

  it("429 → false", () => {
    expect(
      shouldClearTokensAfterRefreshError(
        new ApiClientError(429, "RATE_LIMITED", "slow")
      )
    ).toBe(false);
  });

  it("500 → false", () => {
    expect(
      shouldClearTokensAfterRefreshError(
        new ApiClientError(500, "INTERNAL_ERROR", "boom")
      )
    ).toBe(false);
  });
});

describe("token-storage", () => {
  beforeEach(async () => {
    store.clear();
    __resetRefreshFlightForTests();
    vi.mocked(SecureStore.setItemAsync).mockClear();
  });

  it("save / get / clear", async () => {
    await saveTokens("access-1", "refresh-1");
    expect(await getRefreshToken()).toBe("refresh-1");
    await clearTokens();
    expect(await getRefreshToken()).toBeNull();
  });

  it("saveTokens écrit refresh AVANT access", async () => {
    await saveTokens("new-access", "new-refresh");
    const calls = vi.mocked(SecureStore.setItemAsync).mock.calls;
    expect(calls[0]).toEqual([REFRESH_KEY, "new-refresh"]);
    expect(calls[1]).toEqual([ACCESS_KEY, "new-access"]);
  });
});

describe("refresh single-flight + erreurs", () => {
  beforeEach(async () => {
    store.clear();
    __resetRefreshFlightForTests();
    vi.unstubAllGlobals();
    await saveTokens("old-access", "old-refresh");
  });

  it("deux 401 simultanés → un seul POST /auth/refresh", async () => {
    let refreshCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/v1/auth/refresh")) {
        refreshCalls += 1;
        await new Promise((r) => setTimeout(r, 30));
        return jsonResponse(200, {
          success: true,
          data: {
            accessToken: "new-access",
            refreshToken: "new-refresh",
            accessTokenExpiresAt: "2030-01-01T00:00:00.000Z",
            refreshTokenExpiresAt: "2030-02-01T00:00:00.000Z",
            user: {
              id: "u1",
              name: "Ada",
              email: "a@b.com",
              role: "MEMBRE",
              status: "Actif",
            },
          },
        });
      }

      if (url.includes("/api/v1/me")) {
        const auth = (init?.headers as Record<string, string>)?.Authorization;
        if (auth === "Bearer old-access") {
          return jsonResponse(401, {
            success: false,
            error: { code: "UNAUTHENTICATED", message: "Non authentifié" },
          });
        }
        return jsonResponse(200, {
          success: true,
          data: {
            id: "u1",
            name: "Ada",
            email: "a@b.com",
            role: "MEMBRE",
            status: "Actif",
          },
        });
      }

      return new Response("{}", { status: 404 });
    });

    vi.stubGlobal("fetch", fetchMock);

    const [a, b] = await Promise.all([
      authenticatedFetch("/api/v1/me"),
      authenticatedFetch("/api/v1/me"),
    ]);

    expect(refreshCalls).toBe(1);
    expect(a).toMatchObject({ id: "u1" });
    expect(b).toMatchObject({ id: "u1" });
    expect(await getRefreshToken()).toBe("new-refresh");
  });

  it("refresh 401 → clearTokens", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(401, {
          success: false,
          error: { code: "UNAUTHENTICATED", message: "Session invalide" },
        })
      )
    );

    await expect(refreshSession()).rejects.toBeInstanceOf(ApiClientError);
    expect(await getRefreshToken()).toBeNull();
    expect(await getAccessToken()).toBeNull();
  });

  it("refresh 403 → clearTokens", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(403, {
          success: false,
          error: { code: "FORBIDDEN", message: "Compte désactivé" },
        })
      )
    );

    await expect(refreshSession()).rejects.toMatchObject({ status: 403 });
    expect(await getRefreshToken()).toBeNull();
  });

  it("logout pendant refresh → ne réécrit pas les jetons", async () => {
    let resolveRefresh!: (value: Response) => void;
    const refreshGate = new Promise<Response>((r) => {
      resolveRefresh = r;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v1/auth/refresh")) {
          return refreshGate;
        }
        if (url.includes("/api/v1/auth/logout")) {
          return jsonResponse(200, { success: true, data: { revoked: true } });
        }
        return new Response("{}", { status: 404 });
      })
    );

    const pending = refreshSession();
    await new Promise((r) => setTimeout(r, 10));
    await logoutRequest();
    expect(await getRefreshToken()).toBeNull();

    resolveRefresh(
      jsonResponse(200, {
        success: true,
        data: sessionPayload("late-access", "late-refresh"),
      })
    );

    await expect(pending).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
    expect(await getRefreshToken()).toBeNull();
    expect(await getAccessToken()).toBeNull();
  });

  it("logout puis login B pendant refresh A → tokens B préservés (succès A obsolète)", async () => {
    let resolveRefreshA!: (value: Response) => void;
    const refreshGateA = new Promise<Response>((r) => {
      resolveRefreshA = r;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v1/auth/refresh")) {
          return refreshGateA;
        }
        if (url.includes("/api/v1/auth/logout")) {
          return jsonResponse(200, { success: true, data: { revoked: true } });
        }
        if (url.includes("/api/v1/auth/login")) {
          return jsonResponse(200, {
            success: true,
            data: sessionPayload("b-access", "b-refresh", "uB"),
          });
        }
        return new Response("{}", { status: 404 });
      })
    );

    const pendingA = refreshSession();
    await new Promise((r) => setTimeout(r, 10));
    await logoutRequest();
    await loginRequest("b@b.com", "secret");
    expect(await getAccessToken()).toBe("b-access");
    expect(await getRefreshToken()).toBe("b-refresh");
    const epochAfterB = __sessionEpochForTests();

    resolveRefreshA(
      jsonResponse(200, {
        success: true,
        data: sessionPayload("a-late-access", "a-late-refresh", "uA"),
      })
    );
    await expect(pendingA).rejects.toMatchObject({ code: "UNAUTHENTICATED" });

    expect(await getAccessToken()).toBe("b-access");
    expect(await getRefreshToken()).toBe("b-refresh");
    expect(__sessionEpochForTests()).toBe(epochAfterB);
    expect(isRefreshInFlight()).toBe(false);
  });

  it("refresh A rejeté 401 après login B → tokens B préservés", async () => {
    let resolveRefreshA!: (value: Response) => void;
    const refreshGateA = new Promise<Response>((r) => {
      resolveRefreshA = r;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v1/auth/refresh")) {
          return refreshGateA;
        }
        if (url.includes("/api/v1/auth/logout")) {
          return jsonResponse(200, { success: true, data: { revoked: true } });
        }
        if (url.includes("/api/v1/auth/login")) {
          return jsonResponse(200, {
            success: true,
            data: sessionPayload("b-access", "b-refresh", "uB"),
          });
        }
        return new Response("{}", { status: 404 });
      })
    );

    const pendingA = refreshSession();
    await new Promise((r) => setTimeout(r, 10));
    await logoutRequest();
    await loginRequest("b@b.com", "secret");

    resolveRefreshA(
      jsonResponse(401, {
        success: false,
        error: { code: "UNAUTHENTICATED", message: "revoked" },
      })
    );
    await expect(pendingA).rejects.toMatchObject({ status: 401 });
    expect(await getAccessToken()).toBe("b-access");
    expect(await getRefreshToken()).toBe("b-refresh");
  });

  it("refresh A erreur réseau après login B → tokens B préservés", async () => {
    let rejectRefreshA!: (reason?: unknown) => void;
    const refreshGateA = new Promise<Response>((_, reject) => {
      rejectRefreshA = reject;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v1/auth/refresh")) {
          return refreshGateA;
        }
        if (url.includes("/api/v1/auth/logout")) {
          return jsonResponse(200, { success: true, data: { revoked: true } });
        }
        if (url.includes("/api/v1/auth/login")) {
          return jsonResponse(200, {
            success: true,
            data: sessionPayload("b-access", "b-refresh", "uB"),
          });
        }
        return new Response("{}", { status: 404 });
      })
    );

    const pendingA = refreshSession();
    await new Promise((r) => setTimeout(r, 10));
    await logoutRequest();
    await loginRequest("b@b.com", "secret");

    rejectRefreshA(new Error("network down"));
    await expect(pendingA).rejects.toMatchObject({ code: "NETWORK_ERROR" });
    expect(await getAccessToken()).toBe("b-access");
    expect(await getRefreshToken()).toBe("b-refresh");
  });

  it("ancien refresh A terminé pendant refresh B → single-flight B intact, tokens B OK", async () => {
    let resolveRefreshA!: (value: Response) => void;
    let resolveRefreshB!: (value: Response) => void;
    let refreshHits = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v1/auth/refresh")) {
          refreshHits += 1;
          if (refreshHits === 1) {
            return new Promise<Response>((r) => {
              resolveRefreshA = r;
            });
          }
          return new Promise<Response>((r) => {
            resolveRefreshB = r;
          });
        }
        if (url.includes("/api/v1/auth/logout")) {
          return jsonResponse(200, { success: true, data: { revoked: true } });
        }
        if (url.includes("/api/v1/auth/login")) {
          return jsonResponse(200, {
            success: true,
            data: sessionPayload("b-access", "b-refresh", "uB"),
          });
        }
        return new Response("{}", { status: 404 });
      })
    );

    const pendingA = refreshSession();
    await new Promise((r) => setTimeout(r, 10));
    await logoutRequest();
    await loginRequest("b@b.com", "secret");

    const pendingB = refreshSession();
    await new Promise((r) => setTimeout(r, 10));
    expect(isRefreshInFlight()).toBe(true);

    resolveRefreshA!(
      jsonResponse(200, {
        success: true,
        data: sessionPayload("a-late", "a-late-r", "uA"),
      })
    );
    await expect(pendingA).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    expect(isRefreshInFlight()).toBe(true);

    resolveRefreshB!(
      jsonResponse(200, {
        success: true,
        data: sessionPayload("b2-access", "b2-refresh", "uB"),
      })
    );
    await expect(pendingB).resolves.toMatchObject({
      accessToken: "b2-access",
    });
    expect(await getAccessToken()).toBe("b2-access");
    expect(await getRefreshToken()).toBe("b2-refresh");
    expect(isRefreshInFlight()).toBe(false);
  });

  it("401 tardif requête A après login B → ne clear pas B et ne rejoue pas avec jetons B", async () => {
    let resolveMeA!: (value: Response) => void;
    const meGateA = new Promise<Response>((r) => {
      resolveMeA = r;
    });
    let meCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v1/me")) {
          meCalls += 1;
          if (meCalls === 1) return meGateA;
          return jsonResponse(200, {
            success: true,
            data: { id: "uB", name: "B", email: "b@b.com", role: "MEMBRE", status: "Actif" },
          });
        }
        if (url.includes("/api/v1/auth/logout")) {
          return jsonResponse(200, { success: true, data: { revoked: true } });
        }
        if (url.includes("/api/v1/auth/login")) {
          return jsonResponse(200, {
            success: true,
            data: sessionPayload("b-access", "b-refresh", "uB"),
          });
        }
        return new Response("{}", { status: 404 });
      })
    );

    const pendingA = authenticatedRequest("/api/v1/me");
    await new Promise((r) => setTimeout(r, 10));
    await logoutRequest();
    await loginRequest("b@b.com", "secret");

    resolveMeA(
      jsonResponse(401, {
        success: false,
        error: { code: "UNAUTHENTICATED", message: "expiré" },
      })
    );
    await expect(pendingA).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    expect(await getAccessToken()).toBe("b-access");
    expect(await getRefreshToken()).toBe("b-refresh");
    // Pas de retry avec les jetons B
    expect(meCalls).toBe(1);
  });

  it("révocation réelle de la session courante → clear local", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(401, {
          success: false,
          error: { code: "UNAUTHENTICATED", message: "revoked" },
        })
      )
    );
    await expect(refreshSession()).rejects.toMatchObject({ status: 401 });
    expect(await getRefreshToken()).toBeNull();
    expect(await getAccessToken()).toBeNull();
  });

  it("refresh NETWORK_ERROR → tokens conservés", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      })
    );

    await expect(refreshSession()).rejects.toMatchObject({
      code: "NETWORK_ERROR",
    });
    expect(await getRefreshToken()).toBe("old-refresh");
    expect(await getAccessToken()).toBe("old-access");
  });

  it("refresh 429 → tokens conservés", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(429, {
          success: false,
          error: { code: "RATE_LIMITED", message: "Trop de tentatives" },
        })
      )
    );

    await expect(refreshSession()).rejects.toMatchObject({ status: 429 });
    expect(await getRefreshToken()).toBe("old-refresh");
  });

  it("refresh 500 → tokens conservés", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(500, {
          success: false,
          error: { code: "INTERNAL_ERROR", message: "Erreur" },
        })
      )
    );

    await expect(refreshSession()).rejects.toMatchObject({ status: 500 });
    expect(await getRefreshToken()).toBe("old-refresh");
  });

  it("retry après refresh : une seule nouvelle tentative ; 2e 401 → clear", async () => {
    let meCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v1/auth/refresh")) {
          return jsonResponse(200, {
            success: true,
            data: {
              accessToken: "new-access",
              refreshToken: "new-refresh",
              accessTokenExpiresAt: "2030-01-01T00:00:00.000Z",
              refreshTokenExpiresAt: "2030-02-01T00:00:00.000Z",
              user: {
                id: "u1",
                name: "Ada",
                email: "a@b.com",
                role: "MEMBRE",
                status: "Actif",
              },
            },
          });
        }
        if (url.includes("/api/v1/me")) {
          meCalls += 1;
          return jsonResponse(401, {
            success: false,
            error: { code: "UNAUTHENTICATED", message: "Non authentifié" },
          });
        }
        return new Response("{}", { status: 404 });
      })
    );

    await expect(authenticatedFetch("/api/v1/me")).rejects.toMatchObject({
      status: 401,
    });
    // 1er appel + 1 retry après refresh = 2
    expect(meCalls).toBe(2);
    expect(await getRefreshToken()).toBeNull();
  });
});

describe("authenticatedBinaryFetch", () => {
  beforeEach(async () => {
    store.clear();
    __resetRefreshFlightForTests();
    vi.unstubAllGlobals();
    await saveTokens("old-access", "old-refresh");
  });

  it("retourne ArrayBuffer sur succès PDF", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(new Uint8Array([37, 80, 68, 70]), {
          status: 200,
          headers: { "Content-Type": "application/pdf" },
        })
      )
    );

    const buf = await authenticatedBinaryFetch("/api/v1/me/passeport/pdf");
    expect(buf.byteLength).toBe(4);
  });

  it("401 → refresh puis retry binaire", async () => {
    let pdfCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/api/v1/auth/refresh")) {
          return jsonResponse(200, {
            success: true,
            data: {
              accessToken: "new-access",
              refreshToken: "new-refresh",
              accessTokenExpiresAt: "2030-01-01T00:00:00.000Z",
              refreshTokenExpiresAt: "2030-02-01T00:00:00.000Z",
              user: {
                id: "u1",
                name: "Ada",
                email: "a@b.com",
                role: "MEMBRE",
                status: "Actif",
              },
            },
          });
        }
        if (url.includes("/api/v1/me/passeport/pdf")) {
          pdfCalls += 1;
          const auth = (init?.headers as Record<string, string>)?.Authorization;
          if (auth === "Bearer old-access") {
            return jsonResponse(401, {
              success: false,
              error: { code: "UNAUTHENTICATED", message: "Non authentifié" },
            });
          }
          return new Response(new Uint8Array([37, 80, 68, 70]), {
            status: 200,
            headers: { "Content-Type": "application/pdf" },
          });
        }
        return new Response("{}", { status: 404 });
      })
    );

    const buf = await authenticatedBinaryFetch("/api/v1/me/passeport/pdf");
    expect(pdfCalls).toBe(2);
    expect(buf.byteLength).toBe(4);
  });
});

describe("loginRequest — changement de compte", () => {
  beforeEach(async () => {
    store.clear();
    __resetRefreshFlightForTests();
    vi.unstubAllGlobals();
    await saveTokens("admin-access", "admin-refresh");
  });

  it("efface les tokens ADMIN avant d’enregistrer la session MEMBRE", async () => {
    const order: string[] = [];
    const deleteSpy = vi.mocked(SecureStore.deleteItemAsync);
    const setSpy = vi.mocked(SecureStore.setItemAsync);
    deleteSpy.mockImplementation(async (key: string) => {
      order.push(`delete:${key}`);
      store.delete(key);
    });
    setSpy.mockImplementation(async (key: string, value: string) => {
      order.push(`set:${key}`);
      store.set(key, value);
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(200, {
          success: true,
          data: {
            accessToken: "membre-access",
            refreshToken: "membre-refresh",
            accessTokenExpiresAt: "2030-01-01T00:00:00.000Z",
            refreshTokenExpiresAt: "2030-02-01T00:00:00.000Z",
            user: {
              id: "m1",
              name: "Membre",
              email: "membre1@amaki.fr",
              role: "MEMBRE",
              status: "Actif",
            },
          },
        })
      )
    );

    const session = await loginRequest("membre1@amaki.fr", "password");
    expect(session.user.role).toBe("MEMBRE");
    expect(await getAccessToken()).toBe("membre-access");
    expect(await getRefreshToken()).toBe("membre-refresh");
    expect(order.indexOf(`delete:${ACCESS_KEY}`)).toBeGreaterThanOrEqual(0);
    expect(order.indexOf(`delete:${REFRESH_KEY}`)).toBeGreaterThanOrEqual(0);
    expect(order.indexOf(`delete:${ACCESS_KEY}`)).toBeLessThan(
      order.indexOf(`set:${REFRESH_KEY}`)
    );
  });
});

describe("logout", () => {
  beforeEach(async () => {
    store.clear();
    __resetRefreshFlightForTests();
    await saveTokens("a", "r");
  });

  it("clear local même si réseau échoue", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      })
    );

    await logoutRequest();
    expect(await getRefreshToken()).toBeNull();
  });
});

describe("fetchApiResponse FormData vs JSON", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("détecte FormData natif et duck-type RN (getParts)", () => {
    expect(isFormDataBody(new FormData())).toBe(true);
    expect(isFormDataBody({ foo: 1 })).toBe(false);
    expect(isFormDataBody(null)).toBe(false);
    const rnLike = {
      append: () => undefined,
      getParts: () => [],
    };
    expect(isFormDataBody(rnLike)).toBe(true);
  });

  it("body objet JS → JSON.stringify + application/json", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { success: true, data: {} }));
    vi.stubGlobal("fetch", fetchMock);

    await fetchApiResponse("/api/v1/me/x", {
      method: "POST",
      body: { a: 1 },
      accessToken: "tok",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/json");
    expect(headers.Authorization).toBe("Bearer tok");
    expect(init.body).toBe(JSON.stringify({ a: 1 }));
  });

  it("FormData → body brut, aucun Content-Type forcé, auth conservé", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { success: true, data: {} }));
    vi.stubGlobal("fetch", fetchMock);

    const form = new FormData();
    form.append("targetType", "cotisation-mensuelle");
    form.append("amount", "10");

    await fetchApiResponse("/api/v1/me/payments/bank-transfer", {
      method: "POST",
      body: form,
      accessToken: "tok-2",
    });

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBeUndefined();
    expect(headers.Authorization).toBe("Bearer tok-2");
    expect(init.body).toBe(form);
    expect(init.method).toBe("POST");
  });

  it("duck-type RN FormData → pas de JSON.stringify", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { success: true, data: {} }));
    vi.stubGlobal("fetch", fetchMock);

    const rnForm = {
      append: vi.fn(),
      getParts: vi.fn(() => []),
    };

    await fetchApiResponse("/api/v1/me/payments/bank-transfer", {
      method: "POST",
      body: rnForm,
      accessToken: "t",
    });

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBeUndefined();
    expect(init.body).toBe(rnForm);
    expect(typeof init.body).not.toBe("string");
  });

  it("NETWORK_ERROR → message UX propre (sans diagnostic host)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Network request failed");
      })
    );

    await expect(
      fetchApiResponse("/api/v1/auth/login", { method: "POST" })
    ).rejects.toMatchObject({
      code: "NETWORK_ERROR",
      status: 0,
      message:
        "Serveur injoignable. Vérifiez EXPO_PUBLIC_API_URL et le réseau.",
    });
  });
});

describe("corrélation X-Correlation-Id après refresh", () => {
  beforeEach(async () => {
    store.clear();
    __resetRefreshFlightForTests();
    vi.unstubAllGlobals();
    await saveTokens("access-old", "refresh-1");
  });

  it("propage extraHeaders sur le retry post-401", async () => {
    let reponsesHits = 0;
    const fetchMock = vi.fn(async (url: string) => {
      const u = String(url);
      if (u.includes("/auth/refresh")) {
        return jsonResponse(200, {
          success: true,
          data: {
            accessToken: "access-new",
            refreshToken: "refresh-2",
            accessTokenExpiresAt: "2030-01-01T00:00:00.000Z",
            refreshTokenExpiresAt: "2030-02-01T00:00:00.000Z",
            user: {
              id: "u1",
              name: "Ada",
              email: "a@example.com",
              role: "MEMBRE",
              status: "Actif",
            },
          },
        });
      }
      if (u.includes("/reponses")) {
        reponsesHits += 1;
        if (reponsesHits === 1) {
          return jsonResponse(401, {
            success: false,
            error: { code: "UNAUTHENTICATED", message: "expiré" },
          });
        }
        return jsonResponse(200, {
          success: true,
          data: {
            id: "r1",
            estComplet: false,
            requiredTotal: 1,
            requiredAnswered: 1,
          },
        });
      }
      return jsonResponse(500, {
        success: false,
        error: { code: "INTERNAL_ERROR", message: "unexpected" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    await authenticatedFetch("/api/v1/me/sondages/s1/reponses", {
      method: "POST",
      body: { items: [], mode: "partial" },
      extraHeaders: { "X-Correlation-Id": "qs_retry_corr_01" },
    });

    expect(reponsesHits).toBe(2);
    const reponseCalls = fetchMock.mock.calls.filter((c) =>
      String(c[0]).includes("/reponses")
    );
    expect(reponseCalls.length).toBe(2);
    for (const [, init] of reponseCalls as unknown as Array<
      [string, RequestInit]
    >) {
      const headers = init.headers as Record<string, string>;
      expect(headers["X-Correlation-Id"]).toBe("qs_retry_corr_01");
    }
  });
});

describe("session — phase 4D (epoch post-SecureStore + timeout)", () => {
  beforeEach(async () => {
    store.clear();
    __resetRefreshFlightForTests();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.mocked(SecureStore.getItemAsync).mockImplementation(async (key) =>
      store.get(key) ?? null
    );
  });

  it("D3 : bump epoch pendant getAccessToken → fetch données non appelé", async () => {
    await saveTokens("a-access", "a-refresh");
    let releaseRead!: () => void;
    const readGate = new Promise<void>((r) => {
      releaseRead = r;
    });
    let accessReads = 0;
    vi.mocked(SecureStore.getItemAsync).mockImplementation(async (key) => {
      if (key === ACCESS_KEY) {
        accessReads += 1;
        // Première lecture = authenticatedRequest ; suivantes (logout) non bloquées.
        if (accessReads === 1) await readGate;
        return store.get(key) ?? null;
      }
      return store.get(key) ?? null;
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/auth/logout")) {
        return jsonResponse(200, { success: true, data: { revoked: true } });
      }
      return jsonResponse(200, { success: true, data: { ok: true } });
    });
    vi.stubGlobal("fetch", fetchMock);

    const pending = authenticatedFetch("/api/v1/me/sondages/s1");
    await Promise.resolve();
    await logoutRequest();
    releaseRead();
    await expect(pending).rejects.toMatchObject({ code: "UNAUTHENTICATED" });

    const dataCalls = fetchMock.mock.calls.filter((c) =>
      String(c[0]).includes("/me/sondages")
    );
    expect(dataCalls.length).toBe(0);
  });

  it("D1 : timeout client → REQUEST_TIMEOUT", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>(() => {
            /* never resolves */
          })
      )
    );
    const pending = fetchApiResponse("/api/v1/me/sondages/s1", {
      timeoutMs: 50,
    });
    const assertion = expect(pending).rejects.toMatchObject({
      code: "REQUEST_TIMEOUT",
    });
    await vi.advanceTimersByTimeAsync(60);
    await assertion;
    vi.useRealTimers();
  });

  it("A : en-têtes reçus mais corps JSON bloqué → REQUEST_TIMEOUT", async () => {
    vi.useFakeTimers();
    const hungBody = {
      text: () =>
        new Promise<string>(() => {
          /* never resolves */
        }),
    } as unknown as Response;
    Object.defineProperty(hungBody, "ok", { value: true });
    Object.defineProperty(hungBody, "status", { value: 200 });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => hungBody)
    );

    const pending = apiRequest<{ ok: boolean }>("/api/v1/me/sondages/s1", {
      timeoutMs: 80,
    });
    const assertion = expect(pending).rejects.toMatchObject({
      code: "REQUEST_TIMEOUT",
    });
    await vi.advanceTimersByTimeAsync(100);
    await assertion;
    vi.useRealTimers();
  });

  it("A : retry après renouvellement — chaque tentative JSON a son budget corps", async () => {
    vi.useFakeTimers();
    await saveTokens("access-old", "refresh-tok");

    let sondageAttempts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo) => {
        const url = String(input);
        if (url.includes("/auth/refresh")) {
          return Promise.resolve(
            jsonResponse(200, {
              success: true,
              data: sessionPayload("access-new", "refresh-new"),
            })
          );
        }
        if (url.includes("/me/sondages")) {
          sondageAttempts += 1;
          if (sondageAttempts === 1) {
            return Promise.resolve(
              jsonResponse(401, {
                success: false,
                error: { code: "UNAUTHENTICATED", message: "expiré" },
              })
            );
          }
          // 2e tentative : en-têtes OK, corps bloqué
          const hungBody = {
            text: () =>
              new Promise<string>(() => {
                /* never */
              }),
          } as unknown as Response;
          Object.defineProperty(hungBody, "ok", { value: true });
          Object.defineProperty(hungBody, "status", { value: 200 });
          return Promise.resolve(hungBody);
        }
        return Promise.resolve(jsonResponse(200, { success: true, data: {} }));
      })
    );

    const pending = authenticatedFetch<{ ok: boolean }>(
      "/api/v1/me/sondages/s1",
      { timeoutMs: 80 }
    );
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    const assertion = expect(pending).rejects.toMatchObject({
      code: "REQUEST_TIMEOUT",
    });
    await vi.advanceTimersByTimeAsync(120);
    await assertion;
    expect(sondageAttempts).toBe(2);
    vi.useRealTimers();
  });
});
