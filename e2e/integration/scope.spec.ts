import { expect, test } from "@playwright/test";
import {
  approveChange,
  capture,
  createProject,
  draftChange,
  expectTotals,
  north,
  openAs,
  setMembership,
  south,
  submitChange,
} from "./helpers";

/** Interfaz, API REST, Supabase Auth y PostgreSQL reales. Sin mocks ni peticiones interceptadas. */

const notFound = "No encontramos lo que buscas";

test("aprobar 350 € y 3 días lleva 2.000 € a 2.350 € y el historial persiste", async ({ browser }) => {
  const agency = await openAs(browser, "agency");
  await expect(agency).toHaveURL(`/o/${north}/proyectos`);
  await expect(agency.getByText("datos ficticios")).toHaveCount(0);

  const project = await createProject(agency, "Tienda Nube");
  await expectTotals(agency, "2.000,00 €", "10 may 2027");
  const change = await draftChange(agency, project, "Fichas de producto", "350", "3");

  const client = await openAs(browser, "client");
  await client.goto(change);
  await expect(client.getByRole("heading", { name: notFound })).toBeVisible();

  await submitChange(agency);
  await agency.goto(project);
  await expectTotals(agency, "2.000,00 €", "10 may 2027");
  await capture(agency, "1-agencia-enviado");

  await client.goto(`/o/${north}/solicitudes`);
  await client.locator(`a[href="${change}"]`).click();
  await expect(client.getByRole("region", { name: "Presupuesto" })).toContainText("2.350,00 €");
  await expect(client.getByRole("region", { name: "Entrega" })).toContainText("13 may 2027");
  await capture(client, "2-cliente-decide");
  await approveChange(client);
  await expect(client.getByText("Cambio aprobado.")).toBeVisible();
  await capture(client, "3-cliente-aprobado");

  for (const page of [agency, client]) {
    await page.goto(project);
    for (let visit = 0; visit < 2; visit += 1) {
      await expectTotals(page, "2.350,00 €", "13 may 2027");
      const row = page.getByRole("table").getByRole("row", { name: /^Original/ });
      await expect(row).toContainText("2.000,00 €");
      const events = page.getByRole("region", { name: "Historial" }).getByRole("listitem");
      await expect(events).toHaveCount(4);
      await expect(events.nth(0)).toContainText("Proyecto creado");
      await expect(events.nth(1)).toContainText("Borrador guardado");
      await expect(events.nth(2)).toContainText("Enviado al cliente");
      await expect(events.nth(3)).toContainText("Aprobado");
      await expect(events.nth(3)).toContainText(page === client ? "Tú" : "Nube");
      await page.reload();
    }
  }
  await expectTotals(agency, "2.350,00 €", "13 may 2027");
  await capture(agency, "4-agencia-vigente");
});

test("rechazar exige un motivo, conserva los totales y lo muestra a la agencia", async ({ browser }) => {
  const agency = await openAs(browser, "agency");
  const project = await createProject(agency, "Campaña de otoño");
  const change = await draftChange(agency, project, "Vídeo adicional", "100", "1");
  await submitChange(agency);

  const client = await openAs(browser, "client", change);
  await client.getByRole("button", { name: "Rechazar cambio" }).click();
  const dialog = client.getByRole("dialog");
  await dialog.getByRole("button", { name: "Rechazar cambio" }).click();
  await expect(dialog.getByLabel("Motivo")).toHaveAttribute("aria-invalid", "true");
  await dialog.getByLabel("Motivo").fill("Sin presupuesto este trimestre.");
  await dialog.getByRole("button", { name: "Rechazar cambio" }).click();
  await expect(client.getByText("Cambio rechazado.")).toBeVisible();

  await agency.goto(project);
  await expectTotals(agency, "2.000,00 €", "10 may 2027");
  const last = agency.getByRole("region", { name: "Historial" }).getByRole("listitem").last();
  await expect(last).toContainText("Sin presupuesto este trimestre.");
  await capture(agency, "5-agencia-rechazado");
});

test("dos decisiones simultáneas dejan un solo resultado", async ({ browser }) => {
  const agency = await openAs(browser, "agency");
  const project = await createProject(agency, "Decisión doble");
  const change = await draftChange(agency, project, "Mapa", "350", "3");
  await submitChange(agency);

  const pages = await Promise.all([openAs(browser, "client", change), openAs(browser, "client", change)]);
  for (const page of pages) await page.getByRole("button", { name: "Aprobar cambio" }).click();
  await Promise.all(
    pages.map((page) => page.getByRole("dialog").getByRole("button", { name: "Aprobar cambio" }).click()),
  );
  const outcome = (page: (typeof pages)[number]) => page.getByText(/^Cambio aprobado\.|ya estaba aprobado/);
  for (const page of pages) await expect(outcome(page)).toBeVisible();
  const texts = await Promise.all(pages.map((page) => outcome(page).innerText()));
  expect(texts.filter((text) => text.startsWith("Cambio aprobado."))).toHaveLength(1);

  await agency.goto(project);
  await expectTotals(agency, "2.350,00 €", "13 may 2027");
});

test("otra cuenta, otra agencia y cada rol encuentran cerrado lo que no les corresponde", async ({ browser }) => {
  const agency = await openAs(browser, "agency");
  const project = await createProject(agency, "Proyecto reservado");
  const change = await draftChange(agency, project, "Cambio reservado", "350", "3");
  await submitChange(agency);
  // La agencia ve la solicitud, pero no puede decidir.
  await expect(agency.getByRole("button", { name: "Aprobar cambio" })).toHaveCount(0);

  const otherClient = await openAs(browser, "otherClient");
  await otherClient.goto(`/o/${north}/proyectos`);
  await expect(otherClient.getByRole("heading", { level: 1, name: "Proyectos" })).toBeVisible();
  await expect(otherClient.getByText("Proyecto reservado")).toHaveCount(0);
  const otherAgency = await openAs(browser, "otherAgency");
  await expect(otherAgency).toHaveURL(`/o/${south}/proyectos`);

  const crossed = project.replace(north, south);
  const attempts = [
    { page: otherClient, paths: [project, change] },
    { page: otherAgency, paths: [project, change, crossed, `/o/${north}/proyectos`] },
    { page: agency, paths: [`/o/${south}/proyectos`] },
  ];
  for (const { page, paths } of attempts) {
    for (const path of paths) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: notFound }), path).toBeVisible();
      await expect(page.getByText("Proyecto reservado")).toHaveCount(0);
    }
  }
  await capture(otherClient, "6-acceso-cruzado");

  const client = await openAs(browser, "client");
  for (const path of [`/o/${north}/proyectos/nuevo`, `${project}/cambios/nuevo`]) {
    await client.goto(path);
    await expect(client.getByRole("heading", { name: "Tu rol no permite entrar aquí" })).toBeVisible();
  }
});

test("al revocar la membresía se impide decidir y se pierde el acceso con la sesión abierta", async ({ browser }) => {
  const agency = await openAs(browser, "agency");
  const project = await createProject(agency, "Acceso revocado");
  const change = await draftChange(agency, project, "Cambio pendiente", "350", "3");
  await submitChange(agency);
  const client = await openAs(browser, "client", change);
  await client.getByRole("button", { name: "Aprobar cambio" }).click();

  try {
    await setMembership("client", false);
    await client.getByRole("dialog").getByRole("button", { name: "Aprobar cambio" }).click();
    await expect(client.getByRole("heading", { name: notFound })).toBeVisible();
    await client.getByRole("link", { name: "Ir al inicio" }).click();
    await expect(client.getByRole("heading", { name: "Todavía no tienes acceso a ningún proyecto" })).toBeVisible();
    await capture(client, "7-membresia-revocada");
    await client.goto(change);
    await expect(client.getByRole("heading", { name: notFound })).toBeVisible();
  } finally {
    await setMembership("client", true);
  }

  await agency.goto(project);
  await expectTotals(agency, "2.000,00 €", "10 may 2027");
  await client.goto(change);
  await expect(client.getByRole("button", { name: "Aprobar cambio" })).toBeVisible();
});
