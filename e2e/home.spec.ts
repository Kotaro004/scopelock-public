import { expect, test } from "@playwright/test";

test("la portada se sirve con estilos y en español", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page.getByRole("heading", { name: "SCOPELOCK" })).toBeVisible();
  await expect(page.getByRole("main")).toHaveCSS("display", "grid");
});
