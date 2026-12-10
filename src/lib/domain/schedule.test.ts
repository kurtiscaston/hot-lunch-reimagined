import { describe, expect, it } from "vitest";

import { addMeal, addVendor } from "@/lib/domain/catalog";
import { isOrderingLocked, menuDayStatus } from "@/lib/domain/cutoff";
import type { LunchSnapshot, Reminder } from "@/lib/domain/types";
import { createSeed } from "@/lib/domain/seed";
import {
  removeMenuDay,
  scheduleMenuDay,
  updateMenuDay,
  type ScheduleInput,
} from "@/lib/domain/schedule";
import { dateAtZone, formatCutoff, vancouverWallClock } from "@/lib/domain/time-zone";

function cedarMenu(now: Date): LunchSnapshot {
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
    throw new Error("soup");
  }
  snapshot = soup.snapshot;
  const bowl = addMeal(
    snapshot,
    { vendorId: "ven-cedar", name: "Orchard barley bowl", priceCents: 725 },
    "item-barley",
  );
  if (!bowl.ok) {
    throw new Error("bowl");
  }
  return bowl.snapshot;
}

function input(overrides: Partial<ScheduleInput> = {}): ScheduleInput {
  return {
    serviceDate: "2026-11-20",
    vendorId: "ven-cedar",
    itemIds: ["item-soup"],
    cutoffDate: "2026-11-20",
    cutoffTime: "09:00",
    ...overrides,
  };
}

describe("lunch day scheduling", () => {
  const now = dateAtZone(2026, 11, 12, 12, 0);

  it("schedules a subset of a vendor's meals before lunch", () => {
    const snapshot = cedarMenu(now);
    const scheduled = scheduleMenuDay(snapshot, input(), now, "day-cedar");
    expect(scheduled.ok).toBe(true);
    if (!scheduled.ok) {
      return;
    }
    expect(scheduled.day).toMatchObject({
      label: "Friday lunch",
      serviceDate: "2026-11-20",
      vendorId: "ven-cedar",
      itemIds: ["item-soup"],
    });
    const wall = vancouverWallClock(2026, 11, 20, 9, 0);
    expect(wall.ok).toBe(true);
    if (wall.ok) {
      expect(scheduled.day.cutoffAt).toBe(wall.instant.toISOString());
    }
    expect(formatCutoff(scheduled.day.cutoffAt)).toContain("9:00");
    expect(menuDayStatus(scheduled.day.cutoffAt, now)).toBe("open");
    expect(isOrderingLocked(scheduled.day.cutoffAt, new Date(scheduled.day.cutoffAt))).toBe(true);

    const late = scheduleMenuDay(
      snapshot,
      input({ cutoffTime: "12:00" }),
      now,
      "day-noon",
    );
    expect(late).toEqual({ ok: false, issues: { cutoff: "after-lunch" } });

    const beforeLunch = scheduleMenuDay(
      snapshot,
      input({ cutoffTime: "11:59" }),
      now,
      "day-before",
    );
    expect(beforeLunch.ok).toBe(true);
    if (beforeLunch.ok) {
      const eleven = vancouverWallClock(2026, 11, 20, 11, 59);
      expect(eleven.ok).toBe(true);
      if (eleven.ok) {
        expect(beforeLunch.day.cutoffAt).toBe(eleven.instant.toISOString());
      }
    }
  });

  it("blocks a past date, a duplicate date, a past cutoff, and meals from another vendor", () => {
    const snapshot = cedarMenu(now);
    expect(scheduleMenuDay(snapshot, input({ serviceDate: "2026-11-11" }), now, "day-past")).toEqual({
      ok: false,
      issues: expect.objectContaining({ serviceDate: "past" }),
    });
    expect(
      scheduleMenuDay(snapshot, input({ itemIds: [], vendorId: "" }), now, "day-empty"),
    ).toEqual({
      ok: false,
      issues: expect.objectContaining({ vendor: "required", meals: "required" }),
    });
    expect(
      scheduleMenuDay(snapshot, input({ itemIds: ["item-birch-melt"] }), now, "day-wrong"),
    ).toEqual({
      ok: false,
      issues: { meals: "unknown" },
    });

    const first = scheduleMenuDay(snapshot, input(), now, "day-cedar");
    if (!first.ok) {
      throw new Error("schedule");
    }
    expect(scheduleMenuDay(first.snapshot, input(), now, "day-again")).toEqual({
      ok: false,
      issues: { serviceDate: "duplicate" },
    });
    expect(
      scheduleMenuDay(
        snapshot,
        input({ cutoffDate: "2026-11-12", cutoffTime: "09:00" }),
        dateAtZone(2026, 11, 12, 9, 0),
        "day-now",
      ),
    ).toEqual({
      ok: false,
      issues: { cutoff: "passed" },
    });
    expect(
      scheduleMenuDay(snapshot, input({ cutoffDate: "2026-11-21", cutoffTime: "09:00" }), now, "day-next"),
    ).toEqual({
      ok: false,
      issues: { cutoff: "after-lunch" },
    });
  });

  it("rejects a spring-forward gap and stores the earlier fall-back instant", () => {
    const springNow = dateAtZone(2026, 3, 1, 12, 0);
    const spring = scheduleMenuDay(
      cedarMenu(springNow),
      input({
        serviceDate: "2026-03-20",
        cutoffDate: "2026-03-08",
        cutoffTime: "02:30",
      }),
      springNow,
      "day-gap",
    );
    expect(spring).toEqual({ ok: false, issues: { cutoff: "gap" } });

    const fallNow = dateAtZone(2025, 10, 15, 12, 0);
    const fall = scheduleMenuDay(
      cedarMenu(fallNow),
      input({
        serviceDate: "2025-11-03",
        cutoffDate: "2025-11-02",
        cutoffTime: "01:30",
      }),
      fallNow,
      "day-fall",
    );
    expect(fall.ok).toBe(true);
    if (fall.ok) {
      expect(fall.day.cutoffAt).toBe("2025-11-02T08:30:00.000Z");
      expect(fall.day.cutoffAt).not.toBe("2025-11-02T09:30:00.000Z");
      const label = formatCutoff(fall.day.cutoffAt);
      expect(label).toContain("1:30");
      expect(label).toContain("PDT");
    }
  });

  it("edits and removes a day with no orders, and keeps a day that has orders", () => {
    const snapshot = cedarMenu(now);
    const scheduled = scheduleMenuDay(snapshot, input(), now, "day-cedar");
    if (!scheduled.ok) {
      throw new Error("schedule");
    }
    const reminder: Reminder = {
      id: "rem-cedar",
      householdId: "hh-brindle",
      menuDayId: "day-cedar",
      channel: "email",
      createdAt: now.toISOString(),
      body: "Mock reminder for Friday lunch.",
      status: "mock-sent",
    };
    const withReminder = {
      ...scheduled.snapshot,
      reminders: [...scheduled.snapshot.reminders, reminder],
    };
    const edited = updateMenuDay(
      withReminder,
      "day-cedar",
      input({ itemIds: ["item-barley", "item-soup"], cutoffTime: "08:30" }),
      now,
    );
    expect(edited.ok).toBe(true);
    if (!edited.ok) {
      return;
    }
    expect(edited.day.itemIds).toEqual(["item-soup", "item-barley"]);
    const archived = edited.snapshot.reminders.filter((entry) => entry.menuDayId === "day-cedar");
    expect(archived).toEqual([
      { ...reminder, id: "rem-cedar-superseded-1", archived: true },
    ]);
    expect(edited.snapshot.vendors.some((vendor) => vendor.id === "ven-cedar")).toBe(true);

    const removed = removeMenuDay(edited.snapshot, "day-cedar");
    expect(removed.ok).toBe(true);
    if (removed.ok) {
      expect(removed.snapshot.menuDays.some((day) => day.id === "day-cedar")).toBe(false);
      expect(removed.snapshot.menuItems.some((item) => item.id === "item-soup")).toBe(true);
    }

    const locked = snapshot.menuDays.find((day) => day.id === "day-locked");
    if (!locked) {
      throw new Error("seed day");
    }
    expect(removeMenuDay(snapshot, locked.id)).toEqual({
      ok: false,
      issues: { day: "has-orders" },
    });
    expect(
      updateMenuDay(snapshot, locked.id, input({ serviceDate: locked.serviceDate }), now),
    ).toEqual({
      ok: false,
      issues: { day: "has-orders" },
    });
  });

  it("archives a removed day's reminders instead of deleting them", () => {
    const snapshot = cedarMenu(now);
    const scheduled = scheduleMenuDay(snapshot, input(), now, "day-cedar");
    if (!scheduled.ok) {
      throw new Error("schedule");
    }
    const reminder: Reminder = {
      id: "rem-cedar",
      householdId: "hh-brindle",
      menuDayId: "day-cedar",
      channel: "email",
      createdAt: now.toISOString(),
      body: "Mock reminder for Friday lunch.",
      status: "mock-sent",
    };
    const withReminder = {
      ...scheduled.snapshot,
      reminders: [...scheduled.snapshot.reminders, reminder],
    };
    const removed = removeMenuDay(withReminder, "day-cedar");
    expect(removed.ok).toBe(true);
    if (!removed.ok) {
      return;
    }
    expect(removed.snapshot.menuDays.some((day) => day.id === "day-cedar")).toBe(false);
    expect(removed.snapshot.reminders).toEqual([
      { ...reminder, id: "rem-cedar-superseded-1", archived: true },
    ]);
  });

  it("reports a past lunch date, not a cutoff, when lunch has already started today", () => {
    const menu = cedarMenu(now);
    const afterLunch = dateAtZone(2026, 11, 20, 14, 0);
    const result = scheduleMenuDay(
      menu,
      input({ serviceDate: "2026-11-20", cutoffDate: "2026-11-20", cutoffTime: "09:00" }),
      afterLunch,
      "day-passed",
    );
    expect(result).toEqual({ ok: false, issues: { serviceDate: "past" } });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.cutoff).toBeUndefined();
    }
  });

  it("allows a lunch today when the cutoff is still before noon", () => {
    const menu = cedarMenu(now);
    const morning = dateAtZone(2026, 11, 20, 8, 0);
    const scheduled = scheduleMenuDay(
      menu,
      input({ serviceDate: "2026-11-20", cutoffDate: "2026-11-20", cutoffTime: "11:00" }),
      morning,
      "day-today",
    );
    expect(scheduled.ok).toBe(true);

    const afternoon = dateAtZone(2026, 11, 20, 13, 0);
    expect(
      scheduleMenuDay(
        menu,
        input({ serviceDate: "2026-11-20", cutoffDate: "2026-11-20", cutoffTime: "11:00" }),
        afternoon,
        "day-late",
      ),
    ).toEqual({ ok: false, issues: { serviceDate: "past" } });
  });
});
