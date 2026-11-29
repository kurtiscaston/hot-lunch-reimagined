import { isCents } from "@/lib/domain/price";
import type { LunchSnapshot, MenuItem, Vendor } from "@/lib/domain/types";

/**
 * Volunteer edits to vendors and meals.
 *
 * An order copies priceCents from the meal at the moment it is placed.
 * Changing a meal's price leaves orders already placed at that copied price.
 * Household totals, reconciliation, and CSV use the order's price.
 *
 * The order does not copy the meal name. Totals and CSV look the meal up
 * by id, so renaming a meal changes the name shown for earlier orders.
 */

export const MAX_MENU_NAME_LENGTH = 80;

export type CatalogNameIssue = "required" | "duplicate" | "too-long";

export type AddVendorResult =
  | { ok: true; snapshot: LunchSnapshot; vendor: Vendor }
  | { ok: false; name: CatalogNameIssue };

export type RenameVendorResult =
  | { ok: true; snapshot: LunchSnapshot; vendor: Vendor }
  | { ok: false; name?: CatalogNameIssue; vendor?: "unknown" };

export type MealWriteResult =
  | { ok: true; snapshot: LunchSnapshot; item: MenuItem }
  | { ok: false; name?: CatalogNameIssue; price?: "invalid"; vendor?: "unknown"; meal?: "unknown" };

export function normalizeMenuName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

function sameMenuName(left: string, right: string): boolean {
  return (
    normalizeMenuName(left).toLocaleLowerCase("en-CA") ===
    normalizeMenuName(right).toLocaleLowerCase("en-CA")
  );
}

function assertFreshId(ids: readonly string[], id: string): void {
  if (id.trim() === "" || ids.includes(id)) {
    throw new Error("Expected a new id");
  }
}

function nameIssue(name: string, taken: boolean): CatalogNameIssue | undefined {
  const normalized = normalizeMenuName(name);
  if (normalized.length === 0) {
    return "required";
  }
  if ([...normalized].length > MAX_MENU_NAME_LENGTH) {
    return "too-long";
  }
  if (taken) {
    return "duplicate";
  }
  return undefined;
}

function vendorNameTaken(snapshot: LunchSnapshot, name: string, ignoreId?: string): boolean {
  return snapshot.vendors.some(
    (vendor) => vendor.id !== ignoreId && sameMenuName(vendor.name, name),
  );
}

function mealNameTaken(
  snapshot: LunchSnapshot,
  vendorId: string,
  name: string,
  ignoreId?: string,
): boolean {
  return snapshot.menuItems.some(
    (item) => item.vendorId === vendorId && item.id !== ignoreId && sameMenuName(item.name, name),
  );
}

export function vendorNameMessage(issue: CatalogNameIssue): string {
  switch (issue) {
    case "required":
      return "Enter a vendor name.";
    case "duplicate":
      return "A vendor already uses that name.";
    case "too-long":
      return "Use 80 characters or fewer.";
  }
}

export function mealNameMessage(issue: CatalogNameIssue): string {
  switch (issue) {
    case "required":
      return "Enter a meal name.";
    case "duplicate":
      return "This vendor already has a meal with that name.";
    case "too-long":
      return "Use 80 characters or fewer.";
  }
}

export const PRICE_MESSAGE =
  "Enter a price from 0.00 to 9999.99, such as 7.50. The amount is stored in cents.";

export function addVendor(snapshot: LunchSnapshot, name: string, vendorId: string): AddVendorResult {
  const issue = nameIssue(name, vendorNameTaken(snapshot, name));
  if (issue) {
    return { ok: false, name: issue };
  }
  assertFreshId(
    snapshot.vendors.map((vendor) => vendor.id),
    vendorId,
  );
  const vendor: Vendor = { id: vendorId, name: normalizeMenuName(name) };
  return { ok: true, vendor, snapshot: { ...snapshot, vendors: [...snapshot.vendors, vendor] } };
}

export function renameVendor(
  snapshot: LunchSnapshot,
  vendorId: string,
  name: string,
): RenameVendorResult {
  const current = snapshot.vendors.find((vendor) => vendor.id === vendorId);
  if (!current) {
    return { ok: false, vendor: "unknown" };
  }
  const issue = nameIssue(name, vendorNameTaken(snapshot, name, vendorId));
  if (issue) {
    return { ok: false, name: issue };
  }
  const vendor: Vendor = { ...current, name: normalizeMenuName(name) };
  if (vendor.name === current.name) {
    return { ok: true, vendor, snapshot };
  }
  return {
    ok: true,
    vendor,
    snapshot: {
      ...snapshot,
      vendors: snapshot.vendors.map((entry) => (entry.id === vendorId ? vendor : entry)),
    },
  };
}

export function addMeal(
  snapshot: LunchSnapshot,
  input: { vendorId: string; name: string; priceCents: number },
  itemId: string,
): MealWriteResult {
  if (!snapshot.vendors.some((vendor) => vendor.id === input.vendorId)) {
    return { ok: false, vendor: "unknown" };
  }
  const issue = nameIssue(input.name, mealNameTaken(snapshot, input.vendorId, input.name));
  const price = isCents(input.priceCents) ? undefined : ("invalid" as const);
  if (issue || price) {
    return { ok: false, name: issue, price };
  }
  assertFreshId(
    snapshot.menuItems.map((item) => item.id),
    itemId,
  );
  const item: MenuItem = {
    id: itemId,
    vendorId: input.vendorId,
    name: normalizeMenuName(input.name),
    priceCents: input.priceCents,
  };
  return { ok: true, item, snapshot: { ...snapshot, menuItems: [...snapshot.menuItems, item] } };
}

export function editMeal(
  snapshot: LunchSnapshot,
  input: { itemId: string; name: string; priceCents: number },
): MealWriteResult {
  const current = snapshot.menuItems.find((item) => item.id === input.itemId);
  if (!current) {
    return { ok: false, meal: "unknown" };
  }
  const issue = nameIssue(
    input.name,
    mealNameTaken(snapshot, current.vendorId, input.name, current.id),
  );
  const price = isCents(input.priceCents) ? undefined : ("invalid" as const);
  if (issue || price) {
    return { ok: false, name: issue, price };
  }
  const item: MenuItem = {
    ...current,
    name: normalizeMenuName(input.name),
    priceCents: input.priceCents,
  };
  if (item.name === current.name && item.priceCents === current.priceCents) {
    return { ok: true, item, snapshot };
  }
  return {
    ok: true,
    item,
    snapshot: {
      ...snapshot,
      menuItems: snapshot.menuItems.map((entry) => (entry.id === item.id ? item : entry)),
    },
  };
}
