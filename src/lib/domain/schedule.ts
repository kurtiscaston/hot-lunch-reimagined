import {
  parseCalendarDate,
  serviceWeekday,
  vancouverWallClock,
  zonedDate,
  type WallClock,
} from "@/lib/domain/time-zone";
import type { LunchSnapshot, MenuDay } from "@/lib/domain/types";

/**
 * Volunteer scheduling for one lunch day.
 *
 * Lunch is 12:00 America/Vancouver on the service date. The cutoff is a
 * wall-clock date and time in that zone, and it has to fall before lunch
 * and after the current instant. A spring-forward gap is rejected. When
 * clocks fall back, the earlier instant is kept.
 *
 * A service date already used by a non-archived day is rejected. Archived
 * days from a previous school year do not block the date.
 * A day with any order, including an archived order, cannot be edited or
 * removed. Mock reminders for that day are archived, not deleted, with a
 * successful edit or removal. They stay in the Outbox history, and an
 * archived reminder does not block a new one for the same day.
 */

/** Lunch service, America/Vancouver, on the service date. */
export const LUNCH_SERVICE_HOUR = 12;
export const LUNCH_SERVICE_MINUTE = 0;

export interface ScheduleInput {
  serviceDate: string;
  vendorId: string;
  itemIds: readonly string[];
  cutoffDate: string;
  cutoffTime: string;
}

export type ServiceDateIssue = "invalid" | "past" | "duplicate";
export type CutoffIssue = "invalid" | "gap" | "after-lunch" | "passed";
export type MealSelectionIssue = "required" | "unknown";
export type DayIssue = "unknown" | "archived" | "has-orders";

export interface ScheduleIssues {
  serviceDate?: ServiceDateIssue;
  vendor?: "required";
  meals?: MealSelectionIssue;
  cutoff?: CutoffIssue;
  day?: DayIssue;
}

export type ScheduleResult =
  | { ok: true; snapshot: LunchSnapshot; day: MenuDay }
  | { ok: false; issues: ScheduleIssues };

export type RemoveDayResult =
  | { ok: true; snapshot: LunchSnapshot }
  | { ok: false; issues: Pick<ScheduleIssues, "day"> };

const CLOCK = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/;

export function serviceDateMessage(issue: ServiceDateIssue): string {
  switch (issue) {
    case "invalid":
      return "Enter a lunch date.";
    case "past":
      return "The lunch date has to be in the future. Lunch is at 12:00 PM Pacific.";
    case "duplicate":
      return "That lunch date is already scheduled.";
  }
}

export function cutoffMessage(issue: CutoffIssue): string {
  switch (issue) {
    case "invalid":
      return "Enter a cutoff date and time.";
    case "gap":
      return "That time does not exist in America/Vancouver. Clocks spring forward and skip this hour.";
    case "after-lunch":
      return "The cutoff has to be before lunch at 12:00 PM Pacific on the lunch date.";
    case "passed":
      return "The cutoff has to be in the future.";
  }
}

export function mealsMessage(issue: MealSelectionIssue): string {
  switch (issue) {
    case "required":
      return "Choose at least one meal from this vendor.";
    case "unknown":
      return "Choose meals that belong to the selected vendor.";
  }
}

export function vendorChoiceMessage(): string {
  return "Choose a vendor.";
}

export function dayMessage(issue: DayIssue): string {
  switch (issue) {
    case "unknown":
      return "That lunch day is not on the schedule.";
    case "archived":
      return "Archived lunch days stay on file and cannot be changed.";
    case "has-orders":
      return "This day already has orders, so it cannot be changed or removed.";
  }
}

function hasIssues(issues: ScheduleIssues): boolean {
  return Object.values(issues).some((issue) => issue !== undefined);
}

function assertFreshId(ids: readonly string[], id: string): void {
  if (id.trim() === "" || ids.includes(id)) {
    throw new Error("Expected a new id");
  }
}

function parseClock(value: string): { hour: number; minute: number } | null {
  const match = CLOCK.exec(value.trim());
  if (!match) {
    return null;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = match[3] === undefined ? 0 : Number(match[3]);
  if (hour > 23 || minute > 59 || second !== 0) {
    return null;
  }
  return { hour, minute };
}

/** Cutoff wall clock interpreted in America/Vancouver. */
export function interpretCutoff(date: string, time: string): WallClock {
  const parts = parseCalendarDate(date.trim());
  const clock = parseClock(time);
  if (!parts || !clock) {
    return { ok: false, reason: "invalid" };
  }
  return vancouverWallClock(parts.year, parts.month, parts.day, clock.hour, clock.minute);
}

function lunchInstant(serviceDate: string): Date | null {
  const parts = parseCalendarDate(serviceDate);
  if (!parts) {
    return null;
  }
  const wall = vancouverWallClock(
    parts.year,
    parts.month,
    parts.day,
    LUNCH_SERVICE_HOUR,
    LUNCH_SERVICE_MINUTE,
  );
  return wall.ok ? wall.instant : null;
}

function orderedItemIds(
  snapshot: LunchSnapshot,
  vendorId: string,
  itemIds: readonly string[],
): string[] {
  const selected = new Set(itemIds);
  return snapshot.menuItems
    .filter((item) => item.vendorId === vendorId && selected.has(item.id))
    .map((item) => item.id);
}

interface AcceptedSchedule {
  ok: true;
  cutoff: Date;
  itemIds: string[];
  label: string;
  serviceDate: string;
  vendorId: string;
}

function review(
  snapshot: LunchSnapshot,
  input: ScheduleInput,
  now: Date,
  ignoreDayId?: string,
): AcceptedSchedule | { ok: false; issues: ScheduleIssues } {
  const issues: ScheduleIssues = {};
  const serviceDate = input.serviceDate.trim();
  const parsedDate = parseCalendarDate(serviceDate);
  const lunch = parsedDate ? lunchInstant(serviceDate) : null;
  if (!parsedDate) {
    issues.serviceDate = "invalid";
  } else if (serviceDate < zonedDate(now) || (lunch !== null && lunch.getTime() <= now.getTime())) {
    issues.serviceDate = "past";
  } else if (
    snapshot.menuDays.some(
      (day) => !day.archived && day.serviceDate === serviceDate && day.id !== ignoreDayId,
    )
  ) {
    issues.serviceDate = "duplicate";
  }

  const vendor = snapshot.vendors.find((entry) => entry.id === input.vendorId);
  if (!vendor) {
    issues.vendor = "required";
  }

  const cutoff = interpretCutoff(input.cutoffDate, input.cutoffTime);
  if (!cutoff.ok) {
    issues.cutoff = cutoff.reason === "gap" ? "gap" : "invalid";
  } else if (!lunch) {
    issues.serviceDate ??= "invalid";
  } else if (issues.serviceDate === "past") {
    // The date is the problem. No cutoff can fix a lunch that has already passed.
  } else if (cutoff.instant.getTime() >= lunch.getTime()) {
    issues.cutoff = "after-lunch";
  } else if (cutoff.instant.getTime() <= now.getTime()) {
    issues.cutoff = "passed";
  }

  if (input.itemIds.length === 0) {
    issues.meals = "required";
  } else if (vendor) {
    const allowed = new Set(
      snapshot.menuItems.filter((item) => item.vendorId === vendor.id).map((item) => item.id),
    );
    const unique = new Set(input.itemIds);
    if (unique.size !== input.itemIds.length || input.itemIds.some((id) => !allowed.has(id))) {
      issues.meals = "unknown";
    }
  }

  if (hasIssues(issues) || !cutoff.ok || !vendor || !parsedDate) {
    return { ok: false, issues };
  }

  return {
    ok: true,
    cutoff: cutoff.instant,
    itemIds: orderedItemIds(snapshot, vendor.id, input.itemIds),
    label: `${serviceWeekday(serviceDate)} lunch`,
    serviceDate,
    vendorId: vendor.id,
  };
}

function dayHasOrders(snapshot: LunchSnapshot, dayId: string): boolean {
  return snapshot.orders.some((order) => order.menuDayId === dayId);
}

/**
 * Archives the day's non-archived reminders so the Outbox keeps their history.
 * Each gets a fresh id, so a reminder re-queued later for the same day
 * (same household, day, and channel) does not clash with it.
 */
function archiveReminders(snapshot: LunchSnapshot, dayId: string): LunchSnapshot["reminders"] {
  const taken = new Set(snapshot.reminders.map((reminder) => reminder.id));
  return snapshot.reminders.map((reminder) => {
    if (reminder.menuDayId !== dayId || reminder.archived) {
      return reminder;
    }
    let suffix = 1;
    while (taken.has(`${reminder.id}-superseded-${suffix}`)) {
      suffix += 1;
    }
    const id = `${reminder.id}-superseded-${suffix}`;
    taken.add(id);
    return { ...reminder, id, archived: true };
  });
}

function guardDay(
  snapshot: LunchSnapshot,
  dayId: string,
): { ok: true; day: MenuDay } | { ok: false; issues: ScheduleIssues } {
  const day = snapshot.menuDays.find((entry) => entry.id === dayId);
  if (!day) {
    return { ok: false, issues: { day: "unknown" } };
  }
  if (day.archived) {
    return { ok: false, issues: { day: "archived" } };
  }
  if (dayHasOrders(snapshot, dayId)) {
    return { ok: false, issues: { day: "has-orders" } };
  }
  return { ok: true, day };
}

export function scheduleMenuDay(
  snapshot: LunchSnapshot,
  input: ScheduleInput,
  now: Date,
  dayId: string,
): ScheduleResult {
  assertFreshId(
    snapshot.menuDays.map((day) => day.id),
    dayId,
  );
  const reviewed = review(snapshot, input, now);
  if (!reviewed.ok) {
    return reviewed;
  }
  const day: MenuDay = {
    id: dayId,
    label: reviewed.label,
    serviceDate: reviewed.serviceDate,
    cutoffAt: reviewed.cutoff.toISOString(),
    vendorId: reviewed.vendorId,
    itemIds: reviewed.itemIds,
  };
  return { ok: true, day, snapshot: { ...snapshot, menuDays: [...snapshot.menuDays, day] } };
}

export function updateMenuDay(
  snapshot: LunchSnapshot,
  dayId: string,
  input: ScheduleInput,
  now: Date,
): ScheduleResult {
  const guard = guardDay(snapshot, dayId);
  if (!guard.ok) {
    return guard;
  }
  const reviewed = review(snapshot, input, now, dayId);
  if (!reviewed.ok) {
    return reviewed;
  }
  const day: MenuDay = {
    ...guard.day,
    label: reviewed.label,
    serviceDate: reviewed.serviceDate,
    cutoffAt: reviewed.cutoff.toISOString(),
    vendorId: reviewed.vendorId,
    itemIds: reviewed.itemIds,
  };
  const unchanged =
    day.label === guard.day.label &&
    day.serviceDate === guard.day.serviceDate &&
    day.cutoffAt === guard.day.cutoffAt &&
    day.vendorId === guard.day.vendorId &&
    day.itemIds.join("\0") === guard.day.itemIds.join("\0");
  if (unchanged) {
    return { ok: true, day: guard.day, snapshot };
  }
  return {
    ok: true,
    day,
    snapshot: {
      ...snapshot,
      reminders: archiveReminders(snapshot, dayId),
      menuDays: snapshot.menuDays.map((entry) => (entry.id === dayId ? day : entry)),
    },
  };
}

export function removeMenuDay(snapshot: LunchSnapshot, dayId: string): RemoveDayResult {
  const guard = guardDay(snapshot, dayId);
  if (!guard.ok) {
    return guard;
  }
  return {
    ok: true,
    snapshot: {
      ...snapshot,
      reminders: archiveReminders(snapshot, dayId),
      menuDays: snapshot.menuDays.filter((day) => day.id !== dayId),
    },
  };
}
