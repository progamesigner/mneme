import { expect, test } from "vitest";
import { readHeader } from "./header";

const encoder = new TextEncoder();
const ts = "2026-12-07T08:13:55.2963593+08:00";
const bytes = (...lines: string[]) =>
  encoder.encode(lines.map((l) => `${l}\r\n`).join(""));
const plugin = `253|${ts}|FFXIV_ACT_Plugin Version: 3.0.3.7 (50BCD605C50A749F)|aa`;
const language = `249|${ts}|Selected Language ID: TraditionalChinese, Disable Damage Shield: False|bb`;
const region = (name: string) =>
  `249|${ts}|Selected Process ID: 0, Dump All Network Data: False, Region: ${name}|cc`;

test("reads the plugin version, language and the last region setting", () => {
  expect(
    readHeader(
      bytes(plugin, language, region("Global"), region("TraditionalChinese")),
    ),
  ).toEqual({
    records: 4,
    invalid: 0,
    plugin: "3.0.3.7",
    language: "TraditionalChinese",
    region: "TraditionalChinese",
  });
});

test("ignores a cut last line and counts other kinds as records", () => {
  const whole = bytes(plugin, `21|${ts}|10000001|x`);
  const cut = new Uint8Array([...whole, ...encoder.encode("253|2026-12")]);
  expect(readHeader(cut)).toEqual({
    records: 2,
    invalid: 0,
    plugin: "3.0.3.7",
    language: undefined,
    region: undefined,
  });
});

test("text that is not an ACT log has no records", () => {
  const header = readHeader(encoder.encode("hello world\nfoo|bar\n"));
  expect(header.records).toBe(0);
  expect(header.invalid).toBe(2);
  expect(header.plugin).toBeUndefined();
  expect(readHeader(new Uint8Array())).toEqual({
    records: 0,
    invalid: 0,
    plugin: undefined,
    language: undefined,
    region: undefined,
  });
});

test("a last line without a break counts only when the bytes are the whole file", () => {
  expect(readHeader(encoder.encode(plugin)).records).toBe(0);
  expect(readHeader(encoder.encode(plugin), true).plugin).toBe("3.0.3.7");
});
