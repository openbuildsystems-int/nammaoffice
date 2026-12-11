import { test as base, expect, type Page } from "@playwright/test";

/** Native dialogs must never substitute for the application's accessible dialogs. */
export const test = base.extend<{ guardNativeDialogs: (page: Page) => void }>({
  guardNativeDialogs: [async ({ page }, use) => {
    const events: string[] = [];
    const watched = new WeakSet<Page>();
    const guard = (target: Page) => {
      if (watched.has(target)) return;
      watched.add(target);
      target.on("dialog", dialog => {
        events.push(`${dialog.type()}: ${dialog.message()}`);
        void dialog.dismiss();
      });
    };
    guard(page);
    await use(guard);
    expect(events, "Application actions and draft recovery must not open browser dialogs").toEqual([]);
  }, { auto: true }],
});

export { expect, type Page };

export async function confirmDialog(page: Page, title: string | RegExp, button: string) {
  const dialog = page.getByRole("dialog", { name: title, exact: typeof title === "string" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: button, exact: true }).click();
  await expect(dialog).toHaveCount(0);
}
