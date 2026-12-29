import { expect, type Page } from "@playwright/test";
import type { MockOperation } from "../../src/client/mock/server";

export { ids } from "../../src/client/mock/fixtures";

const EMAIL = {
  agencia: "agencia@scopelock.test",
  cliente: "cliente@scopelock.test",
  otroCliente: "otro-cliente@scopelock.test",
  varias: "varias@scopelock.test",
  sinAcceso: "sin-acceso@scopelock.test",
};

/** Los mocks no existen en el build de producción que usa test:worker. */
export const usesProductionBuild = Boolean(process.env.TEST_WORKER);

export async function signIn(page: Page, account: keyof typeof EMAIL, path = "/") {
  await page.goto(path);
  await page.getByLabel("Correo").fill(EMAIL[account]);
  await page.getByLabel("Contraseña").fill("demo");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByLabel("Contraseña")).toBeHidden();
}

/** La próxima vez que se llame a la operación, la API ficticia responde con ese estado. */
export const failNext = (page: Page, operation: MockOperation, status: number) =>
  page.evaluate(
    ([name, value]) => localStorage.setItem("scopelock.mock.fault", JSON.stringify({ [name]: value })),
    [operation, status] as const,
  );

export const setLatency = (page: Page, ms: number) =>
  page.evaluate((value) => localStorage.setItem("scopelock.mock.latency", String(value)), ms);

export async function expectNoHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}
