"use client";

import Link from "next/link";
import { daysBetween, formatDate, formatExtraDays, formatExtraMoney, formatMoney } from "../client/format";
import type { Project } from "../client/types";
import { ErrorView } from "./error-view";
import { useMembership } from "./org-shell";
import { useResource } from "./session";
import { ButtonLink, Loading, Message, PageTitle } from "./ui";

export function ProjectList() {
  const { organization, role } = useMembership();
  const orgId = organization.id;
  const isAgency = role === "agency";
  const { data, error, reload } = useResource(`${orgId}/projects/${role}`, async (api, signal) => {
    const [projects, clients] = await Promise.all([
      api.listProjects(orgId, signal),
      isAgency ? api.listClients(orgId, signal) : [],
    ]);
    return { projects, clientNames: new Map(clients.map(({ id, name }) => [id, name])) };
  });

  if (error) return <ErrorView code={error.code} onRetry={reload} />;
  if (!data) return <Loading label="Cargando proyectos" />;

  const { projects, clientNames } = data;
  return (
    <div className="grid gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageTitle>Proyectos</PageTitle>
        {isAgency && projects.length > 0 && (
          <ButtonLink href={`/o/${orgId}/proyectos/nuevo`}>Crear proyecto</ButtonLink>
        )}
      </div>
      {projects.length === 0 ? (
        isAgency ? (
          <Message
            title="Empieza por el acuerdo original"
            action={<ButtonLink href={`/o/${orgId}/proyectos/nuevo`}>Crear proyecto</ButtonLink>}
          >
            Crea un proyecto con su presupuesto y su fecha de entrega. Los cambios se medirán siempre contra esa base.
          </Message>
        ) : (
          <Message title="Aún no tienes proyectos">
            Cuando {organization.name} cree un proyecto para tu empresa, lo verás aquí.
          </Message>
        )
      ) : (
        <div role="table" aria-label="Proyectos">
          <div role="rowgroup" className="sr-only md:not-sr-only">
            <div role="row" className={`${COLUMNS} pb-2 text-sm text-soft`}>
              <span role="columnheader">Proyecto</span>
              <span role="columnheader" className="text-right">
                Presupuesto vigente
              </span>
              <span role="columnheader" className="text-right">
                Entrega vigente
              </span>
            </div>
          </div>
          <div role="rowgroup" className="border-b border-rule">
            {projects.map((project) => (
              <ProjectRow
                key={project.id}
                project={project}
                clientName={isAgency ? (clientNames.get(project.base.clientId) ?? "Cliente no disponible") : undefined}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const COLUMNS = "grid grid-cols-2 gap-x-6 md:grid-cols-[minmax(0,1fr)_14rem_14rem]";

function ProjectRow({ project, clientName }: { project: Project; clientName?: string }) {
  const { base, budgetCents, dueDate } = project;
  const extraCents = budgetCents - base.baseBudgetCents;
  const extraDays = daysBetween(base.baseDueDate, dueDate);
  return (
    <div role="row" className={`${COLUMNS} relative gap-y-3 border-t border-rule py-5`}>
      <span role="rowheader" className="col-span-2 md:col-span-1">
        <Link
          href={`/o/${project.organizationId}/proyectos/${project.id}`}
          className="wide rounded-sm text-lg font-semibold text-bottle underline-offset-4 [overflow-wrap:anywhere] after:absolute after:inset-0 hover:underline"
        >
          {base.name}
        </Link>
        {clientName && <span className="block text-soft">{clientName}</span>}
      </span>
      <span role="cell" className="md:text-right">
        <span className="block text-lg font-semibold">{formatMoney(budgetCents)}</span>
        <span className="block text-sm text-soft">
          {extraCents ? `${formatExtraMoney(extraCents)} sobre el original` : "Igual que el original"}
        </span>
      </span>
      <span role="cell" className="text-right">
        <span className="block text-lg font-semibold">{formatDate(dueDate)}</span>
        <span className="block text-sm text-soft">
          {extraDays ? `${formatExtraDays(extraDays)} sobre el original` : "Igual que el original"}
        </span>
      </span>
    </div>
  );
}
