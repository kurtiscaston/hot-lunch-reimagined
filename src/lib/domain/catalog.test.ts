import { describe, expect, it } from "vitest";

import { addMeal, addVendor, editMeal, renameVendor } from "@/lib/domain/catalog";
import { parsePriceCents } from "@/lib/domain/price";
import { placeOrder } from "@/lib/domain/place-order";
import { createSeed, MENU_DAY_IDS } from "@/lib/domain/seed";
import { dateAtZone } from "@/lib/domain/time-zone";

const NOW = dateAtZone(2026, 11, 12, 12, 0);

describe("vendor and meal editing", () => {
  it("adds a vendor and rejects a blank or duplicate name", () => {
    const snapshot = createSeed(NOW);
    const added = addVendor(snapshot, "  Cedar   Spoon ", "ven-cedar");
    expect(added.ok).toBe(true);
    if (!added.ok) {
      return;
    }
    expect(added.vendor.name).toBe("Cedar Spoon");

    expect(addVendor(added.snapshot, "   ", "ven-blank")).toEqual({
      ok: false,
      name: "required",
    });
    expect(addVendor(added.snapshot, "cedar spoon", "ven-dup")).toEqual({
      ok: false,
      name: "duplicate",
    });
    expect(addVendor(added.snapshot, "Birch & Rye Kitchen", "ven-birch-2")).toEqual({
      ok: false,
      name: "duplicate",
    });
  });

  it("renames a vendor without touching meals or orders", () => {
    const snapshot = createSeed(NOW);
    const renamed = renameVendor(snapshot, "ven-birch", "Birch Table");
    expect(renamed.ok).toBe(true);
    if (!renamed.ok) {
      return;
    }
    expect(renamed.snapshot.vendors.find((vendor) => vendor.id === "ven-birch")?.name).toBe(
      "Birch Table",
    );
    expect(renamed.snapshot.menuItems).toBe(snapshot.menuItems);
    expect(renamed.snapshot.orders).toBe(snapshot.orders);
    expect(renameVendor(snapshot, "ven-missing", "Other")).toEqual({
      ok: false,
      vendor: "unknown",
    });
  });

  it("parses prices as whole cents and rejects float input", () => {
    expect(Number.isInteger(19.99 * 100)).toBe(false);
    expect(parsePriceCents("8.10")).toEqual({ ok: true, cents: 810 });
    expect(parsePriceCents("19.99")).toEqual({ ok: true, cents: 1999 });
    expect(parsePriceCents("0.29")).toEqual({ ok: true, cents: 29 });
    expect(parsePriceCents("7.5")).toEqual({ ok: true, cents: 750 });
    expect(parsePriceCents("0")).toEqual({ ok: true, cents: 0 });
    expect(parsePriceCents(" 7.50 ")).toEqual({ ok: true, cents: 750 });
    expect(parsePriceCents("1.005")).toEqual({ ok: false, reason: "invalid" });
    expect(parsePriceCents("-1")).toEqual({ ok: false, reason: "invalid" });
    expect(parsePriceCents("1e2")).toEqual({ ok: false, reason: "invalid" });
    expect(parsePriceCents("$7.50")).toEqual({ ok: false, reason: "invalid" });
    expect(parsePriceCents("10000")).toEqual({ ok: false, reason: "invalid" });
    expect(parsePriceCents("")).toEqual({ ok: false, reason: "invalid" });
  });

  it("keeps meal names unique within a vendor and allows the same name elsewhere", () => {
    let snapshot = createSeed(NOW);
    const vendor = addVendor(snapshot, "Cedar Spoon", "ven-cedar");
    if (!vendor.ok) {
      throw new Error("vendor");
    }
    snapshot = vendor.snapshot;
    const soup = addMeal(
      snapshot,
      { vendorId: "ven-cedar", name: "Maple squash soup", priceCents: 650 },
      "item-soup",
    );
    expect(soup.ok).toBe(true);
    if (!soup.ok) {
      return;
    }
    snapshot = soup.snapshot;
    expect(
      addMeal(
        snapshot,
        { vendorId: "ven-cedar", name: "maple squash soup", priceCents: 700 },
        "item-dup",
      ),
    ).toMatchObject({ ok: false, name: "duplicate" });
    const elsewhere = addMeal(
      snapshot,
      { vendorId: "ven-birch", name: "Maple squash soup", priceCents: 700 },
      "item-birch-soup",
    );
    expect(elsewhere.ok).toBe(true);
    expect(addMeal(snapshot, { vendorId: "ven-missing", name: "Soup", priceCents: 100 }, "item-x")).toEqual({
      ok: false,
      vendor: "unknown",
    });
    expect(
      addMeal(snapshot, { vendorId: "ven-cedar", name: "Free broth", priceCents: 1.5 }, "item-float"),
    ).toMatchObject({ ok: false, price: "invalid" });
  });

  it("leaves the price on orders already placed when a meal price changes", () => {
    const snapshot = createSeed(NOW);
    const meal = snapshot.menuItems.find((item) => item.id === "item-pebble-sesame");
    const order = snapshot.orders.find((entry) => entry.itemId === "item-pebble-sesame");
    if (!meal || !order) {
      throw new Error("seed is missing the sesame bowl");
    }
    const edited = editMeal(snapshot, {
      itemId: meal.id,
      name: meal.name,
      priceCents: 950,
    });
    expect(edited.ok).toBe(true);
    if (!edited.ok) {
      return;
    }
    expect(edited.snapshot.orders).toBe(snapshot.orders);
    expect(edited.snapshot.orders.find((entry) => entry.id === order.id)?.priceCents).toBe(
      order.priceCents,
    );
    expect(edited.snapshot.menuItems.find((item) => item.id === meal.id)?.priceCents).toBe(950);

    const placed = placeOrder(
      edited.snapshot,
      { studentId: "stu-ada-brindle", menuDayId: MENU_DAY_IDS.imminent, itemId: meal.id },
      NOW,
    );
    expect(placed.ok).toBe(true);
    if (placed.ok) {
      expect(placed.order.priceCents).toBe(950);
    }

    expect(
      editMeal(snapshot, { itemId: meal.id, name: meal.name, priceCents: 9.5 }),
    ).toMatchObject({ ok: false, price: "invalid" });
  });
});
