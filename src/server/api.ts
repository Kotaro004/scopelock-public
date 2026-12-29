import { z } from "zod";

const errors = {
  400: ["bad_request", "UUID o JSON ilegible"],
  401: ["unauthorized", "token ausente o inválido"],
  403: ["forbidden", "rol sin permiso en recurso visible"],
  404: ["not_found", "recurso inexistente o no visible"],
  409: ["conflict", "transición inválida o totales fuera de rango"],
  422: ["invalid", "campos inválidos"],
  500: ["internal", "fallo interno sin detalles privados"],
} as const;

type Status = keyof typeof errors;

class ApiError extends Error {
  constructor(readonly status: Status) {
    super(errors[status][0]);
  }
}

function json(data: unknown, status: number) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

// OpenAPI limits count Unicode code points, not UTF-16 code units.
const text = (max: number) => z.string().regex(/\S/u).refine(
  value => !/[\u0000\uD800-\uDFFF]/u.test(value) && Array.from(value).length <= max,
);
const cents = z.int().nonnegative();
const bodies = {
  createProject: z.strictObject({
    name: text(160),
    clientId: z.guid(),
    baseBudgetCents: cents,
    baseDueDate: z.iso.date().refine(value => !value.startsWith("0000")),
  }),
  createChange: z.strictObject({
    title: text(160), scope: text(5000), extraCents: cents, extraDays: z.int().min(0).max(3650),
  }),
  decideChange: z.discriminatedUnion("decision", [
    z.strictObject({ decision: z.literal("approved") }),
    z.strictObject({ decision: z.literal("rejected"), reason: text(1000) }),
  ]),
};

type Operation = keyof typeof bodies | "submitChange" | "getMe" | "listClients" |
  "listProjects" | "getProject" | "listChanges" | "listEvents";
type Params = { orgId?: string; projectId?: string; changeId?: string };

async function parseBody(request: Request, op: keyof typeof bodies) {
  const body: unknown = await request.json().catch(() => { throw new ApiError(400); });
  const result = bodies[op].safeParse(body);
  if (!result.success) {
    const badId = result.error.issues.some(issue => issue.code === "invalid_format" && issue.format === "guid");
    throw new ApiError(badId ? 400 : 422);
  }
  return result.data;
}

// Request-scoped Supabase HTTP client. Both Auth and PostgREST receive the
// same access token. No session persistence, refresh, automatic retry or cache.
async function userClient(request: Request) {
  const authorization = request.headers.get("authorization");
  if (!authorization || !/^Bearer [^\s]+$/i.test(authorization)) throw new ApiError(401);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const apikey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !apikey || apikey.startsWith("sb_secret_")) throw new ApiError(500);

  const call = (path: string, args?: object) => fetch(new URL(path, url), {
    method: args ? "POST" : "GET",
    headers: { authorization, apikey, "Content-Type": "application/json" },
    body: args ? JSON.stringify(args) : undefined,
    cache: "no-store",
    redirect: "manual",
  });
  const auth = await call("/auth/v1/user");
  if ([400, 401, 403].includes(auth.status)) throw new ApiError(401);
  if (!auth.ok) throw new ApiError(500);
  const user = await auth.json();
  if (!user?.id || user.role !== "authenticated") throw new ApiError(401);

  return async (rpc: "scope_read" | "scope_write", args: object) => {
    const response = await call("/rest/v1/rpc/" + rpc, args);
    if (response.status === 401) throw new ApiError(401);
    const data = await response.json();
    if (response.ok) return data;
    switch (data?.code) {
      case "PT400": throw new ApiError(400);
      case "PT403": throw new ApiError(403);
      case "PT404": throw new ApiError(404);
      case "PT409": throw new ApiError(409);
      case "PT422": throw new ApiError(422);
      default: throw new ApiError(500);
    }
  };
}

export function endpoint(op: Operation) {
  return async (request: Request, context: { params: Promise<Params> }) => {
    try {
      const rpc = await userClient(request);
      const params = (await context.params) ?? {};
      if (Object.values(params).some(id => !z.guid().safeParse(id).success)) throw new ApiError(400);
      const args = { op, org: params.orgId ?? null, project: params.projectId ?? null };
      if (op === "submitChange" || op === "createProject" || op === "createChange" || op === "decideChange") {
        const payload = op === "submitChange" ? null : await parseBody(request, op);
        const result = await rpc("scope_write", { ...args, change_id: params.changeId ?? null, payload });
        return json(result, op === "createProject" || op === "createChange" ? 201 : 200);
      }
      return json(await rpc("scope_read", args), 200);
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 500;
      const [code, message] = errors[status];
      return json({ code, message }, status);
    }
  };
}
