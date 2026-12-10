"use client";

import Link from "next/link";
import { Check } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { useDemo } from "@/components/demo-provider";
import { btnPhone, btnPrimary, btnSecondary } from "@/components/ui-classes";
import {
  MAX_MENU_NAME_LENGTH,
  mealNameMessage,
  normalizeMenuName,
  PRICE_MESSAGE,
  vendorNameMessage,
  type CatalogNameIssue,
} from "@/lib/domain/catalog";
import { formatCentsInput, parsePriceCents } from "@/lib/domain/price";
import {
  cutoffMessage,
  dayMessage,
  interpretCutoff,
  mealsMessage,
  serviceDateMessage,
  vendorChoiceMessage,
  type ScheduleInput,
  type ScheduleIssues,
} from "@/lib/domain/schedule";
import { formatCutoff, formatPrice, formatServiceDate, vancouverClockFields, zonedDate } from "@/lib/domain/time-zone";
import type { LunchSnapshot, MenuDay, MenuItem, Vendor } from "@/lib/domain/types";
import { readClock, subscribeClock } from "@/lib/clock";
import { cn } from "@/lib/utils";

const STALE_MESSAGE = "The demo day changed. Reload the page and try again.";

const controlClass =
  "h-11 w-full rounded-xl border border-line-strong bg-white px-3 text-base text-ink forced-colors:border-[CanvasText]";

type ScheduleValues = {
  serviceDate: string;
  vendorId: string;
  itemIds: string[];
  cutoffDate: string;
  cutoffTime: string;
};

const EMPTY_SCHEDULE: ScheduleValues = {
  serviceDate: "",
  vendorId: "",
  itemIds: [],
  cutoffDate: "",
  cutoffTime: "09:00",
};

function localNameIssue(name: string): CatalogNameIssue | undefined {
  const normalized = normalizeMenuName(name);
  if (normalized.length === 0) {
    return "required";
  }
  if ([...normalized].length > MAX_MENU_NAME_LENGTH) {
    return "too-long";
  }
  return undefined;
}

function isStale(result: { ok: boolean }): result is { ok: false; reason: "stale" } {
  return !result.ok && "reason" in result && result.reason === "stale";
}

function focusElement(id: string) {
  document.getElementById(id)?.focus();
}

export function MenuAdmin() {
  const demo = useDemo();
  const [status, setStatus] = useState("");
  const [statusTick, setStatusTick] = useState(0);
  const [stale, setStale] = useState("");
  const statusRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (status) {
      statusRef.current?.focus();
    }
  }, [status, statusTick]);

  if (!demo) {
    return <p role="status">Loading demo data…</p>;
  }

  const onStale = () => {
    setStale(STALE_MESSAGE);
    setStatus("");
  };
  const onStatus = (message: string) => {
    setStale("");
    setStatus(message);
    setStatusTick((tick) => tick + 1);
  };

  return (
    <div className="flex flex-col gap-8">
      <div>
        <Link
          className="inline-flex h-11 items-center font-semibold text-brand-ink"
          href="/admin"
        >
          Volunteer workspace
        </Link>
        <h1 className="mt-3 text-[30px] leading-none font-extrabold tracking-tight md:text-[40px]">
          Menu and schedule
        </h1>
        <p className="mt-3 max-w-2xl text-lg text-ink-2">
          Add a vendor, edit its meals, and put a lunch day on the parent order page.
        </p>
        <p className="mt-2 max-w-2xl text-base text-ink-2">
          Changing a price applies to orders placed after the change. Orders already placed keep
          the price from when they were placed.
        </p>
      </div>
      {stale ? (
        <p className="font-semibold text-brand-ink" role="alert">
          {stale}
        </p>
      ) : null}
      {status ? (
        <p
          className="rounded-[14px] bg-ok-bg px-4 py-3 font-semibold text-ok focus:shadow-[0_0_0_3px_rgba(194,65,12,0.35)]"
          ref={statusRef}
          role="status"
          tabIndex={-1}
        >
          {status}
        </p>
      ) : null}
      <VendorSection demo={demo} onStale={onStale} onStatus={onStatus} snapshot={demo.state.snapshot} />
      <ScheduleSection demo={demo} onStale={onStale} onStatus={onStatus} snapshot={demo.state.snapshot} />
      <DayList demo={demo} onStale={onStale} onStatus={onStatus} snapshot={demo.state.snapshot} />
    </div>
  );
}

function VendorSection({
  demo,
  snapshot,
  onStatus,
  onStale,
}: {
  demo: NonNullable<ReturnType<typeof useDemo>>;
  snapshot: LunchSnapshot;
  onStatus: (message: string) => void;
  onStale: () => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const vendors = [...snapshot.vendors].sort((left, right) =>
    left.name.localeCompare(right.name, "en-CA"),
  );

  return (
    <section aria-labelledby="vendors-heading" className="flex flex-col gap-4">
      <h2 className="text-xl font-bold" id="vendors-heading">
        Vendors
      </h2>
      <form
        aria-label="Add a vendor"
        className="flex flex-col gap-4 rounded-[20px] border border-line bg-white p-6"
        onSubmit={(event) => {
          event.preventDefault();
          const issue = localNameIssue(name);
          if (issue) {
            setError(vendorNameMessage(issue));
            focusElement("vendor-name");
            return;
          }
          const result = demo.addVendor(name);
          if (!result.ok) {
            if (isStale(result)) {
              onStale();
              return;
            }
            setError(result.name ? vendorNameMessage(result.name) : "That vendor could not be added.");
            focusElement("vendor-name");
            return;
          }
          setName("");
          setError("");
          onStatus(`Added ${result.vendor.name}.`);
        }}
      >
        <TextField
          autoComplete="off"
          error={error}
          hint="Parents see this name on the order page."
          id="vendor-name"
          label="Vendor name"
          onChange={(value) => {
            setName(value);
            setError("");
          }}
          value={name}
        />
        <button className={`${btnPrimary} ${btnPhone} self-start`} type="submit">
          Add vendor
        </button>
      </form>
      {vendors.map((vendor) => (
        <VendorCard
          demo={demo}
          key={vendor.id}
          meals={snapshot.menuItems.filter((item) => item.vendorId === vendor.id)}
          onStale={onStale}
          onStatus={onStatus}
          vendor={vendor}
        />
      ))}
    </section>
  );
}

function VendorCard({
  vendor,
  meals,
  demo,
  onStatus,
  onStale,
}: {
  vendor: Vendor;
  meals: MenuItem[];
  demo: NonNullable<ReturnType<typeof useDemo>>;
  onStatus: (message: string) => void;
  onStale: () => void;
}) {
  const [editingName, setEditingName] = useState(false);
  const [name, setName] = useState(vendor.name);
  const [nameError, setNameError] = useState("");
  const [mealName, setMealName] = useState("");
  const [mealPrice, setMealPrice] = useState("");
  const [mealNameError, setMealNameError] = useState("");
  const [mealPriceError, setMealPriceError] = useState("");
  const [editingMealId, setEditingMealId] = useState<string | null>(null);
  const headingId = `vendor-${vendor.id}-heading`;

  return (
    <article
      aria-labelledby={headingId}
      className="flex flex-col gap-4 rounded-[20px] border border-line bg-white p-6"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-lg font-bold" id={headingId}>
            {vendor.name}
          </h3>
          <p className="text-sm text-ink-2">
            {meals.length === 1 ? "1 meal" : `${meals.length} meals`}
          </p>
        </div>
        {editingName ? null : (
          <button
            className={`${btnSecondary} min-h-11`}
            onClick={() => {
              setName(vendor.name);
              setNameError("");
              setEditingName(true);
            }}
            type="button"
          >
            Edit {vendor.name} name
          </button>
        )}
      </div>
      {editingName ? (
        <form
          aria-label={`Edit ${vendor.name} name`}
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const issue = localNameIssue(name);
            if (issue) {
              setNameError(vendorNameMessage(issue));
              focusElement(`vendor-name-${vendor.id}`);
              return;
            }
            const result = demo.renameVendor(vendor.id, name);
            if (!result.ok) {
              if (isStale(result)) {
                onStale();
                return;
              }
              setNameError(
                result.name ? vendorNameMessage(result.name) : "That vendor could not be renamed.",
              );
              focusElement(`vendor-name-${vendor.id}`);
              return;
            }
            setEditingName(false);
            onStatus(`Renamed the vendor to ${result.vendor.name}.`);
          }}
        >
          <TextField
            autoComplete="off"
            error={nameError}
            id={`vendor-name-${vendor.id}`}
            label="Vendor name"
            onChange={(value) => {
              setName(value);
              setNameError("");
            }}
            value={name}
          />
          <div className="flex flex-col gap-2 sm:flex-row">
            <button className={`${btnPrimary} min-h-11`} type="submit">
              Save {vendor.name} name
            </button>
            <button
              className={`${btnSecondary} min-h-11`}
              onClick={() => setEditingName(false)}
              type="button"
            >
              Cancel
            </button>
          </div>
        </form>
      ) : null}
      {meals.length === 0 ? <p>No meals yet.</p> : null}
      <ul className="flex flex-col gap-3">
        {meals.map((meal) => (
          <li key={meal.id}>
            {editingMealId === meal.id ? (
              <MealEditor
                demo={demo}
                meal={meal}
                onClose={() => setEditingMealId(null)}
                onStale={onStale}
                onStatus={onStatus}
              />
            ) : (
              <div className="flex flex-col gap-3 rounded-[14px] border border-line bg-fill-2 px-4 py-3 sm:flex-row sm:items-center">
                <p className="min-w-0 flex-1">
                  <span className="font-semibold">{meal.name}</span>
                  <span className="text-ink-2"> · {formatPrice(meal.priceCents)}</span>
                </p>
                <button
                  className={`${btnSecondary} min-h-11`}
                  onClick={() => setEditingMealId(meal.id)}
                  type="button"
                >
                  Edit {meal.name}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <form
        aria-label={`Add a meal for ${vendor.name}`}
        className="flex flex-col gap-4 border-t border-line pt-4"
        onSubmit={(event) => {
          event.preventDefault();
          const nameIssue = localNameIssue(mealName);
          const parsed = parsePriceCents(mealPrice);
          const nextNameError = nameIssue ? mealNameMessage(nameIssue) : "";
          const nextPriceError = parsed.ok ? "" : PRICE_MESSAGE;
          setMealNameError(nextNameError);
          setMealPriceError(nextPriceError);
          if (nextNameError) {
            focusElement(`meal-name-${vendor.id}`);
            return;
          }
          if (!parsed.ok) {
            focusElement(`meal-price-${vendor.id}`);
            return;
          }
          const result = demo.addMeal({
            vendorId: vendor.id,
            name: mealName,
            priceCents: parsed.cents,
          });
          if (!result.ok) {
            if (isStale(result)) {
              onStale();
              return;
            }
            if (result.name) {
              setMealNameError(mealNameMessage(result.name));
              focusElement(`meal-name-${vendor.id}`);
            }
            if (result.price) {
              setMealPriceError(PRICE_MESSAGE);
              if (!result.name) {
                focusElement(`meal-price-${vendor.id}`);
              }
            }
            return;
          }
          setMealName("");
          setMealPrice("");
          onStatus(`Added ${result.item.name} at ${formatPrice(result.item.priceCents)}.`);
        }}
      >
        <div className="grid gap-4 md:grid-cols-2">
          <TextField
            autoComplete="off"
            error={mealNameError}
            id={`meal-name-${vendor.id}`}
            label="Meal name"
            onChange={(value) => {
              setMealName(value);
              setMealNameError("");
            }}
            value={mealName}
          />
          <TextField
            autoComplete="off"
            error={mealPriceError}
            hint="Dollars and cents, such as 7.50."
            id={`meal-price-${vendor.id}`}
            inputMode="decimal"
            label="Price"
            onChange={(value) => {
              setMealPrice(value);
              setMealPriceError("");
            }}
            value={mealPrice}
          />
        </div>
        <button className={`${btnPrimary} ${btnPhone} self-start`} type="submit">
          Add meal to {vendor.name}
        </button>
      </form>
    </article>
  );
}

function MealEditor({
  meal,
  demo,
  onClose,
  onStatus,
  onStale,
}: {
  meal: MenuItem;
  demo: NonNullable<ReturnType<typeof useDemo>>;
  onClose: () => void;
  onStatus: (message: string) => void;
  onStale: () => void;
}) {
  const [name, setName] = useState(meal.name);
  const [price, setPrice] = useState(formatCentsInput(meal.priceCents));
  const [nameError, setNameError] = useState("");
  const [priceError, setPriceError] = useState("");

  return (
    <form
      aria-label={`Edit ${meal.name}`}
      className="flex flex-col gap-4 rounded-[14px] border border-line-strong bg-white p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const nameIssue = localNameIssue(name);
        const parsed = parsePriceCents(price);
        const nextNameError = nameIssue ? mealNameMessage(nameIssue) : "";
        const nextPriceError = parsed.ok ? "" : PRICE_MESSAGE;
        setNameError(nextNameError);
        setPriceError(nextPriceError);
        if (nextNameError) {
          focusElement(`edit-meal-name-${meal.id}`);
          return;
        }
        if (!parsed.ok) {
          focusElement(`edit-meal-price-${meal.id}`);
          return;
        }
        const result = demo.editMeal({ itemId: meal.id, name, priceCents: parsed.cents });
        if (!result.ok) {
          if (isStale(result)) {
            onStale();
            return;
          }
          if (result.name) {
            setNameError(mealNameMessage(result.name));
            focusElement(`edit-meal-name-${meal.id}`);
          }
          if (result.price) {
            setPriceError(PRICE_MESSAGE);
          }
          return;
        }
        onClose();
        onStatus(
          `Saved ${result.item.name} at ${formatPrice(result.item.priceCents)}. Orders already placed keep their original price.`,
        );
      }}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <TextField
          autoComplete="off"
          error={nameError}
          id={`edit-meal-name-${meal.id}`}
          label="Meal name"
          onChange={(value) => {
            setName(value);
            setNameError("");
          }}
          value={name}
        />
        <TextField
          autoComplete="off"
          error={priceError}
          hint="New orders use this price. Placed orders do not change."
          id={`edit-meal-price-${meal.id}`}
          inputMode="decimal"
          label="Price"
          onChange={(value) => {
            setPrice(value);
            setPriceError("");
          }}
          value={price}
        />
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <button className={`${btnPrimary} min-h-11`} type="submit">
          Save {meal.name}
        </button>
        <button className={`${btnSecondary} min-h-11`} onClick={onClose} type="button">
          Cancel
        </button>
      </div>
    </form>
  );
}

function ScheduleSection({
  demo,
  snapshot,
  onStatus,
  onStale,
}: {
  demo: NonNullable<ReturnType<typeof useDemo>>;
  snapshot: LunchSnapshot;
  onStatus: (message: string) => void;
  onStale: () => void;
}) {
  const [values, setValues] = useState<ScheduleValues>(EMPTY_SCHEDULE);
  const [issues, setIssues] = useState<ScheduleIssues>({});

  return (
    <section aria-labelledby="schedule-heading" className="flex flex-col gap-4">
      <div>
        <h2 className="text-xl font-bold" id="schedule-heading">
          Schedule a lunch
        </h2>
        <p className="mt-2 max-w-2xl text-base text-ink-2">
          The lunch date and the cutoff are America/Vancouver, including daylight saving. Lunch is
          12:00 PM Pacific on the lunch date, and ordering has to close before that.
        </p>
      </div>
      <ScheduleForm
        idPrefix="schedule"
        issues={issues}
        meals={snapshot.menuItems}
        onCancel={null}
        onSubmit={(input) => {
          const result = demo.scheduleDay(input);
          if (!result.ok) {
            if (isStale(result)) {
              onStale();
              return;
            }
            setIssues(result.issues);
            focusScheduleIssue("schedule", result.issues);
            return;
          }
          setValues(EMPTY_SCHEDULE);
          setIssues({});
          onStatus(
            `Scheduled ${result.day.label} for ${formatServiceDate(result.day.serviceDate)}.`,
          );
        }}
        setIssues={setIssues}
        setValues={setValues}
        submitLabel="Schedule lunch"
        values={values}
        vendors={snapshot.vendors}
      />
    </section>
  );
}

function DayList({
  demo,
  snapshot,
  onStatus,
  onStale,
}: {
  demo: NonNullable<ReturnType<typeof useDemo>>;
  snapshot: LunchSnapshot;
  onStatus: (message: string) => void;
  onStale: () => void;
}) {
  const nowMs = useSyncExternalStore(subscribeClock, readClock, () => 0);
  const today = nowMs === 0 ? null : zonedDate(new Date(nowMs));
  const days = snapshot.menuDays
    .filter((day) => !day.archived)
    .sort(
      (left, right) =>
        left.serviceDate.localeCompare(right.serviceDate) || left.id.localeCompare(right.id),
    );

  return (
    <section aria-labelledby="days-heading" className="flex flex-col gap-4">
      <h2 className="text-xl font-bold" id="days-heading">
        Scheduled days
      </h2>
      {days.length === 0 ? <p>No lunch days are scheduled.</p> : null}
      {days.map((day) => (
        <DayCard
          day={day}
          demo={demo}
          key={day.id}
          meals={snapshot.menuItems}
          onStale={onStale}
          onStatus={onStatus}
          cutoffPassed={nowMs !== 0 && Date.parse(day.cutoffAt) <= nowMs}
          orderCount={snapshot.orders.filter((order) => order.menuDayId === day.id).length}
          past={today !== null && day.serviceDate < today}
          snapshot={snapshot}
          vendorName={snapshot.vendors.find((vendor) => vendor.id === day.vendorId)?.name ?? "Vendor"}
        />
      ))}
    </section>
  );
}

function DayCard({
  day,
  vendorName,
  meals,
  orderCount,
  past,
  cutoffPassed,
  snapshot,
  demo,
  onStatus,
  onStale,
}: {
  day: MenuDay;
  vendorName: string;
  meals: MenuItem[];
  orderCount: number;
  past: boolean;
  cutoffPassed: boolean;
  snapshot: LunchSnapshot;
  demo: NonNullable<ReturnType<typeof useDemo>>;
  onStatus: (message: string) => void;
  onStale: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [issues, setIssues] = useState<ScheduleIssues>({});
  const [dayError, setDayError] = useState("");
  const clock = vancouverClockFields(new Date(day.cutoffAt));
  const [values, setValues] = useState<ScheduleValues>({
    serviceDate: day.serviceDate,
    vendorId: day.vendorId,
    itemIds: [...day.itemIds],
    cutoffDate: clock.date,
    cutoffTime: clock.time,
  });
  const mealNames = day.itemIds.flatMap((itemId) => {
    const meal = meals.find((item) => item.id === itemId);
    return meal ? [meal.name] : [];
  });
  const locked = orderCount > 0;
  const closed = past || cutoffPassed;
  const headingId = `day-${day.id}-heading`;

  return (
    <article
      aria-labelledby={headingId}
      className="flex flex-col gap-4 rounded-[20px] border border-line bg-white p-6"
    >
      <div>
        <h3 className="text-lg font-bold" id={headingId}>
          {day.label}
          <span className="font-semibold text-ink-2"> · {formatServiceDate(day.serviceDate)}</span>
        </h3>
        <p className="mt-1 text-ink-2">
          {vendorName}. Cutoff {formatCutoff(day.cutoffAt)}.
        </p>
        <p className="mt-1 text-ink-2">
          {mealNames.length > 0 ? mealNames.join(", ") : "No meals listed."}
        </p>
      </div>
      {locked ? (
        <p>
          {orderCount === 1 ? "1 order is" : `${orderCount} orders are`} already placed, so this
          day stays on the schedule.
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {closed ? (
            <p>
              {past ? "This lunch date has passed." : "Ordering for this day has closed."}
            </p>
          ) : null}
          <div className="flex flex-col gap-2 sm:flex-row">
          {closed ? null : (
            <button
              className={`${btnSecondary} min-h-11`}
              onClick={() => {
                const nextClock = vancouverClockFields(new Date(day.cutoffAt));
                setValues({
                  serviceDate: day.serviceDate,
                  vendorId: day.vendorId,
                  itemIds: [...day.itemIds],
                  cutoffDate: nextClock.date,
                  cutoffTime: nextClock.time,
                });
                setIssues({});
                setDayError("");
                setConfirming(false);
                setEditing(true);
              }}
              type="button"
            >
              Edit {day.label}
            </button>
          )}
          {confirming ? (
            <>
              <button
                className={`${btnPrimary} min-h-11`}
                onClick={() => {
                  const result = demo.removeDay(day.id);
                  if (!result.ok) {
                    if (isStale(result)) {
                      onStale();
                      return;
                    }
                    setDayError(result.issues.day ? dayMessage(result.issues.day) : "That day could not be removed.");
                    return;
                  }
                  setConfirming(false);
                  setDayError("");
                  onStatus(`Removed ${day.label} for ${formatServiceDate(day.serviceDate)}.`);
                }}
                type="button"
              >
                Confirm remove {day.label}
              </button>
              <button
                className={`${btnSecondary} min-h-11`}
                onClick={() => {
                  setConfirming(false);
                  setDayError("");
                }}
                type="button"
              >
                Keep {day.label}
              </button>
            </>
          ) : (
            <button
              className={`${btnSecondary} min-h-11`}
              onClick={() => {
                setEditing(false);
                setDayError("");
                setConfirming(true);
              }}
              type="button"
            >
              Remove {day.label}
            </button>
          )}
          </div>
        </div>
      )}
      {dayError ? (
        <p className="text-sm font-semibold text-brand-ink" role="alert">
          {dayError}
        </p>
      ) : null}
      {editing && !locked && !closed ? (
        <ScheduleForm
          idPrefix={`edit-${day.id}`}
          issues={issues}
          meals={snapshot.menuItems}
          onCancel={() => {
            setEditing(false);
            setDayError("");
          }}
          onSubmit={(input) => {
            const result = demo.updateDay(day.id, input);
            if (!result.ok) {
              if (isStale(result)) {
                onStale();
                return;
              }
              setIssues(result.issues);
              if (result.issues.day) {
                setDayError(dayMessage(result.issues.day));
              }
              focusScheduleIssue(`edit-${day.id}`, result.issues);
              return;
            }
            setDayError("");
            setEditing(false);
            onStatus(`Updated ${result.day.label} for ${formatServiceDate(result.day.serviceDate)}.`);
          }}
          setIssues={setIssues}
          setValues={setValues}
          submitLabel={`Save ${day.label}`}
          values={values}
          vendors={snapshot.vendors}
        />
      ) : null}
    </article>
  );
}

function ScheduleForm({
  idPrefix,
  values,
  setValues,
  issues,
  setIssues,
  vendors,
  meals,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  idPrefix: string;
  values: ScheduleValues;
  setValues: (values: ScheduleValues) => void;
  issues: ScheduleIssues;
  setIssues: (issues: ScheduleIssues) => void;
  vendors: Vendor[];
  meals: MenuItem[];
  submitLabel: string;
  onSubmit: (input: ScheduleInput) => void;
  onCancel: (() => void) | null;
}) {
  const vendorMeals = meals.filter((meal) => meal.vendorId === values.vendorId);
  const preview = interpretCutoff(values.cutoffDate, values.cutoffTime);
  const sortedVendors = [...vendors].sort((left, right) =>
    left.name.localeCompare(right.name, "en-CA"),
  );
  const dateError = issues.serviceDate ? serviceDateMessage(issues.serviceDate) : "";
  const vendorError = issues.vendor ? vendorChoiceMessage() : "";
  const mealError = issues.meals ? mealsMessage(issues.meals) : "";
  const cutoffError = issues.cutoff ? cutoffMessage(issues.cutoff) : "";

  return (
    <form
      aria-label={submitLabel}
      className="flex flex-col gap-4 rounded-[20px] border border-line bg-white p-6"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(values);
      }}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <TextField
          error={dateError}
          hint="The day the meal is served."
          id={`${idPrefix}-date`}
          label="Lunch date"
          onChange={(serviceDate) => {
            setValues({ ...values, serviceDate });
            setIssues({ ...issues, serviceDate: undefined });
          }}
          type="date"
          value={values.serviceDate}
        />
        <SelectField
          error={vendorError}
          id={`${idPrefix}-vendor`}
          label="Vendor"
          onChange={(vendorId) => {
            setValues({ ...values, vendorId, itemIds: [] });
            setIssues({ ...issues, vendor: undefined, meals: undefined });
          }}
          value={values.vendorId}
        >
          <option value="">Choose a vendor</option>
          {sortedVendors.map((vendor) => (
            <option key={vendor.id} value={vendor.id}>
              {vendor.name}
            </option>
          ))}
        </SelectField>
      </div>
      <fieldset
        aria-describedby={mealError ? `${idPrefix}-meals-error` : undefined}
        aria-invalid={mealError ? true : undefined}
        className="flex flex-col gap-3 border-0 p-0"
        id={`${idPrefix}-meals`}
      >
        <legend className="mb-1 text-sm font-semibold">Meals on this day</legend>
        {values.vendorId === "" ? (
          <p className="text-sm text-ink-2">Choose a vendor to see its meals.</p>
        ) : null}
        {values.vendorId !== "" && vendorMeals.length === 0 ? (
          <p>Add a meal for this vendor before scheduling the day.</p>
        ) : null}
        <div className="grid gap-2">
          {vendorMeals.map((meal) => {
            const checked = values.itemIds.includes(meal.id);
            return (
              <MealChoice
                checked={checked}
                id={`${idPrefix}-meal-${meal.id}`}
                key={meal.id}
                name={meal.name}
                onChange={(next) => {
                  const itemIds = next
                    ? [...values.itemIds, meal.id]
                    : values.itemIds.filter((id) => id !== meal.id);
                  setValues({ ...values, itemIds });
                  setIssues({ ...issues, meals: undefined });
                }}
                price={formatPrice(meal.priceCents)}
              />
            );
          })}
        </div>
        {mealError ? (
          <p className="text-sm font-semibold text-brand-ink" id={`${idPrefix}-meals-error`} role="alert">
            {mealError}
          </p>
        ) : null}
      </fieldset>
      <div className="grid gap-4 md:grid-cols-2">
        <TextField
          error={cutoffError}
          hint="Ordering locks at this Pacific time."
          id={`${idPrefix}-cutoff-date`}
          label="Cutoff date"
          onChange={(cutoffDate) => {
            setValues({ ...values, cutoffDate });
            setIssues({ ...issues, cutoff: undefined });
          }}
          type="date"
          value={values.cutoffDate}
        />
        <TextField
          describedBy={cutoffError ? `${idPrefix}-cutoff-date-error` : undefined}
          error=""
          hint={
            preview.ok
              ? `Shows as ${formatCutoff(preview.instant.toISOString())}${preview.repeated ? ", the first time that clock occurs" : ""}.`
              : idPrefix === "schedule"
                ? "America/Vancouver. The time starts at 9:00 AM and can be changed."
                : "America/Vancouver."
          }
          id={`${idPrefix}-cutoff-time`}
          invalid={Boolean(cutoffError)}
          label="Cutoff time"
          onChange={(cutoffTime) => {
            setValues({ ...values, cutoffTime });
            setIssues({ ...issues, cutoff: undefined });
          }}
          type="time"
          value={values.cutoffTime}
        />
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <button className={`${btnPrimary} ${btnPhone} sm:w-auto`} type="submit">
          {submitLabel}
        </button>
        {onCancel ? (
          <button className={`${btnSecondary} min-h-11`} onClick={onCancel} type="button">
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}

function focusScheduleIssue(idPrefix: string, issues: ScheduleIssues) {
  if (issues.serviceDate) {
    focusElement(`${idPrefix}-date`);
    return;
  }
  if (issues.vendor) {
    focusElement(`${idPrefix}-vendor`);
    return;
  }
  if (issues.meals) {
    const meal = document.querySelector(`#${idPrefix}-meals input`);
    if (meal instanceof HTMLElement) {
      meal.focus();
      return;
    }
    focusElement(`${idPrefix}-vendor`);
    return;
  }
  if (issues.cutoff) {
    focusElement(`${idPrefix}-cutoff-date`);
  }
}

function MealChoice({
  id,
  name,
  price,
  checked,
  onChange,
}: {
  id: string;
  name: string;
  price: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-[14px] border border-line-strong bg-white px-2">
      <span className="relative grid size-11 shrink-0 place-items-center">
        <input
          checked={checked}
          className="peer absolute inset-0 m-0 size-full cursor-pointer appearance-none border-0 bg-transparent"
          id={id}
          onChange={(event) => onChange(event.target.checked)}
          type="checkbox"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none grid size-5 place-items-center rounded-md border-2 border-line-strong bg-white text-transparent peer-checked:border-brand peer-checked:bg-brand peer-checked:text-white forced-colors:border-[CanvasText] peer-checked:forced-colors:border-[Highlight] peer-checked:forced-colors:bg-[Highlight] peer-checked:forced-colors:text-[HighlightText]"
        >
          <Check className="size-3.5" strokeWidth={3} />
        </span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{name}</span>
        <span className="block text-sm text-ink-2">{price}</span>
      </span>
    </label>
  );
}

function TextField({
  id,
  label,
  hint,
  error,
  value,
  onChange,
  type = "text",
  inputMode,
  autoComplete,
  invalid = false,
  describedBy: describedByProp,
}: {
  id: string;
  label: string;
  hint?: string;
  error: string;
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "date" | "time";
  inputMode?: "decimal";
  autoComplete?: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId, describedByProp].filter(Boolean).join(" ");
  const showInvalid = Boolean(error) || invalid;

  return (
    <div className="flex flex-col gap-2">
      <label className="text-sm font-semibold" htmlFor={id}>
        {label}
      </label>
      <input
        aria-describedby={describedBy || undefined}
        aria-invalid={showInvalid ? true : undefined}
        aria-required="true"
        autoComplete={autoComplete}
        className={cn(controlClass, showInvalid && "border-brand")}
        id={id}
        inputMode={inputMode}
        onChange={(event) => onChange(event.target.value)}
        type={type}
        value={value}
      />
      {hint ? (
        <p className="text-sm text-ink-2" id={hintId}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p className="text-sm font-semibold text-brand-ink" id={errorId} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function SelectField({
  id,
  label,
  error,
  value,
  onChange,
  children,
}: {
  id: string;
  label: string;
  error: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className="flex flex-col gap-2">
      <label className="text-sm font-semibold" htmlFor={id}>
        {label}
      </label>
      <select
        aria-describedby={errorId}
        aria-invalid={error ? true : undefined}
        aria-required="true"
        className={cn(controlClass, error && "border-brand")}
        id={id}
        onChange={(event) => onChange(event.target.value)}
        value={value}
      >
        {children}
      </select>
      {error ? (
        <p className="text-sm font-semibold text-brand-ink" id={errorId} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
