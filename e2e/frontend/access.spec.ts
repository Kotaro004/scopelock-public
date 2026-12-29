import { expect, test } from "@playwright/test";
import { expectNoHorizontalScroll, failNext, ids, setLatency, signIn, usesProductionBuild } from "./helpers";

test.skip(usesProductionBuild, "Los mocks no existen en producción");

const detail = `/o/${ids.norte}/proyectos/${ids.tienda}`;

test("el acceso valida los campos y explica las credenciales incorrectas", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByLabel("Correo")).toBeFocused();
  await expect(page.getByText("Escribe tu contraseña.")).toBeVisible();
  await page.getByLabel("Correo").fill("agencia@scopelock.test");
  await page.getByLabel("Contraseña").fill("otra");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByText("El correo o la contraseña no coinciden.")).toBeVisible();
});

test("una cuenta sin membresías ve el estado sin acceso y puede salir", async ({ page }) => {
  await signIn(page, "sinAcceso");
  await expect(page.getByRole("heading", { name: "Todavía no tienes acceso a ningún proyecto" })).toBeVisible();
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.getByLabel("Correo")).toBeVisible();
  await expect(page.getByText("Tu sesión ha caducado")).toHaveCount(0);
});

test("con varias organizaciones se elige una y se cambia sin arrastrar datos ni rol", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signIn(page, "varias");
  await expect(page.getByRole("heading", { name: "Elige una organización" })).toBeVisible();
  await page.getByRole("link", { name: /Estudio Norte/ }).click();
  await expect(page.getByRole("link", { name: "Suscripción mensual de café" })).toBeVisible();

  const trigger = page.getByRole("button", { name: /Cambiar de organización/ });
  await trigger.click();
  await expectNoHorizontalScroll(page);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.click();
  await page.getByRole("link", { name: /Taller Boreal/ }).click();

  await expect(page).toHaveURL(`/o/${ids.boreal}/proyectos`);
  await expect(page.getByRole("heading", { name: "Empieza por el acuerdo original" })).toBeVisible();
  await expect(page.getByText("Suscripción mensual de café")).toHaveCount(0);

  // Sin clientes no se puede crear un proyecto.
  await page.getByRole("link", { name: "Crear proyecto" }).click();
  await expect(page.getByRole("heading", { name: "Esta organización no tiene clientes" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Crear proyecto" })).toHaveCount(0);
});

test("un enlace directo pide entrar y vuelve a su destino, sin aceptar destinos externos", async ({ page }) => {
  await page.goto(detail);
  await expect(page).toHaveURL(/\/\?volver=/);
  await page.getByRole("button", { name: /^Agencia/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Tienda en línea" })).toBeVisible();

  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await signIn(page, "agencia", "/?volver=//ejemplo.test/o/");
  await expect(page).toHaveURL(`/o/${ids.norte}/proyectos`);
});

test("un 401 durante el uso cierra la sesión y lo explica", async ({ page }) => {
  await signIn(page, "agencia");
  await expect(page.getByRole("link", { name: "Tienda en línea" })).toBeVisible();
  await failNext(page, "getProject", 401);
  await page.getByRole("link", { name: "Tienda en línea" }).click();
  await expect(page.getByText("Tu sesión ha caducado.")).toBeVisible();
  await expect(page).toHaveURL("/");
  await page.goto(detail);
  await expect(page.getByLabel("Correo")).toBeVisible();
});

test("403: el cliente no puede crear proyectos ni proponer cambios", async ({ page }) => {
  await signIn(page, "cliente");
  await expect(page.getByRole("heading", { name: "Pendientes de tu decisión" })).toBeVisible();
  for (const path of [`/o/${ids.norte}/proyectos/nuevo`, `${detail}/cambios/nuevo`]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Tu rol no permite entrar aquí" })).toBeVisible();
  }
});

test("404: proyectos de otra cuenta, borradores ocultos, IDs inválidos y organizaciones ajenas", async ({ page }) => {
  await signIn(page, "cliente");
  await expect(page.getByRole("heading", { name: "Pendientes de tu decisión" })).toBeVisible();
  for (const path of [
    `/o/${ids.norte}/proyectos/${ids.carta}`,
    `${detail}/cambios/${ids.idiomas}`,
    `/o/${ids.norte}/proyectos/no-es-uuid`,
    `/o/${ids.boreal}/proyectos`,
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "No encontramos lo que buscas" }), path).toBeVisible();
  }
});

test("una membresía revocada durante el uso retira la organización", async ({ page }) => {
  await signIn(page, "agencia");
  await expect(page.getByRole("link", { name: "Tienda en línea" })).toBeVisible();
  // Otra petición guarda los datos; después se revoca la membresía en el estado compartido.
  await page.goto(`${detail}/cambios/${ids.idiomas}`);
  await page.getByRole("button", { name: "Enviar al cliente" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Enviar al cliente" }).click();
  await expect(page.getByText("Solicitud enviada.")).toBeVisible();
  await page.evaluate((userId) => {
    const key = "scopelock.mock.db.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    db.users.find((user: { id: string }) => user.id === userId).memberships[0].active = false;
    localStorage.setItem(key, JSON.stringify(db));
  }, ids.nora);
  await page.getByRole("link", { name: "Proyectos" }).first().click();
  await expect(page.getByRole("heading", { name: "No encontramos lo que buscas" })).toBeVisible();
  await expect(page.getByRole("navigation")).not.toContainText("Proyectos");
  await page.getByRole("link", { name: "Ir al inicio" }).click();
  await expect(page.getByRole("heading", { name: "Todavía no tienes acceso a ningún proyecto" })).toBeVisible();
});

test("409: una decisión tomada en otra pestaña se muestra sin repetirla", async ({ page, context }) => {
  const path = `${detail}/cambios/${ids.suscripcion}`;
  const second = await context.newPage();
  await signIn(page, "cliente", path);
  await expect(page).toHaveURL(/volver|cambios/);
  await signIn(second, "varias", path);
  for (const tab of [page, second]) {
    await tab.goto(path);
    await tab.getByRole("button", { name: "Aprobar cambio" }).click();
  }
  await page.getByRole("dialog").getByRole("button", { name: "Aprobar cambio" }).click();
  await expect(page.getByText("Cambio aprobado.")).toBeVisible();

  await second.getByRole("dialog").getByRole("button", { name: "Aprobar cambio" }).click();
  await expect(second.getByText("Este cambio ya estaba aprobado.")).toBeFocused();
  await expect(second.getByRole("dialog")).toBeHidden();
  await expect(second.getByText("2.990,00 €")).toBeVisible();
  await expect(second.getByRole("button", { name: "Aprobar cambio" })).toBeHidden();
});

test("422: se validan los campos y un rechazo del servidor conserva lo escrito", async ({ page }) => {
  await signIn(page, "agencia");
  await expect(page.getByRole("link", { name: "Tienda en línea" })).toBeVisible();
  await page.goto(`${detail}/cambios/nuevo`);
  await page.getByLabel("Título").fill("   ");
  await page.getByLabel("Coste adicional en euros").fill("-5");
  await page.getByLabel("Días naturales adicionales").fill("1,5");
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(page.getByLabel("Título")).toBeFocused();
  await expect(page.getByLabel("Coste adicional en euros")).toHaveAccessibleDescription(/no puede ser negativo/);
  await expect(page.getByLabel("Días naturales adicionales")).toHaveAccessibleDescription(/sin decimales/);

  await page.getByLabel("Título").fill("Cambio sin impacto");
  await page.getByLabel("Qué cambia").fill("Solo queda constancia.");
  await page.getByLabel("Coste adicional en euros").fill("0");
  await page.getByLabel("Días naturales adicionales").fill("0");
  await failNext(page, "createChange", 422);
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(page.getByText(/el servidor no admite alguno de los datos/)).toBeVisible();
  await expect(page.getByLabel("Título")).toHaveValue("Cambio sin impacto");
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Cambio sin impacto" })).toBeVisible();
});

test("la carga se anuncia y un fallo del servidor permite reintentar", async ({ page }) => {
  await signIn(page, "agencia");
  await expect(page.getByRole("link", { name: "Tienda en línea" })).toBeVisible();
  await setLatency(page, 1500);
  await page.getByRole("link", { name: "Tienda en línea" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Cargando el proyecto" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Tienda en línea" })).toBeVisible();

  await setLatency(page, 0);
  await failNext(page, "listProjects", 500);
  await page.getByRole("navigation").getByRole("link", { name: "Proyectos" }).click();
  await expect(page.getByRole("heading", { name: "No se pudo cargar esta página" })).toBeVisible();
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByRole("link", { name: "Tienda en línea" })).toBeVisible();
});

test("el cliente sin solicitudes pendientes ve un estado vacío", async ({ page }) => {
  await signIn(page, "otroCliente");
  await page.getByRole("link", { name: "Aviso de alérgenos por plato" }).click();
  await page.getByRole("button", { name: "Aprobar cambio" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Aprobar cambio" }).click();
  await expect(page.getByText("Cambio aprobado.")).toBeVisible();
  await page.getByRole("link", { name: "Pendientes" }).click();
  await expect(page.getByRole("heading", { name: "No tienes nada que decidir" })).toBeVisible();
});
