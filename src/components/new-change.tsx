"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { type ChangeField, type FieldErrors, parseChange, parseDays, parseEuros } from "../client/validation";
import { actionErrorText, ErrorView } from "./error-view";
import { useMembership } from "./org-shell";
import { Impact } from "./project-parts";
import { toApiError, useResource, useSignedIn } from "./session";
import { Button, ButtonLink, Field, Loading, Notice, PageTitle, useFocusFirstError } from "./ui";

const numberOrNothing = (value: number | string) => (typeof value === "number" ? value : undefined);

export function NewChange({ projectId }: { projectId: string }) {
  const { organization, role } = useMembership();
  const { api, reportError } = useSignedIn();
  const router = useRouter();
  const orgId = organization.id;
  const project = useResource(`${orgId}/${projectId}`, (client, signal) => client.getProject(orgId, projectId, signal));

  const [values, setValues] = useState({ title: "", scope: "", extra: "", days: "" });
  const [errors, setErrors] = useState<FieldErrors<ChangeField>>({});
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const form = useFocusFirstError(errors);

  if (project.error) return <ErrorView code={project.error.code} onRetry={project.reload} />;
  if (!project.data) return <Loading label="Cargando el proyecto" />;
  if (role !== "agency") return <ErrorView code="forbidden" />;

  const back = `/o/${orgId}/proyectos/${projectId}`;
  const set = (field: ChangeField) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [field]: event.target.value }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setFailure("");
    const parsed = parseChange(values);
    setErrors(parsed.errors ?? {});
    if (!parsed.value) return;
    setBusy(true);
    try {
      const change = await api.createChange(orgId, projectId, parsed.value);
      router.push(`${back}/cambios/${change.id}`);
    } catch (cause) {
      reportError(cause);
      setFailure(actionErrorText(toApiError(cause), "guardar el borrador"));
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-8">
      <PageTitle back={{ href: back, label: project.data.base.name }}>Proponer cambio</PageTitle>
      <div className="grid gap-10 lg:grid-cols-[minmax(0,36rem)_19rem] lg:justify-between lg:gap-16">
        <form ref={form} noValidate onSubmit={submit} className="grid content-start gap-6">
          {failure && <Notice tone="error">{failure}</Notice>}
          <Field label="Título" error={errors.title}>
            {(control) => <input {...control} value={values.title} onChange={set("title")} autoComplete="off" />}
          </Field>
          <Field
            label="Qué cambia"
            error={errors.scope}
            hint="Describe lo que incluye y lo que queda fuera. El cliente leerá este texto tal cual."
          >
            {(control) => <textarea {...control} rows={7} value={values.scope} onChange={set("scope")} />}
          </Field>
          <div className="grid gap-6 sm:grid-cols-2">
            <Field label="Coste adicional en euros" error={errors.extra} hint="Escribe 0 si no tiene coste">
              {(control) => (
                <input
                  {...control}
                  value={values.extra}
                  onChange={set("extra")}
                  inputMode="decimal"
                  autoComplete="off"
                />
              )}
            </Field>
            <Field label="Días naturales adicionales" error={errors.days} hint="Escribe 0 si no retrasa la entrega">
              {(control) => (
                <input {...control} value={values.days} onChange={set("days")} inputMode="numeric" autoComplete="off" />
              )}
            </Field>
          </div>
          <p className="text-soft">
            Podrás revisar el borrador antes de enviarlo, pero no editarlo. Si algo no encaja, crea otro.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy}>
              {busy ? "Guardando…" : "Guardar borrador"}
            </Button>
            <ButtonLink variant="secondary" href={back}>
              Cancelar
            </ButtonLink>
          </div>
        </form>
        <section aria-labelledby="efecto">
          <h2 id="efecto" className="wide mb-5 text-xl font-semibold">
            Efecto en el proyecto
          </h2>
          <Impact
            project={project.data}
            extraCents={numberOrNothing(parseEuros(values.extra))}
            extraDays={numberOrNothing(parseDays(values.days))}
          />
        </section>
      </div>
    </div>
  );
}
