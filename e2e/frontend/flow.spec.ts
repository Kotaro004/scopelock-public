import { expect, test } from "@playwright/test";
import { expectNoHorizontalScroll, ids, signIn, usesProductionBuild } from "./helpers";

test.skip(usesProductionBuild, "Los mocks no existen en producción");

test("la agencia propone, el cliente aprueba y rechaza, y los totales cuadran", async ({ page, context }) => {
  await signIn(page, "agencia");
  await expect(page).toHaveURL(`/o/${ids.norte}/proyectos`);

  await page.getByRole("link", { name: "Crear proyecto" }).click();
  await page.getByLabel("Nombre del proyecto").fill("Web de temporada");
  await page.getByLabel("Cliente").selectOption({ label: "Cafés Arrieta" });
  await page.getByLabel("Presupuesto en euros").fill("2.000");
  await expect(page.getByText("Se guardará 2.000,00 €")).toBeVisible();
  await page.getByLabel("Fecha de entrega").fill("2027-05-10");
  await page.getByRole("button", { name: "Crear proyecto" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Web de temporada" })).toBeVisible();
  await expect(page.getByText("Proyecto creado")).toBeVisible();
  const projectUrl = page.url();
  const ledger = page.getByRole("table", { name: /Presupuesto y entrega/ });
  await expect(ledger.getByRole("row", { name: /^Vigente/ })).toContainText("2.000,00 €");

  const propose = async (title: string, extra: string, days: string) => {
    await page.goto(projectUrl);
    await page.getByRole("link", { name: "Proponer cambio" }).click();
    await page.getByLabel("Título").fill(title);
    await page.getByLabel("Qué cambia").fill("Incluye diseño y contenidos.");
    await page.getByLabel("Coste adicional en euros").fill(extra);
    await page.getByLabel("Días naturales adicionales").fill(days);
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByText("El cliente todavía no ve este borrador.")).toBeVisible();
    await page.getByRole("button", { name: "Enviar al cliente" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Enviar al cliente" }).click();
    await expect(page.getByText("Solicitud enviada.")).toBeFocused();
    await expect(page.getByRole("button", { name: "Enviar al cliente" })).toBeHidden();
  };
  await propose("Mapa de tiendas", "350", "3");
  await propose("Boletín", "100", "1");

  // El envío no altera los valores vigentes.
  await page.goto(projectUrl);
  await expect(ledger.getByRole("row", { name: /^Vigente/ })).toContainText("2.000,00 €");
  await expect(ledger.getByRole("row", { name: /2 pendientes/ })).toContainText("2.450,00 €");

  // Cada pestaña tiene su sesión: el cliente trabaja en paralelo.
  const client = await context.newPage();
  await signIn(client, "cliente");
  await expect(client).toHaveURL(`/o/${ids.norte}/solicitudes`);
  await client.getByRole("link", { name: "Mapa de tiendas" }).click();
  await expect(client.getByRole("region", { name: "Presupuesto" })).toContainText("2.350,00 €");
  await expect(client.getByRole("region", { name: "Entrega" })).toContainText("13 may 2027");
  await client.getByRole("button", { name: "Aprobar cambio" }).click();
  await client.getByRole("dialog").getByRole("button", { name: "Aprobar cambio" }).click();
  await expect(client.getByText("Cambio aprobado.")).toBeFocused();

  await client.getByRole("link", { name: "Pendientes" }).click();
  await expect(client.getByRole("link", { name: "Mapa de tiendas" })).toBeHidden();
  await client.getByRole("link", { name: "Boletín" }).click();
  await client.getByRole("button", { name: "Rechazar cambio" }).click();
  const dialog = client.getByRole("dialog");
  await dialog.getByRole("button", { name: "Rechazar cambio" }).click();
  await expect(dialog.getByLabel("Motivo")).toBeFocused();
  await expect(dialog.getByLabel("Motivo")).toHaveAttribute("aria-invalid", "true");
  await dialog.getByLabel("Motivo").fill("Lo dejamos para otoño.");
  await dialog.getByRole("button", { name: "Rechazar cambio" }).click();
  await expect(client.getByText("Cambio rechazado.")).toBeFocused();
  await expect(client.getByRole("heading", { name: "Motivo del rechazo" })).toBeVisible();

  await page.reload();
  await expect(ledger.getByRole("row", { name: /^Original/ })).toContainText("2.000,00 €");
  await expect(ledger.getByRole("row", { name: /^Vigente/ })).toContainText("2.350,00 €");
  await expect(ledger.getByRole("row", { name: /^Vigente/ })).toContainText("13 may 2027");
  const history = page.getByRole("region", { name: "Historial" }).getByRole("listitem");
  await expect(history).toHaveCount(7);
  await expect(history.last()).toContainText("Lo dejamos para otoño.");
  await expect(history.last()).toContainText("Cafés Arrieta");
});

test("el cliente no ve borradores y puede decidir en móvil", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signIn(page, "cliente");
  await expect(page.getByRole("link", { name: "Suscripción mensual de café" })).toBeVisible();
  await expectNoHorizontalScroll(page);

  await page.goto(`/o/${ids.norte}/proyectos/${ids.tienda}`);
  await expect(page.getByRole("table")).toContainText("Suscripción mensual de café");
  await expect(page.getByText("Versión en inglés")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Proponer cambio" })).toHaveCount(0);
  await expectNoHorizontalScroll(page);

  await page.getByRole("link", { name: "Suscripción mensual de café" }).click();
  await page.getByRole("button", { name: "Aprobar cambio" }).click();
  await expectNoHorizontalScroll(page);
  await page.getByRole("dialog").getByRole("button", { name: "Aprobar cambio" }).click();
  await expect(page.getByText("Cambio aprobado.")).toBeVisible();
  await expect(page.getByText("2.990,00 €")).toBeVisible();
});

test("el flujo de decisión se completa solo con teclado", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeEnabled();
  await page.getByLabel("Correo").focus();
  await page.keyboard.type("cliente@scopelock.test");
  await page.keyboard.press("Tab");
  await page.keyboard.type("demo");
  await page.keyboard.press("Enter");

  const request = page.getByRole("link", { name: "Suscripción mensual de café" });
  await expect(request).toBeVisible();
  const tabTo = async (target: ReturnType<typeof page.locator>) => {
    for (let step = 0; step < 25; step += 1) {
      await page.keyboard.press("Tab");
      if (await target.evaluate((element) => element === document.activeElement)) return;
    }
    throw new Error("No se alcanza con el tabulador");
  };
  await tabTo(request);
  await page.keyboard.press("Enter");

  const approve = page.getByRole("button", { name: "Aprobar cambio" });
  await expect(approve).toBeVisible();
  await tabTo(approve);
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Aprobar cambio" });
  await expect(dialog.getByRole("button", { name: "Cancelar" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(approve).toBeFocused();

  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Aprobar cambio" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Cambio aprobado.")).toBeFocused();
});
