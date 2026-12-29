import { expect, test } from "@playwright/test";
import { mockToken } from "../../src/client/mock/server";
import { ids, usesProductionBuild } from "./helpers";

test.skip(!usesProductionBuild, "Comprueba el build de producción: npm run test:worker");

test("producción no activa los mocks ni acepta una sesión ficticia", async ({ page }) => {
  await page.goto("/");
  await page.evaluate((token) => {
    sessionStorage.setItem("scopelock.mock.session", token);
    localStorage.setItem("scopelock.mock.latency", "0");
  }, mockToken(ids.nora));

  await page.goto(`/o/${ids.norte}/proyectos`);
  await expect(page.getByText("El inicio de sesión todavía no está configurado en este entorno.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeDisabled();
  await expect(page.getByText("Cuentas ficticias")).toHaveCount(0);
  await expect(page.getByText("datos ficticios")).toHaveCount(0);
});
