import { expect, test } from "vitest";
import { decodeAct, decodeActStream } from "./envelope";

const encoder = new TextEncoder();
const time = "2026-12-13T12:34:56.1234567+08:00";
const lines = [
  `00|${time}|0038||合成🙂|checksum\r\n`,
  "01|not-a-time|FFFF|synthetic|checksum\r\n",
  `999|${time}|opaque||checksum\n`,
  `01|${time}|FFFF|synthetic|checksum`,
];
const fixture = encoder.encode(lines.join(""));

test("preserves source positions, timestamp precision, kinds and input order", () => {
  const offsets = lines.map(
    (_, i) => encoder.encode(lines.slice(0, i).join("")).byteLength,
  );
  expect(decodeAct([fixture])).toEqual({
    records: [
      {
        lineNumber: 1,
        byteOffset: 0,
        kind: "00",
        timestamp: time,
        fields: ["0038", "", "合成🙂", "checksum"],
      },
      {
        lineNumber: 3,
        byteOffset: offsets[2],
        kind: "999",
        timestamp: time,
        fields: ["opaque", "", "checksum"],
      },
      {
        lineNumber: 4,
        byteOffset: offsets[3],
        kind: "01",
        timestamp: time,
        fields: ["FFFF", "synthetic", "checksum"],
      },
    ],
    diagnostics: [
      { code: "invalid-timestamp", lineNumber: 2, byteOffset: offsets[1] },
      { code: "unknown-record-type", lineNumber: 3, byteOffset: offsets[2] },
    ],
  });
});

test("every byte split and fixed chunk size matches whole-file decoding", () => {
  const whole = decodeAct([fixture]);
  for (let split = 0; split <= fixture.length; split++) {
    expect(
      decodeAct([fixture.subarray(0, split), fixture.subarray(split)]),
    ).toEqual(whole);
  }
  for (let size = 1; size <= fixture.length; size++) {
    const chunks: Uint8Array[] = [];
    for (let i = 0; i < fixture.length; i += size) {
      chunks.push(fixture.subarray(i, i + size));
    }
    expect(decodeAct(chunks)).toEqual(whole);
  }
});

test("a reader may reuse its buffer between chunks", () => {
  function* chunks() {
    const buffer = new Uint8Array(1);
    for (const byte of fixture) {
      buffer[0] = byte;
      yield buffer;
    }
  }
  expect(decodeAct(chunks())).toEqual(decodeAct([fixture]));
});

test.each([
  "not-a-time",
  "2026-02-29T12:00:00+08:00",
  "2026-04-31T12:00:00+08:00",
  "2026-12-13T24:00:00+08:00",
  "2026-12-13T12:60:00+08:00",
  "2026-12-13T12:00:00+24:00",
  "2026-12-13T12:00:00",
  "",
])("rejects malformed timestamp %s without normalizing it", (timestamp) => {
  expect(decodeAct([encoder.encode(`00|${timestamp}|opaque`)])).toEqual({
    records: [],
    diagnostics: [{ code: "invalid-timestamp", lineNumber: 1, byteOffset: 0 }],
  });
});

test.each([time, "2024-02-29T00:00:00Z", "2026-12-13T12:00:00.0000001-07:00"])(
  "retains valid timestamp %s verbatim",
  (timestamp) => {
    const result = decodeAct([encoder.encode(`01|${timestamp}|opaque`)]);
    expect(result.records[0]?.timestamp).toBe(timestamp);
    expect(result.diagnostics).toEqual([]);
  },
);

test("empty input and terminal LF do not invent a line; blank lines are diagnosed", () => {
  expect(decodeAct([])).toEqual({ records: [], diagnostics: [] });
  expect(decodeAct([new Uint8Array()])).toEqual({
    records: [],
    diagnostics: [],
  });
  expect(decodeAct([encoder.encode(`\r\n00|${time}|\n`)])).toEqual({
    records: [
      {
        lineNumber: 2,
        byteOffset: 2,
        kind: "00",
        timestamp: time,
        fields: [""],
      },
    ],
    diagnostics: [{ code: "invalid-record", lineNumber: 1, byteOffset: 0 }],
  });
});

test.each(["garbage", `XX|${time}|opaque`, `00|${time}`, `|${time}|opaque`])(
  "diagnoses invalid envelope %s",
  (line) => {
    expect(decodeAct([encoder.encode(line)]).diagnostics).toEqual([
      { code: "invalid-record", lineNumber: 1, byteOffset: 0 },
    ]);
  },
);

test("invalid UTF-8 is diagnosed per line and later lines survive every split", () => {
  const tail = encoder.encode(`\n01|${time}|opaque`);
  const bytes = new Uint8Array([0xf0, 0x9f, ...tail]);
  const expected = {
    records: [
      {
        lineNumber: 2,
        byteOffset: 3,
        kind: "01",
        timestamp: time,
        fields: ["opaque"],
      },
    ],
    diagnostics: [{ code: "invalid-utf8", lineNumber: 1, byteOffset: 0 }],
  };
  for (let i = 0; i <= bytes.length; i++) {
    expect(decodeAct([bytes.subarray(0, i), bytes.subarray(i)])).toEqual(
      expected,
    );
  }
  expect(decodeAct([new Uint8Array([0xe4])]).diagnostics[0]?.code).toBe(
    "invalid-utf8",
  );
});

test("a file BOM counts toward offsets and only the initial BOM is stripped", () => {
  const bytes = encoder.encode(
    `\uFEFF00|${time}|opaque\n\uFEFF01|${time}|opaque`,
  );
  const result = decodeAct([bytes]);
  expect(result.records[0]?.byteOffset).toBe(0);
  expect(result.records[0]?.kind).toBe("00");
  expect(result.diagnostics).toEqual([
    {
      code: "invalid-record",
      lineNumber: 2,
      byteOffset: encoder.encode(`\uFEFF00|${time}|opaque\n`).length,
    },
  ]);
});

test("results and nested fields stay frozen across subsequent decodes", () => {
  const first = decodeAct([fixture]);
  const saved = structuredClone(first);
  decodeAct([encoder.encode(`00|${time}|different`)]);
  expect(first).toEqual(saved);
  expect(Object.isFrozen(first)).toBe(true);
  expect(Object.isFrozen(first.records)).toBe(true);
  expect(Object.isFrozen(first.diagnostics)).toBe(true);
  expect(
    first.records.every(
      (record) => Object.isFrozen(record) && Object.isFrozen(record.fields),
    ),
  ).toBe(true);
  expect(first.diagnostics.every(Object.isFrozen)).toBe(true);
});

test("streaming yields the same records and diagnostics item by item as decodeAct", () => {
  const whole = decodeAct([fixture]);
  const items = [...decodeActStream([fixture])];
  expect(
    items.flatMap((item) => (item.type === "record" ? [item.record] : [])),
  ).toEqual(whole.records);
  expect(
    items.flatMap((item) =>
      item.type === "diagnostic" ? [item.diagnostic] : [],
    ),
  ).toEqual(whole.diagnostics);
  expect(items.every(Object.isFrozen)).toBe(true);
  for (let size = 1; size <= fixture.length; size++) {
    const chunks: Uint8Array[] = [];
    for (let i = 0; i < fixture.length; i += size) {
      chunks.push(fixture.subarray(i, i + size));
    }
    expect([...decodeActStream(chunks)]).toEqual(items);
  }
});

test("streaming reads input lazily and yields an item before later chunks are read", () => {
  let pulled = 0;
  function* chunks() {
    for (const line of lines) {
      pulled++;
      yield encoder.encode(line);
    }
  }
  const stream = decodeActStream(chunks());
  expect(pulled).toBe(0);
  const first = stream.next();
  expect(first.done).toBe(false);
  expect(pulled).toBe(1);
});

test("a kinds filter drops other kinds' lines and their diagnostics but keeps positions, at every split", () => {
  const offsets = lines.map(
    (_, i) => encoder.encode(lines.slice(0, i).join("")).byteLength,
  );
  const expected = [
    {
      type: "diagnostic",
      diagnostic: {
        lineNumber: 2,
        byteOffset: offsets[1],
        code: "invalid-timestamp",
      },
    },
    {
      type: "record",
      record: {
        lineNumber: 4,
        byteOffset: offsets[3],
        kind: "01",
        timestamp: time,
        fields: ["FFFF", "synthetic", "checksum"],
      },
    },
  ];
  const kinds = new Set(["01"]);
  for (let split = 0; split <= fixture.length; split++) {
    expect([
      ...decodeActStream(
        [fixture.subarray(0, split), fixture.subarray(split)],
        kinds,
      ),
    ]).toEqual(expected);
  }
});

test("with a kinds filter, only lines whose kind bytes match are decoded, so invalid UTF-8 elsewhere is not reported", () => {
  const bytes = new Uint8Array([
    ...encoder.encode("00|"),
    0xff,
    ...encoder.encode("\n01|"),
    0xff,
    ...encoder.encode(`\n01|${time}|x\n`),
  ]);
  for (let split = 0; split <= bytes.length; split++) {
    expect(
      [
        ...decodeActStream(
          [bytes.subarray(0, split), bytes.subarray(split)],
          new Set(["01"]),
        ),
      ].map((item) =>
        item.type === "record"
          ? item.record.lineNumber
          : `${item.diagnostic.code}@${item.diagnostic.lineNumber}`,
      ),
    ).toEqual(["invalid-utf8@2", 3]);
  }
});

test("a kinds filter matches after the initial BOM and keeps a pipeless line of that kind as invalid", () => {
  const bytes = encoder.encode(`\uFEFF01|${time}|x\r\n01\r\n010|${time}|y\n`);
  expect(
    [...decodeActStream([bytes], new Set(["01"]))].map((item) =>
      item.type === "record"
        ? `${item.record.kind}@${item.record.lineNumber}`
        : `${item.diagnostic.code}@${item.diagnostic.lineNumber}`,
    ),
  ).toEqual(["01@1", "invalid-record@2"]);
});
