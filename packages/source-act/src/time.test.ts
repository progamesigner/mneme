import { expect, test } from "vitest";
import { timestampMs } from "./time";

test("an offset moves the instant, not the wall clock", () => {
  expect(timestampMs("1970-01-01T00:00:00Z")).toBe(0);
  expect(timestampMs("1970-01-01T08:00:00+08:00")).toBe(0);
  expect(timestampMs("1969-12-31T16:00:00-08:00")).toBe(0);
  expect(timestampMs("2026-12-10T21:43:32+08:00")).toBe(
    Date.UTC(2026, 11, 10, 13, 43, 32),
  );
  expect(timestampMs("2026-12-10T21:43:32+23:59")).toBe(
    Date.UTC(2026, 11, 10, 21, 43, 32) - (23 * 60 + 59) * 60_000,
  );
});

test("fractional seconds are truncated to milliseconds, whatever their length", () => {
  const base = Date.UTC(2026, 11, 10, 13, 43, 32);
  expect(timestampMs("2026-12-10T21:43:32.3796649+08:00")).toBe(base + 379);
  expect(timestampMs("2026-12-10T21:43:32.9999999+08:00")).toBe(base + 999);
  expect(timestampMs("2026-12-10T21:43:32.5+08:00")).toBe(base + 500);
  expect(timestampMs("2026-12-10T21:43:32.05Z")).toBe(base + 8 * 3600_000 + 50);
  expect(timestampMs("2026-12-10T21:43:32.000000001Z")).toBe(
    base + 8 * 3600_000,
  );
});

test("calendar edges and years before 1970 use the proleptic Gregorian calendar", () => {
  expect(timestampMs("2024-02-29T00:00:00Z")).toBe(Date.UTC(2024, 1, 29));
  expect(timestampMs("2100-03-01T00:00:00Z")).toBe(Date.UTC(2100, 2, 1));
  expect(timestampMs("1900-03-01T00:00:00Z")).toBe(Date.UTC(1900, 2, 1));
  expect(timestampMs("0001-01-01T00:00:00Z")).toBe(-62135596800000);
});

test("anything that is not a datetime with an offset gives undefined", () => {
  for (const bad of [
    "",
    "2026-12-10T21:43:32",
    "2026-12-10T21:43:32+0800",
    "2026-02-30T00:00:00Z",
    "2023-02-29T00:00:00Z",
    "2026-12-10T24:00:00Z",
    "2026-12-10T21:43:60Z",
    "2026-12-10T21:43:32+24:00",
    "2026-12-10T21:43:32.Z",
  ])
    expect(timestampMs(bad), bad).toBeUndefined();
});
