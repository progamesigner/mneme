import { expect, test } from "vitest";
import { type Component, createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { createI18n } from "vue-i18n";
import en from "../locales/en.json";
import AmountText from "./AmountText.vue";
import AttemptStrip, { stripFit } from "./AttemptStrip.vue";
import BrandMark from "./BrandMark.vue";
import ConfirmDialog from "./ConfirmDialog.vue";
import EstimateMark from "./EstimateMark.vue";
import EventMark from "./EventMark.vue";
import FilterChips from "./FilterChips.vue";
import GameIcon from "./GameIcon.vue";
import IconButton from "./IconButton.vue";
import KeyCard from "./KeyCard.vue";
import NotLogged from "./NotLogged.vue";
import PathBar from "./PathBar.vue";
import ProgressRing from "./ProgressRing.vue";
import SegmentedControl from "./SegmentedControl.vue";
import SendButton from "./SendButton.vue";
import StackBar from "./StackBar.vue";
import StatusCard from "./StatusCard.vue";
import StatValue from "./StatValue.vue";
import SummaryCard from "./SummaryCard.vue";
import SwitchList from "./SwitchList.vue";
import TabStrip from "./TabStrip.vue";
import TimeButton from "./TimeButton.vue";
import ToggleSwitch from "./ToggleSwitch.vue";
import VerifyMark from "./VerifyMark.vue";

async function html(
  component: Component,
  props: Record<string, unknown> = {},
  slot?: string,
) {
  const app = createSSRApp({
    render: () => h(component, props, slot ? { default: () => slot } : {}),
  });
  app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
  // Scope attributes and fragment comments say nothing about the component.
  return (await renderToString(app))
    .replace(/ data-v-\w+/g, "")
    .replace(/<!--.*?-->/g, "");
}
const text = (s: string) =>
  s
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

test("a time button names the span it selects and says whether it is selected", async () => {
  const one = await html(TimeButton, { fromMs: 83_000 });
  expect(text(one)).toBe("1:23");
  expect(one).toContain('aria-label="Select 1:23 on the timeline"');
  const span = await html(TimeButton, {
    fromMs: 83_000,
    toMs: 95_000,
    pressed: true,
  });
  expect(text(span)).toBe("1:23–1:35");
  expect(span).toContain('aria-pressed="true"');
  const still = await html(TimeButton, { fromMs: 0, still: true });
  expect(still).not.toContain("<button");
});

test("an estimate is marked, also for screen readers", async () => {
  const s = await html(EstimateMark, {}, "2.48 s");
  expect(text(s)).toBe("2.48 s est. (estimate)");
  expect(s).toMatch(/aria-hidden="true"[^>]*>est\./);
});

test("what the log does not show is said, with its reason behind an (i)", async () => {
  expect(text(await html(NotLogged))).toBe("Not in the log");
  const why = await html(NotLogged, { reason: "Gauges are not logged." });
  expect(why).toContain("Gauges are not logged.");
  expect(why).toContain('aria-label="Why the log does not show this"');
});

// Normal needs no saying: lists show only an unverified log, and only the pull title marks a verified one.
test("the verify mark shows only the exception, and is itself the button that says why", async () => {
  const ok = {
    support: {
      level: "verified",
      region: "Global",
      version: "7.2",
      missing: [],
    },
  };
  const no = {
    support: {
      level: "unverified",
      region: undefined,
      version: undefined,
      missing: ["plugin", "version"],
    },
  };
  for (const place of ["row", "list"])
    expect(text(await html(VerifyMark, { ...ok, place }))).toBe("");
  const row = await html(VerifyMark, { ...no, place: "row" });
  expect(row).not.toContain("<button");
  expect(row).toMatch(/class="(warn tag|tag warn)"/);
  expect(text(row)).toBe(en.home.unverified);
  for (const place of ["list", "title"]) {
    const s = await html(VerifyMark, { ...no, place });
    expect(s.match(/<button/g)).toHaveLength(1);
    expect(s).toMatch(
      /<button[^>]*aria-label="Not verified, see why"[^>]*>\s*<span class="(warn tag|tag warn)"/,
    );
    expect(s).toContain("Not verified: plugin version not found");
  }
  const title = await html(VerifyMark, { ...ok, place: "title" });
  expect(title.match(/<button/g)).toHaveLength(1);
  expect(title).toContain('aria-label="Verified, see why"');
  expect(title).toContain("<svg");
  expect(text(title)).toBe("Verified (Global 7.2)");
});

test("a supported log says so without the warning colour", async () => {
  const support = {
    level: "supported",
    region: "Global",
    version: "7.5",
    missing: [],
  };
  const row = await html(VerifyMark, { support, place: "row" });
  expect(text(row)).toBe(en.home.supported);
  expect(row).not.toContain("warn");
  const list = await html(VerifyMark, { support, place: "list" });
  expect(list).toContain('aria-label="Supported but untested, see why"');
  expect(list).toContain("Global 7.5: the skill data was checked");
});

test("an icon button is one named button holding its icon, toned for delete", async () => {
  const s = await html(
    IconButton,
    { label: "Delete Pull 1", tone: "delete" },
    "×",
  );
  expect(s).toMatch(
    /^<button type="button" class="(icon-button delete|delete icon-button)" aria-label="Delete Pull 1">×<\/button>$/,
  );
  const plain = await html(IconButton, { label: "Close", disabled: true });
  expect(plain).toContain('class="icon-button"');
  expect(plain).toContain("disabled");
});

test("the brand is the gold crystal before MNEME", async () => {
  const s = await html(BrandMark);
  expect(s).toMatch(
    /<svg[^>]*aria-hidden="true"[^>]*viewBox="0 0 16 26"[^>]*width="15" height="24"/,
  );
  expect(text(s)).toBe("MNEME");
});

test("an event mark is decorative and names its shape", async () => {
  for (const kind of ["death", "revive", "bare", "covered", "buff", "self"]) {
    const s = await html(EventMark, { kind });
    expect(s).toContain(`event-mark ${kind}`);
    expect(s).toContain('aria-hidden="true"');
  }
});

test("a toggle switch is a labeled switch with its state", async () => {
  const on = await html(ToggleSwitch, {
    label: "Show names",
    modelValue: true,
  });
  expect(on).toContain('role="switch"');
  expect(on).toContain('aria-checked="true"');
  expect(text(on)).toBe("Show names");
  const off = await html(ToggleSwitch, {
    label: "Show names",
    modelValue: false,
    disabled: true,
  });
  expect(off).toContain('aria-checked="false"');
  expect(off).toContain("disabled");
});

test("segmented buttons are named native radios with one checked", async () => {
  const s = await html(SegmentedControl, {
    label: "Measure",
    options: [
      { key: "damage", label: "Damage" },
      { key: "taken", label: "Taken" },
    ],
    modelValue: "taken",
  });
  expect(s).toMatch(/<fieldset[^>]*><legend[^>]*>Measure<\/legend>/);
  expect(s.match(/type="radio"/g)).toHaveLength(2);
  expect(s.match(/ checked/g)).toHaveLength(1);
  expect(s).toMatch(/<input checked[^>]*value="taken"/);
  const names = [...s.matchAll(/name="([^"]+)"/g)].map((m) => m[1]);
  expect(new Set(names).size).toBe(1);
});

test("tabs carry a badge only when it has something to say", async () => {
  const s = await html(TabStrip, {
    label: "Sections",
    idPrefix: "p",
    tabs: [
      { key: "a", label: "Checks", badge: "3/4" },
      { key: "b", label: "Deaths", badge: 0 },
    ],
    modelValue: "a",
  });
  expect(s).toContain('role="tablist"');
  expect(s).toMatch(/aria-selected="true"[^>]*tabindex="0"/);
  expect(s.match(/class="badge"/g)).toHaveLength(1);
  expect(text(s)).toContain("Checks 3/4");
});

test("filter chips are toggle buttons, and an on chip shows a check", async () => {
  const s = await html(FilterChips, {
    label: "Show",
    options: [
      { key: "death", label: "Deaths" },
      { key: "buff", label: "Buffs" },
    ],
    modelValue: ["buff"],
  });
  expect(s).toMatch(/<fieldset[^>]*><legend[^>]*>Show<\/legend>/);
  expect(s).toMatch(/aria-pressed="false"[^>]*>\s*Deaths/);
  expect(s).toMatch(/aria-pressed="true"[^>]*>.*✓.*Buffs/s);
});

test("a switch list disables the side with nowhere to go", async () => {
  const s = await html(
    SwitchList,
    { prevLabel: "Previous", nextLabel: "Next", hasPrev: false, hasNext: true },
    "list",
  );
  expect(s).toMatch(/aria-label="Previous" disabled/);
  expect(s).not.toMatch(/aria-label="Next" disabled/);
  expect(text(s)).toContain("list");
});

test("a send button keeps its words for screen readers when it shows only the icon", async () => {
  const full = await html(SendButton, { label: "Share" });
  expect(text(full)).toBe("Share");
  const icon = await html(SendButton, { label: "Share", iconOnly: true });
  expect(text(icon)).toBe("");
  expect(icon).toContain('aria-label="Share"');
});

test("a stack bar scales its parts to a shared maximum and leaves out empty ones", async () => {
  const s = await html(StackBar, {
    label: "12,000 damage",
    max: 200,
    segments: [
      { value: 100, tone: "accent" },
      { value: 0, tone: "bad" },
      { value: 50, tone: "accent", striped: true },
    ],
  });
  expect(s).toContain('role="img"');
  expect(s).toContain('aria-label="12,000 damage"');
  expect(s).toContain("width:50%");
  expect(s).toContain("width:25%");
  expect(s.match(/class="[^"]*\bpart\b/g)).toHaveLength(2);
  expect(s).toContain("striped");
});

test("an attempt strip says how much was left or that it was cleared, and marks the shown one", async () => {
  const attempts = [
    { remaining: 0.42, clear: false },
    { remaining: undefined, clear: false },
    { remaining: 0.123, clear: false },
    { remaining: 0, clear: true },
    { remaining: 0.3, clear: false },
    { remaining: 0.004, clear: false },
  ].map((a, i) => ({ ...a, number: i + 3 }));
  const s = await html(AttemptStrip, { attempts, current: 2, label: "Pulls" });
  const words = text(s);
  // Whole percents above the bars; the exact share is in each bar's name.
  expect(words).toContain("42% left");
  expect(words).toContain("12% left");
  expect(words).not.toContain("12.3% left");
  expect(s).toContain("&lt;1% left");
  expect(words).toContain("Clear");
  // The closest wipe has the bold label, and no bar draws the HP that was left.
  expect(s.match(/class="[^"]*\bclosest\b/g)).toHaveLength(1);
  expect(s).toMatch(
    /class="[^"]*\bclosest\b[^"]*"><button[^>]*aria-label="Pull 8, 0.4% left"/,
  );
  expect(s).not.toContain("well");
  expect(s).toContain('aria-label="Pull 4, boss HP left not in the log"');
  expect(s).toContain('aria-label="Pull 5, 12.3% left"');
  expect(s.match(/aria-current="true"/g)).toHaveLength(1);
  // Narrow strips keep words on the first, the shown and the last attempt only.
  expect(s.match(/<li class="[^"]*\bkey\b/g)).toHaveLength(3);
  // Numbers below; the fights page names no attempt in full, the band across a pull names the shown one.
  expect(text(s)).not.toContain("Pull 5");
  const band = await html(AttemptStrip, {
    attempts,
    current: 2,
    label: "Pulls",
    size: "band",
  });
  expect(text(band)).toContain("Pull 5");
  expect(s).toMatch(
    /aria-current="true"[^>]*aria-label|aria-label="Pull 5[^>]*aria-current/,
  );
});

// A rank in the worse half counts from the worse end, so 9 deaths, the most of two pulls, never reads as "2nd".
test("a summary card ranks from the nearer end, says ties, and says when every pull is the same", async () => {
  const rank = async (
    series: (number | undefined)[],
    current: number,
    better: "high" | "low",
    lead?: string,
  ) => {
    const s = await html(SummaryCard, {
      label: "Deaths",
      shortLabel: "D",
      value: "x",
      series,
      current,
      better,
      ...(lead ? { lead } : {}),
    });
    const long =
      /<span class="long">([^<]*)<\/span><span class="short"[^>]*>([^<]*)<\/span><\/p>/.exec(
        s,
      );
    return [long?.[1], long?.[2]];
  };
  expect(await rank([10, 30, 20, undefined], 2, "high")).toEqual([
    "#2 highest of 3",
    "#2 highest",
  ]);
  expect(await rank([10, 30, 20], 1, "high")).toEqual([
    "Highest of 3",
    "Highest",
  ]);
  expect(await rank([10, 30, 20], 0, "high")).toEqual([
    "Lowest of 3",
    "Lowest",
  ]);
  expect(await rank([9, 4], 0, "low")).toEqual(["Most of 2", "Most"]);
  expect(await rank([9, 4], 1, "low")).toEqual(["Fewest of 2", "Fewest"]);
  expect(await rank([5, 4, 6, 3, 2, 0], 4, "low")).toEqual([
    "#2 fewest of 6",
    "#2 fewest",
  ]);
  expect(await rank([5, 4, 6, 3, 2, 0], 1, "low")).toEqual([
    "#3 most of 6",
    "#3 most",
  ]);
  expect(await rank([10, 20, 20], 1, "high")).toEqual([
    "Tied highest of 3",
    "Tied highest",
  ]);
  expect(await rank([9, 9, 4], 0, "low")).toEqual([
    "Tied most of 3",
    "Tied most",
  ]);
  expect(await rank([0.4, 0.2, 0.4, 0.6], 0, "low", "40%")).toEqual([
    "Tied #2 fewest of 4",
    "40% · Tied #2 fewest",
  ]);
  expect(await rank([0, 0, 0], 1, "low")).toEqual([
    "Same in every pull",
    "All equal",
  ]);
  expect((await rank([10], 0, "high"))[0]).toBeUndefined();
  expect((await rank([10, undefined], 1, "high"))[0]).toBeUndefined();
});

// Forty attempts keep every bar a button with its exact name. Whether words thin out or the strip scrolls depends on
// the width it gets: bars share the room down to 22px, and words need 40px on the fights page.
test("a crowded attempt strip keeps every bar, thins its words only when bars get narrow, and scrolls past the room", async () => {
  const attempts = Array.from({ length: 40 }, (_, i) => ({
    number: i + 1,
    remaining: i === 39 ? 0 : 0.9 - i * 0.02,
    clear: i === 39,
  }));
  const s = await html(AttemptStrip, { attempts, current: 17, label: "Pulls" });
  expect(s.match(/<button/g)).toHaveLength(40);
  expect(s.match(/<li class="[^"]*\bkey\b/g)).toHaveLength(3);
  expect(s).toContain('aria-label="Pull 18, 56.0% left" aria-current="true"');
  // Not measured yet (the server): no thinning, no scrolling.
  expect(stripFit(0, 6, 40, "card")).toEqual({
    scrolls: false,
    crowded: false,
    tight: false,
  });
  // Nine attempts in a 730px card: 76px each, every word shown.
  expect(stripFit(730, 6, 9, "card")).toEqual({
    scrolls: false,
    crowded: false,
    tight: false,
  });
  // Forty in 1000px: 19.1px with 6px gaps, but 22.1px with 3px gaps, so they close up instead of scrolling.
  expect(stripFit(1000, 6, 40, "card")).toEqual({
    scrolls: false,
    crowded: true,
    tight: true,
  });
  // Forty in 900px: under 22 even with 3px gaps, so the strip scrolls and only key bars keep words.
  expect(stripFit(900, 6, 40, "card")).toEqual({
    scrolls: true,
    crowded: true,
    tight: true,
  });
  // Forty in the 1104px band of a 1280 screen: 21.75px with 6px gaps, 24.7px with 3px gaps.
  expect(stripFit(1104, 6, 40, "band")).toEqual({
    scrolls: false,
    crowded: true,
    tight: true,
  });
  // Forty in 1300px: 27px each, they fit but the words do not.
  expect(stripFit(1300, 6, 40, "card")).toEqual({
    scrolls: false,
    crowded: true,
    tight: false,
  });
  expect(stripFit(1300, 6, 9, "band")).toEqual({
    scrolls: false,
    crowded: false,
    tight: false,
  });
});

test("a status card has a heading, its words and its actions", async () => {
  const s = await html(
    StatusCard,
    {
      title: "This report is not here",
      body: "It was saved in another browser.",
      tone: "hold",
    },
    "action",
  );
  // The tone's mark sits in the heading but is hidden, so the heading reads as the title alone.
  expect(s).toMatch(
    /<h2><span class="mark" aria-hidden="true">!<\/span>This report is not here<\/h2>/,
  );
  expect(text(s)).toContain("It was saved in another browser. action");
  expect(s).toContain("status hold");
});

test("a path bar links every level but the page itself", async () => {
  const s = await html(PathBar, {
    label: "Where you are",
    crumbs: [
      { label: "Home", href: "/" },
      { label: "Fight", href: "/r/a" },
      { label: "Pull 3", href: "/r/a/3" },
      { label: "Player", href: "/r/a/3/p" },
    ],
  });
  expect(s).toContain('<nav class="path" aria-label="Where you are">');
  expect(s.match(/<a /g)).toHaveLength(3);
  expect(s).toContain('aria-current="page" class="here">Player');
  expect(s.match(/class="middle"/g)).toHaveLength(1);
});

test("a confirm dialog puts cancel first and names what it asks", async () => {
  const s = await html(ConfirmDialog, {
    body: "Delete all 3 reports?",
    confirm: "Delete all",
    cancel: "Cancel",
  });
  expect(s).toContain('aria-label="Delete all 3 reports?"');
  expect(s).toMatch(
    /value="cancel"[^>]*autofocus[^>]*>\s*Cancel.*value="confirm"/s,
  );
});

test("a key card with a span is one button that says whether its span is selected", async () => {
  const s = await html(KeyCard, {
    kicker: "Death",
    title: "A died",
    mark: "death",
    fromMs: 60_000,
    toMs: 65_000,
    pressed: true,
    action: "Death recap",
  });
  expect(s).toMatch(/<button type="button" class="main" aria-pressed="true"/);
  expect(s).toContain("event-mark death");
  expect(text(s)).toContain("1:00–1:05");
  // The time inside is a label, not a second button inside the first.
  expect(s.match(/<button/g)).toHaveLength(2);
  const plain = await html(KeyCard, { kicker: "Burst", title: "B missed one" });
  expect(plain).not.toContain("<button");
  expect(plain).toContain("<h3");
});

test("a stat that opens something is a button ending in ›", async () => {
  const s = await html(StatValue, { label: "Deaths", value: "2", opens: true });
  expect(s).toMatch(/^<button/);
  expect(text(s)).toBe("Deaths 2 ›");
  const plain = await html(StatValue, { label: "Deaths", value: "0" });
  expect(plain).not.toContain("<button");
  expect(plain).toContain("<dl");
});

test("rings come in three sizes", async () => {
  const sizes = await Promise.all(
    (["s", "m", "l"] as const).map((size) =>
      html(ProgressRing, { value: 0.5, label: "GCD", size }),
    ),
  );
  expect(sizes[0]).toContain("--size:20px");
  expect(sizes[1]).toContain("--size:48px");
  expect(sizes[2]).toContain("--size:88px");
});

test("a game icon without a picture shows the name's first character", async () => {
  const s = await html(GameIcon, { src: undefined, name: "𝒜ero" });
  expect(text(s)).toBe("𝒜");
  expect(s).toContain("letter");
  const img = await html(GameIcon, { src: "https://x/i.png", name: "Aero" });
  expect(img).toContain("<img");
  expect(img).not.toContain("letter");
  const none = await html(GameIcon, { src: undefined });
  expect(none).not.toContain("letter");
});

test("an amount of a million or more is short on the page and whole in its title and for screen readers", async () => {
  const big = await html(AmountText, { value: 9_984_852, sign: "−" });
  expect(big).toContain('title="−9,984,852"');
  expect(big).toMatch(/aria-hidden="true">−9\.98M</);
  expect(big).toMatch(/class="visually-hidden">−9,984,852</);
  const small = await html(AmountText, { value: 998_000, sign: "−" });
  expect(text(small)).toBe("−998,000");
  expect(small).not.toContain("title=");
});
