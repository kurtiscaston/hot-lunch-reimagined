import { readFile } from "node:fs/promises";

import { expect, type Locator, test } from "@playwright/test";

/** Noon Pacific on a date the seed already uses. Nov 20 is a later Friday. */
const FROZEN_AT = "2026-11-12T20:00:00.000Z";

async function expectTouchTarget(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  expect(box?.width).toBeGreaterThanOrEqual(44);
}

test("a volunteer schedules a vendor day, a parent orders it, and the CSV includes it", async ({
  page,
}) => {
  await page.clock.setFixedTime(FROZEN_AT);
  await page.goto("/admin");
  const editMenu = page.getByRole("link", { name: "Edit menu" });
  await expect(editMenu).toBeVisible();
  await expectTouchTarget(editMenu);
  await editMenu.click();
  await expect(page.getByRole("heading", { level: 1, name: "Menu and schedule" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Birch & Rye Kitchen" })).toBeVisible();

  const vendorName = page.getByLabel("Vendor name");
  await expectTouchTarget(vendorName);
  await page.getByRole("button", { name: "Add vendor" }).click();
  const vendorAlert = page.getByRole("alert").filter({ hasText: "Enter a vendor name." });
  await expect(vendorAlert).toBeVisible();
  await expect(vendorName).toHaveAttribute("aria-invalid", "true");
  await expect(vendorName).toHaveAttribute("aria-describedby", /vendor-name-error/);

  await vendorName.fill("Cedar Spoon");
  await vendorName.press("Enter");
  await expect(page.getByRole("heading", { name: "Cedar Spoon" })).toBeVisible();

  const vendor = page.getByRole("article", { name: "Cedar Spoon" });
  await vendor.getByLabel("Meal name").fill("Maple squash soup");
  await vendor.getByLabel("Price").fill("6.50");
  await vendor.getByRole("button", { name: "Add meal to Cedar Spoon" }).click();
  await expect(vendor.getByText("Maple squash soup", { exact: true })).toBeVisible();
  await vendor.getByLabel("Meal name").fill("Orchard barley bowl");
  await vendor.getByLabel("Price").fill("7.25");
  await vendor.getByRole("button", { name: "Add meal to Cedar Spoon" }).click();
  await expect(vendor.getByText("Orchard barley bowl", { exact: true })).toBeVisible();

  await page.getByLabel("Lunch date").fill("2026-11-20");
  await page.getByLabel("Vendor", { exact: true }).selectOption({ label: "Cedar Spoon" });
  const soup = page.getByRole("checkbox", { name: /Maple squash soup/ });
  await expectTouchTarget(soup);
  await soup.check();
  await page.getByLabel("Cutoff date").fill("2026-11-20");
  await page.getByLabel("Cutoff time").fill("09:00");
  await page.getByRole("button", { name: "Schedule lunch" }).click();
  await expect(page.getByRole("heading", { name: /Friday lunch/ })).toBeVisible();

  await page.goto("/orders");
  await page.getByLabel("Household", { exact: true }).selectOption({ label: "Brindle" });
  const day = page.locator("article").filter({ has: page.getByRole("heading", { name: "Friday lunch" }) });
  await expect(day).toContainText("Cedar Spoon");
  await expect(day).toContainText("9:00");
  await expect(day.getByText("Open", { exact: true })).toBeVisible();
  await expect(day.getByText("Locks in")).toBeVisible();
  const ada = day.getByRole("region", { name: "Ada Brindle" });
  await ada.getByRole("button", { name: "Maple squash soup" }).click();
  await ada.getByRole("button", { name: /Place order for Ada/ }).click();
  await expect(ada.getByText(/Ordered: Maple squash soup/)).toBeVisible();

  await page.goto("/admin");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export orders" }).click();
  const download = await downloadPromise;
  const csvPath = await download.path();
  if (!csvPath) {
    throw new Error("CSV download was empty");
  }
  const csv = await readFile(csvPath, "utf8");
  expect(csv).toContain("Cedar Spoon");
  expect(csv).toContain("Maple squash soup");
  expect(csv).toContain("Ada Brindle");
  expect(csv).toContain("6.50");
});
