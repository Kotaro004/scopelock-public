import { guid } from "zod";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

// These tests mutate a disposable local Supabase instance. Never read a remote URL.
const supabase = "http://127.0.0.1:54321";
const api = process.env.BACKEND_RUNTIME === "worker" ? "http://127.0.0.1:8787" : "http://127.0.0.1:3000";
const id = (kind: number, n: number) => `${kind}0000000-0000-4000-8000-00000000000${n}`;
const north = id(2, 1);
const south = id(2, 2);
const org = "/organizations/" + north;
const projects = org + "/projects";
const base = { name: "Test", clientId: id(3, 1), baseBudgetCents: 200000, baseDueDate: "2027-05-10" };
const proposal = { title: "Test", scope: "Extra", extraCents: 35000, extraDays: 3 };
const approve = { decision: "approved" };
const tokens = new Map<number, string>();
const apikey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

async function login(n: number) {
  const res = await fetch(supabase + "/auth/v1/token?grant_type=password", {
    method: "POST", headers: { apikey, "Content-Type": "application/json" },
    body: JSON.stringify({ email: `demo${n}@example.test`, password: "Local-only-demo-2026" }),
  });
  expect(res.status).toBe(200);
  tokens.set(n, (await res.json()).access_token);
}

function headers(user: number) {
  return { authorization: "Bearer " + (tokens.get(user) ?? "invalid"), "Content-Type": "application/json" };
}

async function call(user: number, path: string, payload?: object) {
  const res = await fetch(api + "/api/v1" + path, {
    method: payload ? "POST" : "GET", headers: headers(user), body: JSON.stringify(payload),
  });
  expect(res.headers.get("cache-control")).toBe("private, no-store");
  const data = await res.json();
  if (!res.ok) {
    const codes: Record<number, string> = {
      400: "bad_request", 401: "unauthorized", 403: "forbidden", 404: "not_found",
      409: "conflict", 422: "invalid", 500: "internal",
    };
    expect(data).toEqual({ code: codes[res.status], message: expect.any(String) });
  }
  return { status: res.status, data };
}

async function check(user: number, path: string, status = 200, payload?: object) {
  const result = await call(user, path, payload);
  expect(result.status, path + " " + JSON.stringify(result.data)).toBe(status);
  return result.data;
}

async function direct(user: number, path: string, method = "GET", body?: object) {
  return fetch(supabase + "/rest/v1/" + path, {
    method, headers: { ...headers(user), apikey }, body: JSON.stringify(body),
  });
}

describe.runIf(process.env.BACKEND_RUNTIME === "worker" || process.env.BACKEND_RUNTIME === "next")("local Supabase", () => {
  const sql = postgres("postgres://postgres:postgres@127.0.0.1:54322/postgres");
  beforeAll(async () => {
    expect(apikey).toBeTruthy();
    for (let n = 1; n <= 6; n++) await login(n);
  }, 30000);
  afterAll(() => sql.end());

  test("direct JWT RPC rejects invalid bodies without writing any tenant data", async () => {
    // Read every row, including hidden drafts, internal counters and audit snapshots.
    async function snapshot() {
      const [state] = await sql`
        select
          (select jsonb_agg(p order by organization_id,id) from public.projects p) projects,
          (select jsonb_agg(c order by organization_id,project_id,id) from public.changes c) changes,
          (select jsonb_agg(e order by organization_id,project_id,sequence) from public.audit_events e) events`;
      return state;
    }
    const [acl] = await sql`
      select has_function_privilege('authenticated',
        'scope_private.scope_write(text,uuid,uuid,uuid,jsonb)', 'execute') as bypass`;
    expect(acl.bypass).toBe(false);

    const write = (op: string, project: string | null, change_id: string | null, payload: unknown) =>
      direct(op === "decideChange" ? 2 : 1, "rpc/scope_write", "POST",
        { op, org: north, project, change_id, payload });

    async function invalid(op: string, project: string | null, change: string | null,
      bodies: unknown[], status = 422) {
      const before = await snapshot();
      for (const [index, body] of bodies.entries()) {
        const response = await write(op, project, change, body);
        const label = `${op} invalid case ${index}`;
        expect(response.status, label).toBe(status);
        expect(await response.json(), label).toMatchObject({ code: "PT" + status });
        expect(await snapshot(), label).toEqual(before);
      }
    }

    await invalid("createProject", null, null, [
      null, 1, [], {}, { ...base, actorId: id(1, 2) }, { ...base, clientId: null },
      ...[false, 0, {}, null, " ", "\u00a0\ufeff", "x".repeat(161)].map(name => ({ ...base, name })),
      ...["0", null, true, -1, 0.1, 9007199254740992].map(baseBudgetCents => ({ ...base, baseBudgetCents })),
      ...["today", "infinity", "2027-02-29", "2028-04-31", "2028-1-01", "0000-01-01",
        "2028-01-01T00:00:00Z", "01/01/2028", 20280101].map(baseDueDate => ({ ...base, baseDueDate })),
    ]);
    await invalid("createProject", null, null, [
      { ...base, clientId: base.clientId.replaceAll("-", "") }, { ...base, clientId: "bad" },
    ], 400);

    const created = await write("createProject", null, null, {
      ...base, name: "🧪".repeat(160), baseDueDate: "2028-02-29", baseBudgetCents: 0,
    });
    expect(created.status).toBe(200);
    const project = (await created.json()).id;
    await invalid("createChange", project, null, [
      { ...proposal, status: "submitted" }, { ...proposal, title: [] },
      { ...proposal, title: "x".repeat(161) }, { ...proposal, scope: "x".repeat(5001) },
      { ...proposal, scope: "\n\t" }, { ...proposal, scope: { text: "bad" } },
      { title: "Test", scope: "Extra", extraCents: 0 },
      ...["1", null, false, -1, 0.01, 9007199254740992].map(extraCents => ({ ...proposal, extraCents })),
      ...["1", null, false, -1, 1.5, 3651].map(extraDays => ({ ...proposal, extraDays })),
    ]);
    const draft = await write("createChange", project, null, {
      ...proposal, extraDays: 3650, extraCents: Number.MAX_SAFE_INTEGER, scope: "x".repeat(5000),
    });
    expect(draft.status).toBe(200);
    const change = (await draft.json()).id;
    await invalid("submitChange", project, change, [{}, { status: "approved" }, "submit", []]);
    expect((await write("submitChange", project, change, null)).status).toBe(200);

    await invalid("decideChange", project, change, [
      null, {}, { decision: null }, { decision: "approve" }, { decision: ["approved"] },
      { ...approve, reason: null }, { ...approve, reason: "extra" }, { ...approve, actorId: id(1, 1) },
      { decision: "rejected" }, { decision: "rejected", reason: "ok", extra: true },
      ...[true, null, {}, 123, " ", "\u2003", "x".repeat(1001)].map(reason => ({ decision: "rejected", reason })),
    ]);
    const rejected = await write("decideChange", project, change, { decision: "rejected", reason: "x".repeat(1000) });
    expect(rejected.status).toBe(200);
    expect(await rejected.json()).toMatchObject({ status: "rejected", reason: "x".repeat(1000) });
  }, 90000);

  test("JWT, directory and membership visibility", async () => {
    await check(0, "/me", 401);
    expect(await check(6, "/me")).toEqual({ userId: id(1, 6), memberships: [] });
    expect(await check(2, "/me")).toEqual({ userId: id(1, 2), memberships: [
      { organization: { id: north, name: "Agencia Norte" }, role: "client", clientId: id(3, 1) },
    ] });
    expect(await check(1, org + "/clients")).toEqual([
      { id: id(3, 1), name: "Nube" }, { id: id(3, 2), name: "Estrella" },
    ]);
    await check(1, "/organizations/bad/clients", 400);
    await check(2, org + "/clients", 403);
    await check(4, org + "/clients", 404);
    await check(1, "/organizations/" + south + "/projects", 404);
    await check(1, projects, 400, { ...base, clientId: "bad" });
    await check(1, projects, 404, { ...base, clientId: id(3, 3) });
    await check(2, projects, 403, base);
    await check(1, projects, 422, { ...base, role: "agency" });
  }, 30000);

  test("scope_writer holds only its own privileges and API roles cannot reach it", async () => {
    const [roles] = await sql`select
      (select count(*)::int from pg_auth_members where member = 'scope_writer'::regrole) as parents,
      (select array_agg(member::regrole::text) from (select distinct member from pg_auth_members
        where roleid = 'scope_writer'::regrole) m) as members,
      has_schema_privilege('scope_writer', 'auth', 'usage') as auth_usage,
      (select rolcanlogin or rolsuper or rolbypassrls from pg_roles where rolname = 'scope_writer') as elevated,
      (select bool_and(relrowsecurity and relforcerowsecurity) from pg_class
        where relnamespace = 'public'::regnamespace and relkind = 'r') as forced_rls`;
    expect(roles).toEqual({ parents: 0, members: ["postgres"], auth_usage: false, elevated: false, forced_rls: true });

    // scope_read runs as the caller, so authenticated needs these two serializers and nothing else.
    const allowed = await sql`select p.proname from pg_proc p
      where p.pronamespace = 'scope_private'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')
      order by 1`;
    expect(allowed.map(row => row.proname)).toEqual(["change_json", "project_json"]);

    // A grant to authenticated must not reach the writer. Everything is rolled back.
    const code = async (db: postgres.TransactionSql, statement: string) => {
      try {
        await db.savepoint(nested => nested.unsafe(statement));
        return "ok";
      } catch (error) {
        return (error as postgres.PostgresError).code;
      }
    };
    const rollback = new Error("rollback");
    await expect(sql.begin(async tx => {
      await tx`create table public.privilege_probe (id int)`;
      await tx`revoke all on public.privilege_probe from public, anon, service_role`;
      await tx`grant select on public.privilege_probe to authenticated`;
      await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: id(1, 2) })}, true)`;
      await tx`set local role authenticated`;
      expect(await code(tx, "select from public.privilege_probe")).toBe("ok");
      await tx`set local role scope_writer`;
      for (const statement of ["select from public.privilege_probe", "select from auth.users", "select auth.uid()"]) {
        expect(await code(tx, statement), statement).toBe("42501");
      }
      expect((await tx`select scope_private.actor_uid() as actor`)[0].actor).toBe(id(1, 2));
      throw rollback;
    })).rejects.toBe(rollback);

    // PostgREST's own login role. SET ROLE is checked against the session user, so postgres would not do.
    const gateway = postgres("postgres://authenticator:postgres@127.0.0.1:54322/postgres", { max: 1 });
    try {
      await expect(gateway.begin(async tx => {
        await tx`set local role authenticated`;
        for (const statement of [
          "set local role scope_writer",
          "grant scope_writer to authenticated",
          "select scope_private.actor_uid()",
          "select scope_private.valid_text('\"x\"', 1)",
          "select scope_private.checked_integer('1', 1)",
          "select scope_private.scope_write('getMe', null, null, null, null)",
          // The WHERE clause gets past safeupdate, which would otherwise hide the permission check.
          "update public.projects set budget_cents = 0 where true",
        ]) expect(await code(tx, statement), statement).toBe("42501");
        throw rollback;
      })).rejects.toBe(rollback);
    } finally {
      await gateway.end();
    }

    // Through Kong, the private schema is not exposed at all.
    for (const name of ["actor_uid", "scope_write"]) {
      const response = await fetch(supabase + "/rest/v1/rpc/" + name, {
        method: "POST", body: "{}", headers: { ...headers(1), apikey, "Content-Profile": "scope_private" },
      });
      expect(response.status, name).toBe(406);
    }
  }, 30000);

  test("a second agency and its client cannot share project IDs with the first", async () => {
    const southernProjects = "/organizations/" + south + "/projects";
    const project = await check(4, southernProjects, 201, { ...base, clientId: id(3, 3) });
    expect(await check(5, southernProjects + "/" + project.id)).toEqual(project);
    await check(1, projects + "/" + project.id, 404);
    await check(1, southernProjects + "/" + project.id, 404);
    expect(await (await direct(1, "projects?id=eq." + project.id)).json()).toEqual([]);
  }, 30000);

  test.each([{ baseDueDate: "9999-12-31" }, { baseBudgetCents: Number.MAX_SAFE_INTEGER }])(
    "totals outside the API range leave the submitted proposal intact %o", async limit => {
      const project = await check(1, projects, 201, { ...base, ...limit });
      const path = projects + "/" + project.id;
      const changes = path + "/changes";
      const draft = await check(1, changes, 201, proposal);
      const change = changes + "/" + draft.id;
      const sent = await check(1, change + "/submit", 200, {});
      await check(2, change + "/decision", 409, approve);
      expect(await check(2, changes)).toEqual([sent]);
      expect(await check(2, path)).toEqual(project);
      expect(await check(2, path + "/events")).toHaveLength(3);
    }, 30000,
  );

  test("RLS, hidden drafts, direct DML and concurrent decisions", async () => {
    const project = await check(1, projects, 201, base);
    expect(project).toEqual({ id: expect.any(String), organizationId: north, base,
      budgetCents: 200000, dueDate: "2027-05-10" });
    const path = projects + "/" + project.id;
    const changes = path + "/changes";
    const events = path + "/events";
    expect(await check(2, projects)).toContainEqual(project);
    expect(await check(3, projects)).not.toContainEqual(project);
    for (const user of [3, 4, 5]) {
      for (const resource of [path, changes, events]) await check(user, resource, 404);
      expect(await (await direct(user, "projects?id=eq." + project.id)).json()).toEqual([]);
    }
    await check(2, changes, 403, proposal);
    const draft = await check(1, changes, 201, proposal);
    expect(draft).toEqual({ id: expect.any(String), projectId: project.id, proposal, status: "draft" });
    const change = changes + "/" + draft.id;
    const decision = change + "/decision";
    expect(await check(2, changes)).toEqual([]);
    expect(await check(2, events)).toHaveLength(1);
    await check(2, decision, 404, approve);
    expect(await (await direct(2, "changes?id=eq." + draft.id)).json()).toEqual([]);
    expect(await (await direct(2, "audit_events?change_id=eq." + draft.id)).json()).toEqual([]);
    expect((await direct(1, "projects?id=eq." + project.id, "PATCH", { budget_cents: 1 })).status).toBe(403);
    expect((await direct(2, "changes?id=eq." + draft.id, "PATCH", { status: "approved" })).status).toBe(403);
    expect((await direct(1, "audit_events?project_id=eq." + project.id, "DELETE")).status).toBe(403);
    expect((await direct(1, "memberships", "POST", { user_id: id(1, 1) })).status).toBe(403);

    await check(1, change + "/submit", 200, {});
    await check(1, change + "/submit", 409, {});
    await check(2, change + "/submit", 403, {});
    await check(1, decision, 403, approve);
    await check(3, decision, 404, approve);
    await check(4, decision, 404, approve);
    await check(2, decision, 422, { decision: "rejected" });
    const other = await check(1, projects, 201, base);
    await check(2, decision.replace(project.id, other.id), 404, approve);
    expect((await direct(3, "rpc/scope_write", "POST", {
      op: "decideChange", org: north, project: project.id, change_id: draft.id, payload: approve,
    })).status).toBe(404);

    const results = await Promise.all([call(2, decision, approve), call(2, decision, approve)]);
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    const updated = { ...project, budgetCents: 235000, dueDate: "2027-05-13" };
    expect(await check(2, path)).toEqual(updated);
    const history = await check(2, events);
    expect(history).toMatchObject([
      { sequence: 1, kind: "project_created", base },
      { sequence: 2, kind: "drafted", change: draft },
      { sequence: 3, kind: "submitted", change: { ...draft, status: "submitted" } },
      { sequence: 4, kind: "approved", actorId: id(1, 2), change: { ...draft, status: "approved" } },
    ]);
    const second = await check(1, changes, 201, proposal);
    const next = changes + "/" + second.id;
    await check(1, next + "/submit", 200, {});
    const reject = { decision: "rejected", reason: "Sin presupuesto" };
    expect(await check(2, next + "/decision", 200, reject)).toEqual({ ...second, status: "rejected", reason: reject.reason });
    await check(2, next + "/decision", 409, approve);
    expect(await check(2, path)).toEqual(updated);

    try {
      await sql`update public.memberships set active=false where user_id=${id(1, 2)}`;
      await check(2, path, 404);
      await check(2, decision, 404, approve);
      expect((await direct(2, "rpc/scope_write", "POST", {
        op: "decideChange", org: north, project: project.id, change_id: draft.id, payload: approve,
      })).status).toBe(404);
      expect((await check(2, "/me")).memberships).toEqual([]);
      expect(await (await direct(2, "projects?id=eq." + project.id)).json()).toEqual([]);
    } finally {
      await sql`update public.memberships set active=true where user_id=${id(1, 2)}`;
    }
  }, 60000);

  test("a failed audit insert rolls back the transition, sequence and totals", async () => {
    const project = await check(1, projects, 201, base);
    const path = projects + "/" + project.id;
    const changes = path + "/changes";
    const draft = await check(1, changes, 201, proposal);
    const change = changes + "/" + draft.id;
    const sent = await check(1, change + "/submit", 200, {});
    const history = await check(1, path + "/events");
    // Unique partial index forces a real failure if another event is appended.
    const index = sql("fail_" + project.id);
    await sql`create unique index ${index} on public.audit_events(project_id)
      where project_id = ${sql.unsafe("'" + guid().parse(project.id) + "'")} and kind in ('submitted','approved')`;
    try {
      await check(2, change + "/decision", 500, approve);
      expect(await check(1, path)).toEqual(project);
      expect(await check(1, changes)).toEqual([sent]);
      expect(await check(1, path + "/events")).toEqual(history);
    } finally {
      await sql`drop index public.${index}`;
    }
    await check(2, change + "/decision", 200, approve);
    expect((await check(1, path + "/events"))[3].sequence).toBe(4);
  }, 30000);
});
