import { afterEach, expect, test, vi } from "vitest";
import { endpoint } from "../../src/server/api";

const orgId = "20000000-0000-4000-8000-000000000001";
const ctx = { params: Promise.resolve({ orgId }) };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function fakeAuth() {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ id: orgId, role: "authenticated" }));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

function request(body: string) {
  return new Request("http://localhost/", { method: "POST", headers: { authorization: "Bearer example" }, body });
}

test("missing bearer is rejected without a connection", async () => {
  const response = await endpoint("getMe")(new Request("http://localhost/"), ctx);
  expect(response.status).toBe(401);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toMatchObject({ code: "unauthorized" });
});

test.each([
  ["createProject", "{", 400],
  ["createProject", '{"name":"x","baseBudgetCents":1,"baseDueDate":"2027-02-29","clientId":"' + orgId + '"}', 422],
  ["createChange", '{"title":"x","scope":"x","extraCents":-1,"extraDays":0}', 422],
  ["createChange", '{"title":" ","scope":"x","extraCents":0,"extraDays":0}', 422],
  ["createChange", '{"title":"x","scope":"x","extraCents":0,"extraDays":0.5}', 422],
  ["createChange", '{"title":"x","scope":"x","extraCents":0,"extraDays":0,"status":"approved"}', 422],
  ["decideChange", '{"decision":"rejected"}', 422],
  ["decideChange", '{"decision":"approved","reason":"x"}', 422],
] as const)("validate %s %s before RPC", async (op, body, status) => {
  const fetcher = fakeAuth();
  const response = await endpoint(op)(request(body), ctx);
  expect(response.status).toBe(status);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test("internal failures are redacted and the same bearer reaches both services", async () => {
  const fetcher = fakeAuth().mockResolvedValueOnce(Response.json({ message: "private" }, { status: 500 }));
  const response = await endpoint("listProjects")(request(""), ctx);
  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({ code: "internal", message: "fallo interno sin detalles privados" });
  expect(fetcher).toHaveBeenCalledTimes(2);
  for (const [, init] of fetcher.mock.calls) {
    expect(init).toMatchObject({ cache: "no-store", headers: { authorization: "Bearer example" } });
  }
});
