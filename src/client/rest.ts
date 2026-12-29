import type {
  AuditEvent,
  Change,
  Client,
  Decision,
  ErrorBody,
  ErrorCode,
  Me,
  NewChange,
  NewProject,
  Project,
} from "./types";

/** `network` cubre los fallos sin respuesta HTTP. El resto son códigos del contrato. */
export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode | "network",
    message: string,
    readonly status = 0,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type RestOptions = {
  getAccessToken: () => Promise<string | null>;
  fetch?: typeof fetch;
  baseUrl?: string;
};

const CODE_BY_STATUS: Record<number, ErrorCode> = {
  400: "bad_request",
  401: "unauthorized",
  403: "forbidden",
  404: "not_found",
  409: "conflict",
  422: "invalid",
};

export function createRestClient({
  getAccessToken,
  fetch: send = (...args) => fetch(...args),
  baseUrl = "/api/v1",
}: RestOptions) {
  async function request<T>(method: "GET" | "POST", path: string, options: { body?: unknown; signal?: AbortSignal } = {}) {
    const token = await getAccessToken().catch(() => {
      throw new ApiError("network", "No se pudo renovar la sesión.");
    });
    if (!token) throw new ApiError("unauthorized", "No hay sesión activa.", 401);

    const headers: Record<string, string> = { Accept: "application/json", Authorization: `Bearer ${token}` };
    if (options.body !== undefined) headers["Content-Type"] = "application/json";

    let response: Response;
    try {
      response = await send(`${baseUrl}${path}`, {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: options.signal,
        cache: "no-store",
        credentials: "omit",
      });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      throw new ApiError("network", "No se pudo contactar con el servidor.");
    }

    const payload: unknown = await response.json().catch(() => undefined);
    if (!response.ok) {
      // El código se deriva del estado HTTP: un proxy intermedio puede no respetar el cuerpo del contrato.
      const code = CODE_BY_STATUS[response.status] ?? "internal";
      const message = (payload as Partial<ErrorBody> | undefined)?.message;
      throw new ApiError(code, typeof message === "string" ? message : "", response.status);
    }
    if (payload === undefined) throw new ApiError("internal", "Respuesta ilegible.", response.status);
    return payload as T;
  }

  const org = (orgId: string) => `/organizations/${encodeURIComponent(orgId)}`;
  const project = (orgId: string, projectId: string) => `${org(orgId)}/projects/${encodeURIComponent(projectId)}`;
  const change = (orgId: string, projectId: string, changeId: string) =>
    `${project(orgId, projectId)}/changes/${encodeURIComponent(changeId)}`;

  return {
    getMe: (signal?: AbortSignal) => request<Me>("GET", "/me", { signal }),
    listClients: (orgId: string, signal?: AbortSignal) =>
      request<Client[]>("GET", `${org(orgId)}/clients`, { signal }),
    listProjects: (orgId: string, signal?: AbortSignal) =>
      request<Project[]>("GET", `${org(orgId)}/projects`, { signal }),
    createProject: (orgId: string, body: NewProject) =>
      request<Project>("POST", `${org(orgId)}/projects`, { body }),
    getProject: (orgId: string, projectId: string, signal?: AbortSignal) =>
      request<Project>("GET", project(orgId, projectId), { signal }),
    listChanges: (orgId: string, projectId: string, signal?: AbortSignal) =>
      request<Change[]>("GET", `${project(orgId, projectId)}/changes`, { signal }),
    createChange: (orgId: string, projectId: string, body: NewChange) =>
      request<Change>("POST", `${project(orgId, projectId)}/changes`, { body }),
    submitChange: (orgId: string, projectId: string, changeId: string) =>
      request<Change>("POST", `${change(orgId, projectId, changeId)}/submit`),
    decideChange: (orgId: string, projectId: string, changeId: string, body: Decision) =>
      request<Change>("POST", `${change(orgId, projectId, changeId)}/decision`, { body }),
    listEvents: (orgId: string, projectId: string, signal?: AbortSignal) =>
      request<AuditEvent[]>("GET", `${project(orgId, projectId)}/events`, { signal }),
  };
}

export type ScopelockApi = ReturnType<typeof createRestClient>;
