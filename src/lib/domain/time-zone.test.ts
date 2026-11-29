import { describe, expect, it } from "vitest";

import { schoolYearLabel } from "@/lib/domain/school-year";
import {
  dateAtZone,
  formatCutoff,
  formatServiceDate,
  vancouverWallClock,
  zonedDate,
} from "@/lib/domain/time-zone";

describe("America/Vancouver calendar", () => {
  it("keeps a 4 PM Pacific cutoff on that calendar day", () => {
    const fourPm = dateAtZone(2026, 11, 12, 16, 0);
    expect(zonedDate(fourPm)).toBe("2026-11-12");
    expect(schoolYearLabel(fourPm)).toBe("2026–2027");

    const label = formatCutoff(fourPm.toISOString());
    expect(label).toContain("Nov 12");
    expect(label).toContain("4:00");
    expect(label).toContain("PM");
    expect(label).not.toContain("Nov 13");
  });

  it("does not roll an evening cutoff onto the next UTC date", () => {
    let crossedUtcMidnight = false;
    for (let hour = 16; hour <= 23; hour += 1) {
      const instant = dateAtZone(2027, 1, 14, hour, 30);
      expect(zonedDate(instant)).toBe("2027-01-14");
      expect(formatCutoff(instant.toISOString())).not.toContain("Jan 15");
      if (instant.toISOString().slice(0, 10) === "2027-01-15") {
        crossedUtcMidnight = true;
      }
    }
    expect(crossedUtcMidnight).toBe(true);
  });

  it("formats a service date as that calendar day", () => {
    expect(formatServiceDate("2026-11-12")).toBe("Thursday, November 12, 2026");
  });

  it("rejects the spring-forward hour and keeps the earlier fall-back instant", () => {
    expect(vancouverWallClock(2026, 3, 8, 2, 30)).toEqual({ ok: false, reason: "gap" });
    expect(dateAtZone(2026, 3, 8, 2, 30).toISOString()).not.toBe("2026-03-08T10:30:00.000Z");

    const winter = vancouverWallClock(2026, 1, 15, 9, 0);
    expect(winter).toMatchObject({ ok: true, repeated: false });
    if (winter.ok) {
      expect(winter.instant.toISOString()).toBe("2026-01-15T17:00:00.000Z");
      expect(formatCutoff(winter.instant.toISOString())).toContain("PST");
    }

    const summer = vancouverWallClock(2026, 7, 15, 9, 0);
    expect(summer).toMatchObject({ ok: true, repeated: false });
    if (summer.ok) {
      expect(summer.instant.toISOString()).toBe("2026-07-15T16:00:00.000Z");
      expect(formatCutoff(summer.instant.toISOString())).toContain("PDT");
    }

    const repeated = vancouverWallClock(2025, 11, 2, 1, 30);
    expect(repeated).toMatchObject({ ok: true, repeated: true });
    if (repeated.ok) {
      expect(repeated.instant.toISOString()).toBe("2025-11-02T08:30:00.000Z");
      expect(repeated.instant.toISOString()).not.toBe("2025-11-02T09:30:00.000Z");
      const label = formatCutoff(repeated.instant.toISOString());
      expect(label).toContain("1:30");
      expect(label).toContain("PDT");
    }
  });

  it("rejects a month or day that is not a real calendar date", () => {
    expect(() => formatServiceDate("2026-13-01")).toThrow(/Invalid service date/);
    expect(() => formatServiceDate("2026-02-31")).toThrow(/Invalid service date/);
    expect(() => formatServiceDate("2026-00-10")).toThrow(/Invalid service date/);
  });
});
