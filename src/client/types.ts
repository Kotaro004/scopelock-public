/** Tipos del contrato docs/openapi.yaml v0.2.0. e2e/frontend/contract.spec.ts vigila que no diverjan. */

export type Organization = { id: string; name: string };
export type Client = { id: string; name: string };

export type Membership =
  | { organization: Organization; role: "agency" }
  | { organization: Organization; role: "client"; clientId: string };
export type Role = Membership["role"];

export type Me = { userId: string; memberships: Membership[] };

export type NewProject = {
  name: string;
  clientId: string;
  /** Céntimos de EUR */
  baseBudgetCents: number;
  /** YYYY-MM-DD, sin hora */
  baseDueDate: string;
};

export type Project = {
  id: string;
  organizationId: string;
  base: NewProject;
  budgetCents: number;
  dueDate: string;
};

export type NewChange = {
  title: string;
  scope: string;
  extraCents: number;
  /** Días naturales */
  extraDays: number;
};

export type ChangeStatus = "draft" | "submitted" | "approved" | "rejected";

export type Change = {
  id: string;
  projectId: string;
  proposal: NewChange;
  status: ChangeStatus;
  /** Presente exclusivamente en rejected */
  reason?: string;
};

export type Decision = { decision: "approved" } | { decision: "rejected"; reason: string };

export type EventKind = "project_created" | "drafted" | "submitted" | "approved" | "rejected";

export type AuditEvent = {
  sequence: number;
  actorId: string;
  /** Instante UTC */
  occurredAt: string;
  kind: EventKind;
  projectId: string;
  change?: Change;
  base?: NewProject;
};

export type ErrorCode =
  | "bad_request"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "invalid"
  | "internal";

export type ErrorBody = { code: ErrorCode; message: string };
