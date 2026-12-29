"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import {
  addDays,
  formatDate,
  formatExtraDays,
  formatExtraMoney,
  formatInstant,
  formatMoney,
} from "../client/format";
import type { AuditEvent, Change, Membership, NewChange, Project } from "../client/types";
import { useSignedIn, useResource } from "./session";
import { Status } from "./ui";
import { useMembership } from "./org-shell";

export function useProject(projectId: string) {
  const { organization, role } = useMembership();
  const orgId = organization.id;
  return useResource(`${orgId}/${projectId}/${role}`, async (api, signal) => {
    const [project, changes, events, clients] = await Promise.all([
      api.getProject(orgId, projectId, signal),
      api.listChanges(orgId, projectId, signal),
      api.listEvents(orgId, projectId, signal),
      role === "agency" ? api.listClients(orgId, signal) : [],
    ]);
    return { project, changes, events, clientName: clients.find(({ id }) => id === project.base.clientId)?.name };
  });
}

const MUTED_REASON: Partial<Record<Change["status"], string>> = {
  draft: "aún no suma",
  submitted: "aún no suma",
  rejected: "no suma",
};

/**
 * Cuenta del alcance: base + cambios aprobados = vigente. Los demás cambios se ven en su sitio, pero
 * atenuados. Los roles ARIA conservan la tabla cuando el móvil apila las celdas.
 */
export function Ledger({ project, changes, role }: { project: Project; changes: Change[]; role: Membership["role"] }) {
  const { organizationId, id, base, budgetCents, dueDate } = project;
  const pending = changes.filter((change) => change.status === "submitted");
  const pendingCents = pending.reduce((sum, change) => sum + change.proposal.extraCents, 0);
  const pendingDays = pending.reduce((sum, change) => sum + change.proposal.extraDays, 0);

  const row =
    "grid grid-cols-2 gap-x-4 gap-y-1 border-t border-rule py-3.5 sm:grid-cols-[minmax(0,1fr)_10rem_9rem] sm:items-baseline";
  const wideCell = "col-span-2 sm:col-span-1";

  return (
    <div role="table" aria-label="Presupuesto y entrega, del acuerdo original al vigente">
      <div role="rowgroup" className="sr-only sm:not-sr-only">
        <div role="row" className="grid grid-cols-[minmax(0,1fr)_10rem_9rem] gap-x-4 pb-2 text-sm text-soft">
          <span role="columnheader">Concepto</span>
          <span role="columnheader" className="text-right">
            Presupuesto
          </span>
          <span role="columnheader" className="text-right">
            Entrega
          </span>
        </div>
      </div>
      <div role="rowgroup">
        <div role="row" className={row}>
          <span role="rowheader" className={`${wideCell} font-semibold`}>
            Original
          </span>
          <span role="cell" className="sm:text-right">
            {formatMoney(base.baseBudgetCents)}
          </span>
          <span role="cell" className="text-right">
            {formatDate(base.baseDueDate)}
          </span>
        </div>
        {changes.map((change) => {
          const note = MUTED_REASON[change.status];
          return (
            <div role="row" key={change.id} className={row}>
              <span role="rowheader" className={`${wideCell} grid justify-items-start gap-1.5`}>
                <Link
                  href={`/o/${organizationId}/proyectos/${id}/cambios/${change.id}`}
                  className="rounded-sm font-semibold text-bottle underline decoration-bottle/35 underline-offset-4 [overflow-wrap:anywhere] hover:decoration-bottle"
                >
                  {change.proposal.title}
                </Link>
                <Status status={change.status} role={role} />
              </span>
              <span role="cell" className={`sm:text-right ${note ? "text-soft" : ""}`}>
                {formatExtraMoney(change.proposal.extraCents)}
                {note && <span className="block text-sm">{note}</span>}
              </span>
              <span role="cell" className={`text-right ${note ? "text-soft" : ""}`}>
                {formatExtraDays(change.proposal.extraDays)}
              </span>
            </div>
          );
        })}
      </div>
      <div role="rowgroup">
        <div role="row" className={`${row} total-rule wide text-lg font-semibold`}>
          <span role="rowheader" className={wideCell}>
            Vigente
          </span>
          <span role="cell" className="sm:text-right">
            {formatMoney(budgetCents)}
          </span>
          <span role="cell" className="text-right">
            {formatDate(dueDate)}
          </span>
        </div>
        {pending.length > 0 && (
          <div role="row" className={`${row} text-ochre`}>
            <span role="rowheader" className={wideCell}>
              {pending.length === 1 ? "Si se aprueba el pendiente" : `Si se aprueban los ${pending.length} pendientes`}
            </span>
            <span role="cell" className="sm:text-right">
              {formatMoney(budgetCents + pendingCents)}
            </span>
            <span role="cell" className="text-right">
              {formatDate(addDays(dueDate, pendingDays))}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

/** Comparación entre lo vigente y lo que quedaría al aprobar. Admite valores aún sin escribir. */
export function Impact({
  project,
  extraCents,
  extraDays,
}: {
  project: Project;
  extraCents: number | undefined;
  extraDays: number | undefined;
}) {
  const rows = [
    {
      label: "Presupuesto",
      now: formatMoney(project.budgetCents),
      extra: extraCents === undefined ? "Sin definir" : formatExtraMoney(extraCents),
      next: extraCents === undefined ? "…" : formatMoney(project.budgetCents + extraCents),
    },
    {
      label: "Entrega",
      now: formatDate(project.dueDate),
      extra: extraDays === undefined ? "Sin definir" : formatExtraDays(extraDays),
      next: extraDays === undefined ? "…" : formatDate(addDays(project.dueDate, extraDays)),
    },
  ];
  return (
    <div className="grid gap-6">
      {rows.map(({ label, now, extra, next }) => (
        <section key={label} aria-label={label}>
          <h3 className="font-semibold">{label}</h3>
          <dl className="mt-2">
            <div className="flex justify-between gap-4 py-1.5">
              <dt className="text-soft">Ahora</dt>
              <dd>{now}</dd>
            </div>
            <div className="flex justify-between gap-4 py-1.5">
              <dt className="text-soft">Este cambio</dt>
              <dd>{extra}</dd>
            </div>
            <div className="total-rule wide flex justify-between gap-4 py-2 text-lg font-semibold">
              <dt>Si se aprueba</dt>
              <dd className="text-right">{next}</dd>
            </div>
          </dl>
        </section>
      ))}
    </div>
  );
}

export const describeImpact = ({ extraCents, extraDays }: NewChange) =>
  `${formatExtraMoney(extraCents)}, ${extraDays ? formatExtraDays(extraDays) : "mismo plazo"}`;

const DOT: Record<AuditEvent["kind"], string> = {
  project_created: "border-ink bg-ink",
  drafted: "border-edge bg-sheet",
  submitted: "border-ochre bg-sheet",
  approved: "border-bottle bg-bottle",
  rejected: "border-brick bg-brick",
};

const EVENT_TITLE: Record<AuditEvent["kind"], string> = {
  project_created: "Proyecto creado",
  drafted: "Borrador guardado",
  submitted: "Enviado al cliente",
  approved: "Aprobado",
  rejected: "Rechazado",
};

export function Timeline({
  events,
  clientName,
  showChange = true,
}: {
  events: AuditEvent[];
  clientName?: string;
  showChange?: boolean;
}) {
  const { me } = useSignedIn();
  const { organization, role } = useMembership();

  // El contrato solo da actorId. La parte se deduce del hecho: solo el cliente decide.
  const actor = ({ actorId, kind }: AuditEvent) => {
    if (actorId === me.userId) return "Tú";
    if (kind !== "approved" && kind !== "rejected") return organization.name;
    return role === "client" ? "Otra persona de tu empresa" : (clientName ?? "El cliente");
  };

  const detail = ({ kind, base, change }: AuditEvent): ReactNode => {
    if (kind === "project_created" && base) {
      return `${formatMoney(base.baseBudgetCents)}, entrega el ${formatDate(base.baseDueDate)}`;
    }
    if (kind === "rejected") return change?.reason && <q>{change.reason}</q>;
    return change && describeImpact(change.proposal);
  };

  if (!events.length) return <p className="text-soft">Todavía no hay actividad.</p>;
  return (
    <ol className="grid">
      {events.map((event) => (
        <li key={event.sequence} className="group relative grid gap-0.5 pb-7 pl-7 last:pb-0">
          <span aria-hidden className={`absolute top-1.5 left-0 size-3 rounded-full border-2 ${DOT[event.kind]}`} />
          <span aria-hidden className="absolute top-5.5 bottom-[-2px] left-[5px] w-0.5 bg-rule group-last:hidden" />
          <p className="font-semibold">{EVENT_TITLE[event.kind]}</p>
          {showChange && event.change && <p>{event.change.proposal.title}</p>}
          <p className="text-soft">{detail(event)}</p>
          <p className="text-sm text-soft">
            {actor(event)}, <time dateTime={event.occurredAt}>{formatInstant(event.occurredAt)}</time>
          </p>
        </li>
      ))}
    </ol>
  );
}

