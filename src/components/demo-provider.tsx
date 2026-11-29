"use client";

import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";

import { readClock, subscribeClock } from "@/lib/clock";
import {
  addMeal as addMealRecord,
  addVendor as addVendorRecord,
  editMeal as editMealRecord,
  renameVendor as renameVendorRecord,
  type AddVendorResult,
  type MealWriteResult,
  type RenameVendorResult,
} from "@/lib/domain/catalog";
import { type PlaceOrderInput, type PlaceOrderResult } from "@/lib/domain/place-order";
import { queueDueReminders, reminderWindowOpen, setReminderOptIn } from "@/lib/domain/reminders";
import { applyRollover as applySchoolYearRollover } from "@/lib/domain/rollover";
import {
  removeMenuDay,
  scheduleMenuDay,
  updateMenuDay,
  type RemoveDayResult,
  type ScheduleInput,
  type ScheduleResult,
} from "@/lib/domain/schedule";
import { zonedDate } from "@/lib/domain/time-zone";
import type { Channel, LunchSnapshot } from "@/lib/domain/types";
import {
  clearDemoState,
  DEMO_STORAGE_KEY,
  loadDemoState,
  resolveDemoState,
  saveDemoState,
  type DemoState,
  type KeyValueStorage,
} from "@/lib/store/browser-store";
import { commitPlaceOrder } from "@/lib/store/commit-order";
import { commitStoredUpdate } from "@/lib/store/commit-stored";
import { canPersistDemo } from "@/lib/store/demo-write";

type MenuFailure = { ok: false; reason: "stale" };

type DemoApi = {
  state: DemoState;
  persisted: boolean;
  setHouseholdId: (householdId: string) => void;
  setReminderChannel: (channel: Channel, enabled: boolean) => void;
  placeOrder: (input: PlaceOrderInput) => PlaceOrderResult;
  addVendor: (name: string) => AddVendorResult | MenuFailure;
  renameVendor: (vendorId: string, name: string) => RenameVendorResult | MenuFailure;
  addMeal: (input: { vendorId: string; name: string; priceCents: number }) => MealWriteResult | MenuFailure;
  editMeal: (input: { itemId: string; name: string; priceCents: number }) => MealWriteResult | MenuFailure;
  scheduleDay: (input: ScheduleInput) => ScheduleResult | MenuFailure;
  updateDay: (dayId: string, input: ScheduleInput) => ScheduleResult | MenuFailure;
  removeDay: (dayId: string) => RemoveDayResult | MenuFailure;
  applyRollover: () => void;
  reset: () => void;
  retrySave: () => void;
};

type ClientView = {
  state: DemoState | null;
  persisted: boolean;
};

const DemoContext = createContext<DemoApi | null>(null);

const listeners = new Set<() => void>();
let cached: DemoState | null = null;
let lastWriteOk = true;
const SERVER_VIEW: ClientView = { state: null, persisted: true };
let clientView: ClientView = SERVER_VIEW;

function viewFor(state: DemoState | null): ClientView {
  if (clientView.state === state && clientView.persisted === lastWriteOk) {
    return clientView;
  }
  clientView = { state, persisted: lastWriteOk };
  return clientView;
}

const memoryValues = new Map<string, string>();
const memoryStorage: KeyValueStorage = {
  getItem(key) {
    return memoryValues.get(key) ?? null;
  },
  setItem(key, value) {
    memoryValues.set(key, value);
  },
  removeItem(key) {
    memoryValues.delete(key);
  },
};

function storeUpdate(now: Date, change: (state: DemoState) => DemoState): boolean {
  if (!cached) {
    return false;
  }
  const before = JSON.stringify(cached);
  const outcome = commitStoredUpdate(browserStorage(), cached, now, change, {
    lastWriteFailed: !lastWriteOk,
  });
  if (outcome.saved !== null) {
    lastWriteOk = outcome.saved;
  }
  if (JSON.stringify(outcome.state) === before) {
    return false;
  }
  cached = outcome.state;
  return true;
}

function queueCachedReminders(now: Date): boolean {
  return storeUpdate(now, (state) => {
    if (state.seededOn !== zonedDate(now)) {
      return state;
    }
    const snapshot = queueDueReminders(state.snapshot, now);
    return snapshot === state.snapshot ? state : { ...state, snapshot };
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== DEMO_STORAGE_KEY) {
      return;
    }
    cached = loadDemoState(browserStorage(), new Date(readClock()));
    lastWriteOk = true;
    listener();
  };
  window.addEventListener("storage", onStorage);
  const stopClock = subscribeClock(() => {
    const now = new Date(readClock());
    if (cached && cached.seededOn !== zonedDate(now)) {
      listener();
      return;
    }
    if (cached && reminderWindowOpen(cached.snapshot, now) && queueCachedReminders(now)) {
      listener();
    }
  });
  if (queueCachedReminders(new Date(readClock()))) {
    listener();
  }
  return () => {
    window.removeEventListener("storage", onStorage);
    stopClock();
    listeners.delete(listener);
  };
}

function browserStorage(): KeyValueStorage {
  try {
    return window.localStorage;
  } catch {
    return memoryStorage;
  }
}

function readStored(now: Date): DemoState {
  return loadDemoState(browserStorage(), now);
}

function readClient(): ClientView {
  const now = new Date(readClock());
  const state =
    cached && cached.seededOn === zonedDate(now)
      ? cached
      : resolveDemoState(cached, now, browserStorage());
  cached = state;
  return viewFor(state);
}

function createId(prefix: string): string {
  try {
    if (typeof crypto.randomUUID === "function") {
      return `${prefix}-${crypto.randomUUID()}`;
    }
  } catch {
    // randomUUID throws on insecure origins, including plain HTTP on a LAN.
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let hex = "";
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return `${prefix}-${hex}`;
}

function commitMenu<T extends { ok: boolean; snapshot?: LunchSnapshot }>(
  produce: (snapshot: LunchSnapshot) => T,
): T | MenuFailure {
  const now = new Date(readClock());
  if (!writableDemo(now)) {
    return { ok: false, reason: "stale" };
  }
  let result: T | null = null;
  const changed = storeUpdate(now, (state) => {
    const next = produce(state.snapshot);
    result = next;
    if (!next.ok || !next.snapshot || next.snapshot === state.snapshot) {
      return state;
    }
    return { ...state, snapshot: next.snapshot };
  });
  if (changed) {
    notify();
  }
  if (!result) {
    throw new Error("Menu update did not run");
  }
  return result;
}

function writableDemo(now: Date): DemoState | null {
  if (cached && !canPersistDemo(cached.seededOn, now)) {
    notify();
    return null;
  }
  const current = readClient().state;
  if (!current || !canPersistDemo(current.seededOn, now)) {
    notify();
    return null;
  }
  return current;
}

export function setHouseholdId(householdId: string) {
  const now = new Date(readClock());
  if (!writableDemo(now)) {
    return;
  }
  const changed = storeUpdate(now, (state) => {
    if (!state.snapshot.households.some((household) => household.id === householdId)) {
      return state;
    }
    if (state.householdId === householdId) {
      return state;
    }
    return { ...state, householdId };
  });
  if (changed) {
    notify();
  }
}

/**
 * @internal Test-only seam. The app never calls this.
 * Replaces the in-memory demo so a unit test can call the same setters as the screen.
 */
export function installCachedDemo(state: DemoState | null): void {
  cached = state;
  lastWriteOk = true;
  clientView = { state, persisted: true };
}

function notify() {
  for (const listener of listeners) {
    listener();
  }
}

function publish(next: DemoState) {
  cached = next;
  lastWriteOk = saveDemoState(browserStorage(), next);
  notify();
}

export function DemoProvider({ children }: { children: ReactNode }) {
  const view = useSyncExternalStore(subscribe, readClient, () => SERVER_VIEW);
  const { state, persisted } = view;

  const api = useMemo<DemoApi | null>(() => {
    if (!state) {
      return null;
    }

    return {
      state,
      persisted,
      retrySave() {
        lastWriteOk = saveDemoState(browserStorage(), state);
        notify();
      },
      setHouseholdId,
      setReminderChannel(channel: Channel, enabled: boolean) {
        const now = new Date(readClock());
        const current = writableDemo(now);
        if (!current) {
          return;
        }
        const householdId = current.householdId;
        const changed = storeUpdate(now, (state) => {
          const opted = setReminderOptIn(state.snapshot, householdId, channel, enabled);
          const snapshot = queueDueReminders(opted, now);
          if (opted === state.snapshot && snapshot === state.snapshot) {
            return state;
          }
          return { ...state, snapshot };
        });
        if (changed) {
          notify();
        }
      },
      addVendor(name: string) {
        const vendorId = createId("ven");
        return commitMenu((snapshot) => addVendorRecord(snapshot, name, vendorId));
      },
      renameVendor(vendorId: string, name: string) {
        return commitMenu((snapshot) => renameVendorRecord(snapshot, vendorId, name));
      },
      addMeal(input: { vendorId: string; name: string; priceCents: number }) {
        const itemId = createId("item");
        return commitMenu((snapshot) => addMealRecord(snapshot, input, itemId));
      },
      editMeal(input: { itemId: string; name: string; priceCents: number }) {
        return commitMenu((snapshot) => editMealRecord(snapshot, input));
      },
      scheduleDay(input: ScheduleInput) {
        const now = new Date(readClock());
        const dayId = createId("day");
        return commitMenu((snapshot) => scheduleMenuDay(snapshot, input, now, dayId));
      },
      updateDay(dayId: string, input: ScheduleInput) {
        const now = new Date(readClock());
        return commitMenu((snapshot) => updateMenuDay(snapshot, dayId, input, now));
      },
      removeDay(dayId: string) {
        return commitMenu((snapshot) => removeMenuDay(snapshot, dayId));
      },
      placeOrder(input: PlaceOrderInput) {
        const now = new Date(readClock());
        const current = writableDemo(now);
        if (!current) {
          return { ok: false, reason: "locked" };
        }
        const outcome = commitPlaceOrder(browserStorage(), current, input, now, {
          lastWriteFailed: !lastWriteOk,
        });
        if (!outcome.ok) {
          return outcome;
        }
        cached = outcome.state;
        lastWriteOk = outcome.saved;
        notify();
        const result: PlaceOrderResult = {
          ok: true,
          snapshot: outcome.state.snapshot,
          order: outcome.order,
        };
        return result;
      },
      applyRollover() {
        const now = new Date(readClock());
        if (!writableDemo(now)) {
          return;
        }
        const changed = storeUpdate(now, (state) => {
          const snapshot = applySchoolYearRollover(state.snapshot, now);
          if (snapshot === state.snapshot) {
            return state;
          }
          return { ...state, snapshot };
        });
        if (changed) {
          notify();
        }
      },
      reset() {
        const now = new Date(readClock());
        const current = readClient().state ?? readStored(now);
        clearDemoState(browserStorage());
        const fresh = readStored(now);
        const householdId = fresh.snapshot.households.some(
          (household) => household.id === current.householdId,
        )
          ? current.householdId
          : fresh.householdId;
        publish({ ...fresh, householdId });
      },
    };
  }, [state, persisted]);

  return <DemoContext.Provider value={api}>{children}</DemoContext.Provider>;
}

export function useDemo(): DemoApi | null {
  return useContext(DemoContext);
}
