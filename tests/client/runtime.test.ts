import { afterEach, expect, test, vi } from "vitest";
import { loadRuntime } from "../../src/client/runtime";

const URL = "http://127.0.0.1:54321";
const PUBLISHABLE = "sb_publishable_local";

function environment(mode: "production" | "development", url: string, key: string) {
  vi.stubEnv("NODE_ENV", mode);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", key);
}

afterEach(() => vi.unstubAllEnvs());

test("los mocks solo existen fuera de producción y sin configurar Supabase", async () => {
  environment("development", "", "");
  expect((await loadRuntime()).demo).toBeDefined();
  for (const [mode, url, key] of [
    ["production", "", ""],
    ["production", URL, PUBLISHABLE],
    ["development", URL, PUBLISHABLE],
    ["development", URL, ""],
    ["development", "", PUBLISHABLE],
  ] as const) {
    environment(mode, url, key);
    expect((await loadRuntime()).demo, `${mode} ${url} ${key}`).toBeUndefined();
  }
});

test("Supabase exige las dos variables y rechaza cualquier clave no publicable", async () => {
  environment("production", URL, PUBLISHABLE);
  expect((await loadRuntime()).auth.configured).toBe(true);
  for (const [url, key] of [
    [URL, ""],
    ["", PUBLISHABLE],
    [URL, "sb_secret_local"],
    // Los JWT heredados no distinguen a simple vista anon de service_role.
    [URL, "eyJhbGciOiJIUzI1NiJ9.e30.firma"],
  ] as const) {
    environment("production", url, key);
    const { auth } = await loadRuntime();
    expect(auth.configured, key).toBe(false);
    await expect(auth.getAccessToken()).resolves.toBeNull();
  }
});
