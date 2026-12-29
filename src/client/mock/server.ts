import { addDays, parseDate } from "../format";
import type { AuditEvent, Change, ErrorCode, Membership, NewChange, NewProject, Project } from "../types";
import type { MockDb } from "./fixtures";

/**
 * Backend ficticio que responde como docs/openapi.yaml. Implementa `fetch` para que la interfaz use
 * el mismo cliente REST que en producción. No es una referencia de seguridad: eso corresponde a RLS.
 */

export type MockOperation =
  | "getMe"
  | "listClients"
  | "listProjects"
  | "createProject"
  | "getProject"
  | "listChanges"
  | "createChange"
  | "submitChange"
  | "decideChange"
  | "listEvents";

export type MockServerOptions = {
  /** Se llaman en cada petición para que varias pestañas compartan el mismo estado. */
  read: () => MockDb;
  write: (db: MockDb) => void;
  /** Permite a las pruebas forzar un estado de error en una operación. */
  takeFault?: (operation: MockOperation) => number | undefined;
  delay?: () => number;
  now?: () => Date;
  newId?: () => string;
};

const STATUS: Record<ErrorCode, number> = {
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  invalid: 422,
  internal: 500,
};

const MESSAGE: Record<ErrorCode, string> = {
  bad_request: "La petición no se puede leer.",
  unauthorized: "El token falta o no es válido.",
  forbidden: "Tu rol no permite esta operación.",
  not_found: "El recurso no existe o no es visible.",
  conflict: "La operación no es posible en el estado actual.",
  invalid: "Hay campos con valores no admitidos.",
  internal: "Fallo interno.",
};

class Failure extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_PREFIX = "mock-token:";
export const mockToken = (userId: string) => `${TOKEN_PREFIX}${userId}`;

const ROUTES: [string, RegExp, MockOperation][] = [
  ["GET", /^\/me$/, "getMe"],
  ["GET", /^\/organizations\/([^/]+)\/clients$/, "listClients"],
  ["GET", /^\/organizations\/([^/]+)\/projects$/, "listProjects"],
  ["POST", /^\/organizations\/([^/]+)\/projects$/, "createProject"],
  ["GET", /^\/organizations\/([^/]+)\/projects\/([^/]+)$/, "getProject"],
  ["GET", /^\/organizations\/([^/]+)\/projects\/([^/]+)\/changes$/, "listChanges"],
  ["POST", /^\/organizations\/([^/]+)\/projects\/([^/]+)\/changes$/, "createChange"],
  ["POST", /^\/organizations\/([^/]+)\/projects\/([^/]+)\/changes\/([^/]+)\/submit$/, "submitChange"],
  ["POST", /^\/organizations\/([^/]+)\/projects\/([^/]+)\/changes\/([^/]+)\/decision$/, "decideChange"],
  ["GET", /^\/organizations\/([^/]+)\/projects\/([^/]+)\/events$/, "listEvents"],
];

const isText = (value: unknown, max: number) =>
  typeof value === "string" && /\S/.test(value) && [...value].length <= max;
const isCount = (value: unknown, max: number) =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max;

function fields(body: unknown, keys: string[]) {
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new Failure("invalid");
  const found = Object.keys(body);
  if (found.length !== keys.length || !keys.every((key) => found.includes(key))) throw new Failure("invalid");
  return body as Record<string, unknown>;
}

function readProject(body: unknown): NewProject {
  const input = fields(body, ["name", "clientId", "baseBudgetCents", "baseDueDate"]);
  if (
    !isText(input.name, 160) ||
    typeof input.clientId !== "string" ||
    !UUID.test(input.clientId) ||
    !isCount(input.baseBudgetCents, Number.MAX_SAFE_INTEGER) ||
    typeof input.baseDueDate !== "string" ||
    Number.isNaN(parseDate(input.baseDueDate))
  ) {
    throw new Failure("invalid");
  }
  return input as NewProject;
}

function readChange(body: unknown): NewChange {
  const input = fields(body, ["title", "scope", "extraCents", "extraDays"]);
  if (
    !isText(input.title, 160) ||
    !isText(input.scope, 5000) ||
    !isCount(input.extraCents, Number.MAX_SAFE_INTEGER) ||
    !isCount(input.extraDays, 3650)
  ) {
    throw new Failure("invalid");
  }
  return input as NewChange;
}

function readDecision(body: unknown): string | undefined {
  const decision = (body as { decision?: unknown } | null)?.decision;
  if (decision === "approved") {
    fields(body, ["decision"]);
    return undefined;
  }
  if (decision !== "rejected") throw new Failure("invalid");
  const { reason } = fields(body, ["decision", "reason"]);
  if (!isText(reason, 1000)) throw new Failure("invalid");
  return reason as string;
}

export function createMockFetch(options: MockServerOptions): typeof fetch {
  const now = options.now ?? (() => new Date());
  const newId = options.newId ?? (() => crypto.randomUUID());

  function handle(operation: MockOperation, params: string[], token: string | undefined, body: () => unknown) {
    const db = options.read();
    const user = db.users.find((candidate) => token === mockToken(candidate.id));
    if (!user) throw new Failure("unauthorized");
    if (operation === "getMe") {
      const memberships = user.memberships
        .filter((membership) => membership.active)
        .map(({ active: _active, ...membership }): Membership => membership);
      return { status: 200, body: { userId: user.id, memberships } };
    }

    if (params.some((param) => !UUID.test(param))) throw new Failure("bad_request");
    const [orgId, projectId, changeId] = params;
    const membership = user.memberships.find((item) => item.active && item.organization.id === orgId);
    if (!membership || !orgId) throw new Failure("not_found");
    const isAgency = membership.role === "agency";
    const requireAgency = () => {
      if (!isAgency) throw new Failure("forbidden");
    };

    const visibleProjects = db.projects.filter(
      (project) =>
        project.organizationId === orgId &&
        (membership.role === "agency" || project.base.clientId === membership.clientId),
    );
    const isVisible = (change: Change) => isAgency || change.status !== "draft";

    const record = (project: Project, kind: AuditEvent["kind"], data: Pick<AuditEvent, "change" | "base">) => {
      const sequence = db.events.filter((event) => event.projectId === project.id).length + 1;
      db.events.push({
        sequence,
        actorId: user.id,
        occurredAt: now().toISOString(),
        kind,
        projectId: project.id,
        ...structuredClone(data),
      });
      options.write(db);
    };

    if (operation === "listClients") {
      requireAgency();
      return { status: 200, body: db.clients[orgId] ?? [] };
    }
    if (operation === "listProjects") return { status: 200, body: visibleProjects };
    if (operation === "createProject") {
      requireAgency();
      const base = readProject(body());
      if (!db.clients[orgId]?.some((client) => client.id === base.clientId)) throw new Failure("not_found");
      const project: Project = {
        id: newId(),
        organizationId: orgId,
        base,
        budgetCents: base.baseBudgetCents,
        dueDate: base.baseDueDate,
      };
      db.projects.push(project);
      record(project, "project_created", { base });
      return { status: 201, body: project };
    }

    const project = visibleProjects.find((candidate) => candidate.id === projectId);
    if (!project) throw new Failure("not_found");
    if (operation === "getProject") return { status: 200, body: project };

    const changes = db.changes.filter((change) => change.projectId === project.id && isVisible(change));
    if (operation === "listChanges") return { status: 200, body: changes };
    if (operation === "listEvents") {
      const visible = new Set(changes.map((change) => change.id));
      const events = db.events.filter(
        (event) => event.projectId === project.id && (!event.change || visible.has(event.change.id)),
      );
      return { status: 200, body: events };
    }
    if (operation === "createChange") {
      requireAgency();
      const change: Change = { id: newId(), projectId: project.id, proposal: readChange(body()), status: "draft" };
      db.changes.push(change);
      record(project, "drafted", { change });
      return { status: 201, body: change };
    }

    const change = changes.find((candidate) => candidate.id === changeId);
    if (!change) throw new Failure("not_found");
    if (operation === "submitChange") {
      requireAgency();
      if (change.status !== "draft") throw new Failure("conflict");
      change.status = "submitted";
      record(project, "submitted", { change });
      return { status: 200, body: change };
    }

    if (isAgency) throw new Failure("forbidden");
    const reason = readDecision(body());
    if (change.status !== "submitted") throw new Failure("conflict");
    if (reason === undefined) {
      const budgetCents = project.budgetCents + change.proposal.extraCents;
      if (!Number.isSafeInteger(budgetCents)) throw new Failure("conflict");
      project.budgetCents = budgetCents;
      project.dueDate = addDays(project.dueDate, change.proposal.extraDays);
      change.status = "approved";
    } else {
      change.status = "rejected";
      change.reason = reason;
    }
    record(project, change.status, { change });
    return { status: 200, body: change };
  }

  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, "http://mock.local");
    const method = init?.method ?? "GET";
    const reply = (status: number, body: unknown) =>
      Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
    const fail = (code: ErrorCode, status = STATUS[code]) => reply(status, { code, message: MESSAGE[code] });

    const wait = options.delay?.() ?? 0;
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    init?.signal?.throwIfAborted();

    const path = url.pathname.replace(/^\/api\/v1/, "");
    for (const [routeMethod, pattern, operation] of ROUTES) {
      const match = pattern.exec(path);
      if (!match || routeMethod !== method) continue;
      const fault = options.takeFault?.(operation);
      if (fault) {
        const code = (Object.keys(STATUS) as ErrorCode[]).find((key) => STATUS[key] === fault) ?? "internal";
        return fail(code, fault);
      }
      try {
        const token = new Headers(init?.headers).get("Authorization")?.replace(/^Bearer /, "");
        const result = handle(operation, match.slice(1).map(decodeURIComponent), token, () => {
          try {
            return JSON.parse(String(init?.body));
          } catch {
            throw new Failure("bad_request");
          }
        });
        return reply(result.status, result.body);
      } catch (error) {
        return fail(error instanceof Failure ? error.code : "internal");
      }
    }
    return fail("not_found");
  };
}
