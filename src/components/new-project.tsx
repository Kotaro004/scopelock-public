"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { formatMoney } from "../client/format";
import { type FieldErrors, parseEuros, parseProject, type ProjectField } from "../client/validation";
import { actionErrorText, ErrorView } from "./error-view";
import { useMembership } from "./org-shell";
import { toApiError, useResource, useSignedIn } from "./session";
import { Button, ButtonLink, Field, Loading, Message, Notice, PageTitle, useFocusFirstError } from "./ui";

export function NewProject() {
  const { organization } = useMembership();
  const { api, reportError } = useSignedIn();
  const router = useRouter();
  const orgId = organization.id;
  const list = `/o/${orgId}/proyectos`;
  // El directorio responde 403 al rol cliente, así que también decide si la página es accesible.
  const clients = useResource(`${orgId}/clients`, (client, signal) => client.listClients(orgId, signal));

  const [values, setValues] = useState({ name: "", clientId: "", budget: "", dueDate: "" });
  const [errors, setErrors] = useState<FieldErrors<ProjectField>>({});
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const form = useFocusFirstError(errors);

  if (clients.error) return <ErrorView code={clients.error.code} onRetry={clients.reload} />;
  if (!clients.data) return <Loading label="Cargando clientes" />;

  const set = (field: ProjectField) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [field]: event.target.value }));
  const budget = parseEuros(values.budget);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setFailure("");
    const parsed = parseProject(values);
    setErrors(parsed.errors ?? {});
    if (!parsed.value) return;
    setBusy(true);
    try {
      const project = await api.createProject(orgId, parsed.value);
      router.push(`${list}/${project.id}`);
    } catch (cause) {
      reportError(cause);
      setFailure(actionErrorText(toApiError(cause), "crear el proyecto"));
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-8">
      <PageTitle back={{ href: list, label: "Proyectos" }}>Crear proyecto</PageTitle>
      {clients.data.length === 0 ? (
        <Message
          title="Esta organización no tiene clientes"
          action={
            <ButtonLink variant="secondary" href={list}>
              Volver a proyectos
            </ButtonLink>
          }
        >
          Cada proyecto necesita un cliente que apruebe los cambios. Pide a quien administra {organization.name} que dé de
          alta al cliente y vuelve a esta página.
        </Message>
      ) : (
        <form ref={form} noValidate onSubmit={submit} className="grid max-w-xl gap-6">
          <p className="text-soft">
            Este es el acuerdo original. No se podrá editar después: cualquier variación se propone como un cambio.
          </p>
          {failure && <Notice tone="error">{failure}</Notice>}
          <Field label="Nombre del proyecto" error={errors.name}>
            {(control) => <input {...control} value={values.name} onChange={set("name")} autoComplete="off" />}
          </Field>
          <Field label="Cliente" error={errors.clientId}>
            {(control) => (
              <select {...control} value={values.clientId} onChange={set("clientId")}>
                <option value="">Elige un cliente</option>
                {clients.data?.map((client) => (
                  <option key={client.id} value={client.id}>
                    {client.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <div className="grid gap-6 sm:grid-cols-2">
            <Field
              label="Presupuesto en euros"
              error={errors.budget}
              hint={typeof budget === "number" ? `Se guardará ${formatMoney(budget)}` : "Por ejemplo, 2.000 o 1.250,50"}
            >
              {(control) => (
                <input
                  {...control}
                  value={values.budget}
                  onChange={set("budget")}
                  inputMode="decimal"
                  autoComplete="off"
                />
              )}
            </Field>
            <Field label="Fecha de entrega" error={errors.dueDate}>
              {(control) => <input {...control} type="date" value={values.dueDate} onChange={set("dueDate")} />}
            </Field>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy}>
              {busy ? "Creando…" : "Crear proyecto"}
            </Button>
            <ButtonLink variant="secondary" href={list}>
              Cancelar
            </ButtonLink>
          </div>
        </form>
      )}
    </div>
  );
}
