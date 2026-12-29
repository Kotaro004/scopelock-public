"use client";

import { formatDate, formatMoney } from "../client/format";
import { ErrorView } from "./error-view";
import { useMembership } from "./org-shell";
import { Ledger, Timeline, useProject } from "./project-parts";
import { ButtonLink, Loading, PageTitle } from "./ui";

export function ProjectDetail({ projectId }: { projectId: string }) {
  const { organization, role } = useMembership();
  const { data, error, reload } = useProject(projectId);
  if (error) return <ErrorView code={error.code} onRetry={reload} />;
  if (!data) return <Loading label="Cargando el proyecto" />;

  const { project, changes, events, clientName } = data;
  const isAgency = role === "agency";
  const href = `/o/${organization.id}/proyectos`;
  const figures = [
    { label: "Presupuesto", now: formatMoney(project.budgetCents), was: formatMoney(project.base.baseBudgetCents) },
    { label: "Entrega", now: formatDate(project.dueDate), was: formatDate(project.base.baseDueDate) },
  ];

  return (
    <div className="grid gap-10">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div className="grid min-w-0 gap-1">
          <PageTitle back={{ href, label: "Proyectos" }}>{project.base.name}</PageTitle>
          {clientName && <p className="text-lg text-soft">{clientName}</p>}
        </div>
        {isAgency && <ButtonLink href={`${href}/${project.id}/cambios/nuevo`}>Proponer cambio</ButtonLink>}
      </div>

      <dl className="flex flex-wrap gap-x-14 gap-y-5">
        {figures.map(({ label, now, was }) => (
          <div key={label}>
            <dt className="text-soft">{label} vigente</dt>
            <dd>
              <span className="wide block text-2xl font-semibold tracking-tight">{now}</span>
              <span className="text-soft">{now === was ? "Igual que el original" : `Original: ${was}`}</span>
            </dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-16">
        <section aria-labelledby="cuenta">
          <h2 id="cuenta" className="wide mb-5 text-xl font-semibold">
            Cuenta del alcance
          </h2>
          <Ledger project={project} changes={changes} role={role} />
          {changes.length === 0 && (
            <p className="mt-5 max-w-[60ch] text-soft">
              {isAgency
                ? "No hay cambios. Si el trabajo crece, propón uno y el cliente decidirá antes de que afecte al presupuesto o a la entrega."
                : `No hay cambios. Si ${organization.name} propone alguno, podrás decidir antes de que afecte al presupuesto o a la entrega.`}
            </p>
          )}
        </section>
        <section aria-labelledby="historial">
          <h2 id="historial" className="wide mb-5 text-xl font-semibold">
            Historial
          </h2>
          <Timeline events={events} clientName={clientName} />
        </section>
      </div>
    </div>
  );
}
