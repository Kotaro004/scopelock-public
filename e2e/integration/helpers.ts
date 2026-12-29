import { type Browser, expect, type Page } from "@playwright/test";
import postgres from "postgres";

/** Cuentas y organizaciones de supabase/seed.sql. Solo existen en una instancia local desechable. */
export const north = "20000000-0000-4000-8000-000000000001";
export const south = "20000000-0000-4000-8000-000000000002";
const userId = (n: number) => `10000000-0000-4000-8000-00000000000${n}`;
export const users = {
  agency: 1,
  client: 2,
  otherClient: 3,
  otherAgency: 4,
  noAccess: 6,
} as const;
export type User = keyof typeof users;

const email = (user: User) => `demo${users[user]}@example.test`;
const PASSWORD = "Local-only-demo-2026";
const STORAGE_KEY = "scopelock.auth";

/** Conexión administrativa solo para preparar escenarios. La dirección local es fija a propósito. */
async function admin<T>(run: (sql: postgres.Sql) => Promise<T>) {
  const sql = postgres("postgres://postgres:postgres@127.0.0.1:54322/postgres", { max: 1 });
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

export const setMembership = (user: User, active: boolean) =>
  admin((sql) => sql`update public.memberships set active = ${active} where user_id = ${userId(users[user])}`);

export const deleteAuthSessions = (user: User) =>
  admin((sql) => sql`delete from auth.sessions where user_id = ${userId(users[user])}`);

export async function signIn(page: Page, user: User, path = "/") {
  await page.goto(path);
  await page.getByLabel("Correo").fill(email(user));
  await page.getByLabel("Contraseña").fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("button", { name: "Cerrar sesión" })).toBeVisible();
}

/** Cada persona usa un contexto propio: no comparten almacenamiento ni sesión. */
export async function openAs(browser: Browser, user: User, path?: string) {
  const context = await browser.newContext(process.env.CAPTURE_DIR ? { deviceScaleFactor: 2 } : {});
  const page = await context.newPage();
  await signIn(page, user, path);
  return page;
}

export type StoredSession = { access_token: string; refresh_token: string; expires_at: number };

export const storedSession = (page: Page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null") as StoredSession | null, STORAGE_KEY);

/** Hace que el SDK considere caducado el token y tenga que renovarlo con Supabase Auth. */
export const expireStoredToken = (page: Page) =>
  page.evaluate((key) => {
    const session = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...session, expires_at: 1 }));
  }, STORAGE_KEY);

export async function createProject(page: Page, name: string) {
  await page.goto(`/o/${north}/proyectos/nuevo`);
  await page.getByLabel("Nombre del proyecto").fill(name);
  await page.getByLabel("Cliente").selectOption({ label: "Nube" });
  await page.getByLabel("Presupuesto en euros").fill("2.000");
  await page.getByLabel("Fecha de entrega").fill("2027-05-10");
  await page.getByRole("button", { name: "Crear proyecto" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return new URL(page.url()).pathname;
}

export async function draftChange(page: Page, project: string, title: string, euros: string, days: string) {
  await page.goto(`${project}/cambios/nuevo`);
  await page.getByLabel("Título").fill(title);
  await page.getByLabel("Qué cambia").fill("Diseño y carga de las fichas de cada producto.");
  await page.getByLabel("Coste adicional en euros").fill(euros);
  await page.getByLabel("Días naturales adicionales").fill(days);
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  return new URL(page.url()).pathname;
}

export async function submitChange(page: Page) {
  await page.getByRole("button", { name: "Enviar al cliente" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Enviar al cliente" }).click();
  await expect(page.getByText("Solicitud enviada.")).toBeVisible();
}

export async function approveChange(page: Page) {
  await page.getByRole("button", { name: "Aprobar cambio" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Aprobar cambio" }).click();
}

export async function expectTotals(page: Page, budget: string, date: string) {
  const row = page.getByRole("table", { name: /Presupuesto y entrega/ }).getByRole("row", { name: /^Vigente/ });
  await expect(row).toContainText(budget);
  await expect(row).toContainText(date);
}

/** Guarda capturas del recorrido real solo si se indica CAPTURE_DIR. */
export async function capture(page: Page, name: string) {
  if (process.env.CAPTURE_DIR) {
    await page.screenshot({ path: `${process.env.CAPTURE_DIR}/${name}.png`, fullPage: true });
  }
}
