"use client";

import { useEffect, useRef, useState } from "react";
import { addDays, formatDate, formatMoney } from "../client/format";
import type { Change } from "../client/types";
import { checkReason } from "../client/validation";
import { actionErrorText, ErrorView } from "./error-view";
import { useMembership } from "./org-shell";
import { describeImpact, Impact, Timeline, useProject } from "./project-parts";
import { toApiError, useSignedIn } from "./session";
import { ActionDialog, Button, Field, Loading, Notice, PageTitle, Status, TextLink, useFocusFirstError } from "./ui";

type Action = "submit" | "approve" | "reject";

const ACTION = {
  submit: { verb: "enviar la solicitud", done: "Solicitud enviada. El cliente ya puede decidir." },
  approve: { verb: "aprobar el cambio", done: "Cambio aprobado. El presupuesto y la entrega ya están actualizados." },
  reject: { verb: "rechazar el cambio", done: "Cambio rechazado. El presupuesto y la entrega no han cambiado." },
} satisfies Record<Action, { verb: string; done: string }>;

const conflictText = (change: Change | undefined) => {
  switch (change?.status) {
    case "approved":
      return "Este cambio ya estaba aprobado. Tu acción no se ha aplicado y aquí ves el resultado actual.";
    case "rejected":
      return "Este cambio ya estaba rechazado. Tu acción no se ha aplicado y aquí ves el resultado actual.";
    default:
      return "El estado del proyecto no permite esta acción. No se ha aplicado y aquí ves los datos actuales.";
  }
};

export function ChangeDetail({ projectId, changeId }: { projectId: string; changeId: string }) {
  const { organization, role } = useMembership();
  const { api, reportError } = useSignedIn();
  const { data, error, reload } = useProject(projectId);

  const [action, setAction] = useState<Action>();
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<{ reason?: string }>({});
  const [dialogError, setDialogError] = useState("");
  const [outcome, setOutcome] = useState<{ kind: "done"; action: Action } | { kind: "conflict" }>();
  const notice = useRef<HTMLDivElement>(null);
  const reasonForm = useFocusFirstError(reasonError);

  // Los botones desaparecen al resolver: el foco pasa al resultado.
  useEffect(() => {
    if (outcome) notice.current?.focus();
  }, [outcome]);

  if (error) return <ErrorView code={error.code} onRetry={reload} />;
  if (!data) return <Loading label="Cargando el cambio" />;
  const change = data.changes.find((candidate) => candidate.id === changeId);
  if (!change) return <ErrorView code="not_found" />;

  const { project, events, clientName } = data;
  const { proposal, status } = change;
  const orgId = organization.id;
  const isOpen = status === "draft" || status === "submitted";
  const nextBudget = formatMoney(project.budgetCents + proposal.extraCents);
  const nextDate = formatDate(addDays(project.dueDate, proposal.extraDays));

  function open(next: Action) {
    setDialogError("");
    setReasonError({});
    setOutcome(undefined);
    setAction(next);
  }

  async function confirm(current: Action) {
    if (current === "reject") {
      const problem = checkReason(reason);
      setReasonError(problem ? { reason: problem } : {});
      if (problem) return;
    }
    setBusy(true);
    setDialogError("");
    try {
      if (current === "submit") await api.submitChange(orgId, projectId, changeId);
      else if (current === "approve") await api.decideChange(orgId, projectId, changeId, { decision: "approved" });
      else await api.decideChange(orgId, projectId, changeId, { decision: "rejected", reason: reason.trim() });
      await reload();
      setAction(undefined);
      setOutcome({ kind: "done", action: current });
    } catch (cause) {
      const failure = toApiError(cause);
      reportError(cause);
      if (failure.code === "conflict") {
        await reload();
        setAction(undefined);
        setOutcome({ kind: "conflict" });
      } else {
        setDialogError(actionErrorText(failure, ACTION[current].verb));
      }
    } finally {
      setBusy(false);
    }
  }

  const dialog = (name: Action) => ({
    open: action === name,
    busy,
    error: action === name ? dialogError : undefined,
    onConfirm: () => void confirm(name),
    onClose: () => {
      if (action === name && !busy) setAction(undefined);
    },
  });

  return (
    <div className="grid gap-8">
      <div className="grid justify-items-start gap-4">
        <PageTitle back={{ href: `/o/${orgId}/proyectos/${projectId}`, label: project.base.name }}>
          {proposal.title}
        </PageTitle>
        <Status status={status} role={role} />
      </div>

      {outcome && (
        <Notice ref={notice} tone={outcome.kind === "done" ? "success" : "error"}>
          {outcome.kind === "done" ? ACTION[outcome.action].done : conflictText(change)}
        </Notice>
      )}

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_21rem] lg:grid-rows-[auto_1fr] lg:gap-x-16">
        <div className="grid content-start gap-10">
          <section aria-labelledby="alcance">
            <h2 id="alcance" className="wide mb-3 text-xl font-semibold">
              Qué cambia
            </h2>
            <p className="max-w-[65ch] text-lg leading-relaxed whitespace-pre-line">{proposal.scope}</p>
          </section>
          {change.reason && (
            <section aria-labelledby="motivo">
              <h2 id="motivo" className="wide mb-3 text-xl font-semibold">
                Motivo del rechazo
              </h2>
              <p className="max-w-[65ch] text-lg leading-relaxed whitespace-pre-line">{change.reason}</p>
            </section>
          )}
        </div>

        <section
          aria-labelledby="efecto"
          className="content-start rounded-xl bg-desk p-5 sm:p-6 lg:row-span-2 lg:self-start"
        >
          <h2 id="efecto" className="wide mb-5 text-xl font-semibold">
            {isOpen ? "Efecto en el proyecto" : "Resultado"}
          </h2>
          {isOpen ? (
            <Impact project={project} extraCents={proposal.extraCents} extraDays={proposal.extraDays} />
          ) : (
            <Resolved change={change} budget={formatMoney(project.budgetCents)} date={formatDate(project.dueDate)} />
          )}

          {role === "client" && status === "submitted" && (
            <div className="mt-7 grid gap-3">
              <Button onClick={() => open("approve")}>Aprobar cambio</Button>
              <Button variant="danger" onClick={() => open("reject")}>
                Rechazar cambio
              </Button>
            </div>
          )}
          {role === "agency" && status === "draft" && (
            <div className="mt-7 grid gap-3">
              <Button onClick={() => open("submit")}>Enviar al cliente</Button>
              <p className="text-sm text-soft">El cliente todavía no ve este borrador.</p>
            </div>
          )}
          {role === "agency" && status === "submitted" && (
            <p className="mt-6 text-soft">
              {clientName ?? "El cliente"} tiene que decidir. Hasta entonces, el presupuesto y la entrega siguen igual.
            </p>
          )}
        </section>

        <section aria-labelledby="historial">
          <h2 id="historial" className="wide mb-5 text-xl font-semibold">
            Historial del cambio
          </h2>
          <Timeline
            events={events.filter((event) => event.change?.id === changeId)}
            clientName={clientName}
            showChange={false}
          />
        </section>
      </div>

      <ActionDialog
        {...dialog("submit")}
        title="Enviar al cliente"
        confirmLabel="Enviar al cliente"
        busyLabel="Enviando…"
      >
        <p>
          {clientName ?? "El cliente"} podrá aprobar o rechazar «{proposal.title}» ({describeImpact(proposal)}). Después de
          enviarlo no se puede modificar ni retirar.
        </p>
      </ActionDialog>
      <ActionDialog
        {...dialog("approve")}
        title="Aprobar cambio"
        confirmLabel="Aprobar cambio"
        busyLabel="Aprobando…"
      >
        <p>
          El presupuesto quedará en <strong>{nextBudget}</strong> y la entrega, el <strong>{nextDate}</strong>. La decisión
          es definitiva.
        </p>
      </ActionDialog>
      <ActionDialog
        {...dialog("reject")}
        formRef={reasonForm}
        title="Rechazar cambio"
        confirmLabel="Rechazar cambio"
        busyLabel="Rechazando…"
        variant="danger"
      >
        <p>El presupuesto y la entrega no cambiarán. La decisión es definitiva.</p>
        <Field label="Motivo" error={reasonError.reason} hint={`${organization.name} lo verá en el historial.`}>
          {(control) => (
            <textarea {...control} rows={4} value={reason} onChange={(event) => setReason(event.target.value)} />
          )}
        </Field>
      </ActionDialog>
    </div>
  );
}

function Resolved({ change, budget, date }: { change: Change; budget: string; date: string }) {
  const approved = change.status === "approved";
  return (
    <div className="grid gap-5">
      <p>
        {approved ? "Se sumó al proyecto: " : "No se sumó al proyecto: "}
        <strong className="font-semibold">{describeImpact(change.proposal)}</strong>
      </p>
      <dl className="total-rule pt-2">
        <div className="flex justify-between gap-4 py-1.5">
          <dt className="text-soft">Presupuesto vigente</dt>
          <dd className="font-semibold">{budget}</dd>
        </div>
        <div className="flex justify-between gap-4 py-1.5">
          <dt className="text-soft">Entrega vigente</dt>
          <dd className="font-semibold">{date}</dd>
        </div>
      </dl>
    </div>
  );
}
