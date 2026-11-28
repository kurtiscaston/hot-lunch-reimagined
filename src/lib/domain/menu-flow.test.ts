import { describe, expect, it } from "vitest";

import { addMeal, addVendor, editMeal } from "@/lib/domain/catalog";
import {
  dayTotals,
  ordersCsv,
  reconciliationCsv,
  reconcileHouseholds,
  unorderedStudents,
  vendorTotals,
} from "@/lib/domain/dashboard";
import { placeOrder } from "@/lib/domain/place-order";
import { applyRollover } from "@/lib/domain/rollover";
import { scheduleMenuDay } from "@/lib/domain/schedule";
import { createSeed } from "@/lib/domain/seed";
import { dateAtZone, formatPrice } from "@/lib/domain/time-zone";
import type { LunchSnapshot } from "@/lib/domain/types";

const NOW = dateAtZone(2026, 11, 12, 12, 0);

function scheduled(now: Date): { snapshot: LunchSnapshot; dayId: string } {
  let snapshot = createSeed(now);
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
  if (!soup.ok) {
    throw new Error("meal");
  }
  snapshot = soup.snapshot;
  const day = scheduleMenuDay(
    snapshot,
    {
      serviceDate: "2026-11-20",
      vendorId: "ven-cedar",
      itemIds: ["item-soup"],
      cutoffDate: "2026-11-20",
      cutoffTime: "09:00",
    },
    now,
    "day-cedar",
  );
  if (!day.ok) {
    throw new Error("day");
  }
  return { snapshot: day.snapshot, dayId: day.day.id };
}

describe("a scheduled day flows through totals, reconciliation, and CSV", () => {
  it("counts a new order at the price that was current, then keeps that price", () => {
    const { snapshot, dayId } = scheduled(NOW);
    const before = reconcileHouseholds(snapshot).find((row) => row.householdId === "hh-brindle");
    if (!before) {
      throw new Error("brindle");
    }
    expect(unorderedStudents(snapshot, NOW).some((row) => row.menuDayId === dayId)).toBe(true);

    const placed = placeOrder(
      snapshot,
      { studentId: "stu-ada-brindle", menuDayId: dayId, itemId: "item-soup" },
      NOW,
    );
    expect(placed.ok).toBe(true);
    if (!placed.ok) {
      return;
    }
    expect(placed.order.priceCents).toBe(650);

    const after = reconcileHouseholds(placed.snapshot).find((row) => row.householdId === "hh-brindle");
    expect(after?.owedCents).toBe(before.owedCents + 650);
    expect(after?.paidCents).toBe(before.paidCents);
    expect(after?.status).toBe("short");
    expect(vendorTotals(placed.snapshot).find((row) => row.id === "ven-cedar")).toMatchObject({
      label: "Cedar Spoon",
      count: 1,
      cents: 650,
    });
    expect(dayTotals(placed.snapshot).find((row) => row.id === dayId)?.cents).toBe(650);

    const orders = ordersCsv(placed.snapshot);
    expect(orders).toContain("Cedar Spoon");
    expect(orders).toContain("Maple squash soup");
    expect(orders).toContain("Ada Brindle");
    expect(orders).toContain(formatPrice(650));
    const reconciliation = reconciliationCsv(placed.snapshot);
    expect(reconciliation).toContain("Brindle");
    expect(reconciliation).toContain(formatPrice(after?.owedCents ?? 0));

    const edited = editMeal(placed.snapshot, {
      itemId: "item-soup",
      name: "Squash and apple soup",
      priceCents: 900,
    });
    expect(edited.ok).toBe(true);
    if (!edited.ok) {
      return;
    }
    expect(edited.snapshot.orders.find((order) => order.id === placed.order.id)?.priceCents).toBe(650);
    expect(
      reconcileHouseholds(edited.snapshot).find((row) => row.householdId === "hh-brindle")?.owedCents,
    ).toBe(after?.owedCents);
    const renamed = ordersCsv(edited.snapshot);
    expect(renamed).toContain("Squash and apple soup");
    expect(renamed).toContain(formatPrice(650));

    const again = placeOrder(
      edited.snapshot,
      { studentId: "stu-theo-brindle", menuDayId: dayId, itemId: "item-soup" },
      NOW,
    );
    expect(again.ok).toBe(true);
    if (!again.ok) {
      return;
    }
    expect(again.order.priceCents).toBe(900);
    expect(vendorTotals(again.snapshot).find((row) => row.id === "ven-cedar")).toMatchObject({
      count: 2,
      cents: 1550,
    });
    expect(ordersCsv(again.snapshot)).toContain(formatPrice(900));
  });

  it("archives a volunteer day at rollover and lets that date be scheduled again", () => {
    const { snapshot } = scheduled(NOW);
    const placed = placeOrder(
      snapshot,
      { studentId: "stu-ada-brindle", menuDayId: "day-cedar", itemId: "item-soup" },
      NOW,
    );
    if (!placed.ok) {
      throw new Error("order");
    }
    const rolled = applyRollover(placed.snapshot, NOW);
    expect(rolled.vendors.some((vendor) => vendor.name === "Cedar Spoon")).toBe(true);
    expect(rolled.menuItems.find((item) => item.id === "item-soup")?.priceCents).toBe(650);
    expect(rolled.menuDays.find((day) => day.id === "prior-day-cedar")).toMatchObject({
      archived: true,
      serviceDate: "2026-11-20",
    });
    expect(rolled.orders.find((order) => order.id === "prior-ord-stu-ada-brindle-day-cedar")).toMatchObject({
      archived: true,
      priceCents: 650,
      menuDayId: "prior-day-cedar",
    });
    expect(vendorTotals(rolled).some((row) => row.label === "Cedar Spoon")).toBe(false);
    expect(dayTotals(rolled).some((row) => row.id === "prior-day-cedar")).toBe(false);
    expect(reconcileHouseholds(rolled).every((row) => row.owedCents === 0)).toBe(true);

    const again = scheduleMenuDay(
      rolled,
      {
        serviceDate: "2026-11-20",
        vendorId: "ven-cedar",
        itemIds: ["item-soup"],
        cutoffDate: "2026-11-20",
        cutoffTime: "09:00",
      },
      NOW,
      "day-cedar-next",
    );
    expect(again.ok).toBe(true);
  });
});
