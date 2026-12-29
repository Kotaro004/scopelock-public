import { expect, test } from "@playwright/test";
import { deleteAuthSessions, expireStoredToken, north, openAs, signIn, storedSession } from "./helpers";

test("las credenciales incorrectas se explican y no crean sesión", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Correo").fill("demo1@example.test");
  await page.getByLabel("Contraseña").fill("incorrecta");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByText("El correo o la contraseña no coinciden.")).toBeVisible();
  expect(await storedSession(page)).toBeNull();
});

test("una cuenta sin membresías ve el estado sin acceso", async ({ browser }) => {
  const page = await openAs(browser, "noAccess");
  await expect(page.getByRole("heading", { name: "Todavía no tienes acceso a ningún proyecto" })).toBeVisible();
});

test("un token caducado se renueva sin volver a entrar", async ({ browser }) => {
  const page = await openAs(browser, "agency");
  await expect(page.getByRole("heading", { level: 1, name: "Proyectos" })).toBeVisible();
  const before = await storedSession(page);
  await expireStoredToken(page);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Proyectos" })).toBeVisible();
  const after = await storedSession(page);
  expect(after?.refresh_token).not.toBe(before?.refresh_token);
  expect(after!.expires_at * 1000).toBeGreaterThan(Date.now());
});

test("un fallo de red al renovar ofrece reintentar y conserva la sesión", async ({ browser }) => {
  // Único caso con red manipulada: simula que Supabase Auth no responde.
  const page = await openAs(browser, "agency");
  await expect(page.getByRole("heading", { level: 1, name: "Proyectos" })).toBeVisible();
  await expireStoredToken(page);
  await page.route("**/auth/v1/token**", (route) => route.abort());
  await page.reload();
  await expect(page.getByRole("heading", { name: "No hay conexión con SCOPELOCK" })).toBeVisible({ timeout: 15_000 });
  expect(await storedSession(page)).not.toBeNull();
  await page.unroute("**/auth/v1/token**");
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Proyectos" })).toBeVisible();
});

test("una sesión anulada en el servidor vuelve al acceso", async ({ browser }) => {
  const page = await openAs(browser, "client");
  await expect(page.getByRole("heading", { name: "Pendientes de tu decisión" })).toBeVisible();
  await deleteAuthSessions("client");
  await page.getByRole("navigation").getByRole("link", { name: "Proyectos" }).click();
  await expect(page.getByText("Tu sesión ha caducado.")).toBeVisible();
  await expect(page).toHaveURL("/");
  expect(await storedSession(page)).toBeNull();
});

test("cerrar sesión la elimina, también en las demás pestañas", async ({ browser }) => {
  const page = await openAs(browser, "agency");
  const second = await page.context().newPage();
  await second.goto(`/o/${north}/proyectos`);
  await expect(second.getByRole("heading", { level: 1, name: "Proyectos" })).toBeVisible();
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.getByLabel("Correo")).toBeVisible();
  expect(await storedSession(page)).toBeNull();
  await expect(second.getByText("La sesión se ha cerrado.")).toBeVisible();
  await page.goto(`/o/${north}/proyectos`);
  await expect(page.getByLabel("Correo")).toBeVisible();
});

test("si otra persona entra en el mismo navegador no quedan datos de la anterior", async ({ browser }) => {
  const page = await openAs(browser, "agency", `/o/${north}/proyectos/nuevo`);
  await expect(page.getByLabel("Nombre del proyecto")).toBeVisible();
  const second = await page.context().newPage();
  await second.goto("/");
  await second.getByRole("button", { name: "Cerrar sesión" }).click();
  await signIn(second, "client");
  await expect(second.getByRole("heading", { name: "Pendientes de tu decisión" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pendientes de tu decisión" })).toBeVisible();
  await expect(page.getByLabel("Nombre del proyecto")).toHaveCount(0);
});
