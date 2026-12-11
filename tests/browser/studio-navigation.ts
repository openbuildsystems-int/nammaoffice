import { expect, type Page } from "@playwright/test";

export async function expectStudioReady(page: Page) {
  await expect(page.locator(".studio-main h1")).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/(?!login(?:[?#]|$))[^/?#]+/);
}

export async function openStudioNavigation(page: Page) {
  const nav = page.getByRole("navigation", { name: "Studio navigation", exact: true });
  if (!await nav.isVisible()) await page.getByRole("button", { name: "Open workspace menu", exact: true }).click();
  await expect(nav).toBeVisible();
  return nav;
}

export async function openStudioGroup(page: Page, group: "Content" | "Website" | "Settings") {
  const nav = await openStudioNavigation(page);
  const toggle = nav.getByRole("button", { name: group, exact: true });
  if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  return nav;
}
