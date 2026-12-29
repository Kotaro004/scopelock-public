"use client";

import Link from "next/link";
import { addDays, formatDate, formatExtraDays, formatExtraMoney, formatMoney } from "../client/format";
import { ApiError } from "../client/rest";
import { ErrorView } from "./error-view";
import { useMembership } from "./org-shell";
import { useResource } from "./session";
import { ButtonLink, Loading, Message, PageTitle } from "./ui";

export function Requests() {
  const { organization, role } = useMembership();
  const orgId = organization.id;
  // El contrato no ofrece una lista global de pendientes: se reúnen proyecto a proyecto.
  const { data, error, reload } = useResource(`${orgId}/requests/${role}`, async (api, signal) => {
    if (role !== "client") return [];
    const projects = await api.listProjects(orgId, signal);
    const changes = await Promise.all(
      projects.map((project) =>
        api.listChanges(orgId, project.id, signal).catch((cause: unknown) => {
          // Un proyecto puede dejar de ser visible entre ambas consultas.
          if (cause instanceof ApiError && cause.code === "not_found") return [];
          throw cause;
        }),
      ),
    );
    return projects.flatMap((project, index) =>
      changes[index]!.filter(({ status }) => status === "submitted").map((change) => ({ project, change })),
    );
  });

  if (role !== "client") return <ErrorView code="not_found" />;
  if (error) return <ErrorView code={error.code} onRetry={reload} />;
  if (!data) return <Loading label="Cargando solicitudes" rows={3} />;

  return (
    <div className="grid gap-8">
      <div className="grid gap-2">
        <PageTitle>Pendientes de tu decisión</PageTitle>
        {data.length > 0 && (
          <p className="max-w-[60ch] text-soft">
            {organization.name} ha propuesto {data.length === 1 ? "un cambio" : `${data.length} cambios`}. Nada se suma al
            presupuesto ni a la entrega hasta que lo apruebes.
          </p>
        )}
      </div>
      {data.length === 0 ? (
        <Message
          title="No tienes nada que decidir"
          action={
            <ButtonLink variant="secondary" href={`/o/${orgId}/proyectos`}>
              Ver proyectos
            </ButtonLink>
          }
        >
          Cuando {organization.name} proponga un cambio, aparecerá aquí con su coste y su efecto en la entrega.
        </Message>
      ) : (
        <ul className="border-b border-rule">
          {data.map(({ project, change }) => (
            <li
              key={change.id}
              className="relative grid grid-cols-2 gap-x-6 gap-y-3 border-t border-rule py-6 md:grid-cols-[minmax(0,1fr)_13rem_13rem]"
            >
              <div className="col-span-2 md:col-span-1">
                <h2>
                  <Link
                    href={`/o/${orgId}/proyectos/${project.id}/cambios/${change.id}`}
                    className="wide rounded-sm text-lg font-semibold text-bottle underline-offset-4 [overflow-wrap:anywhere] after:absolute after:inset-0 hover:underline"
                  >
                    {change.proposal.title}
                  </Link>
                </h2>
                <p className="text-soft">{project.base.name}</p>
              </div>
              <p className="md:text-right">
                <span className="block text-lg font-semibold">{formatExtraMoney(change.proposal.extraCents)}</span>
                <span className="block text-sm text-soft">
                  {change.proposal.extraCents
                    ? `El total sería ${formatMoney(project.budgetCents + change.proposal.extraCents)}`
                    : `Total ${formatMoney(project.budgetCents)}`}
                </span>
              </p>
              <p className="text-right">
                <span className="block text-lg font-semibold">{formatExtraDays(change.proposal.extraDays)}</span>
                <span className="block text-sm text-soft">
                  Entrega el {formatDate(addDays(project.dueDate, change.proposal.extraDays))}
                </span>
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
