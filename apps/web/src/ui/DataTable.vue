<script lang="ts">
// What a cell shows: text (marked as an estimate if it is one), a tag after it, or times to jump to.
export type Cell =
  | string
  | number
  | Readonly<{
      text?: string | number | undefined;
      tone?: string | undefined;
      estimate?: boolean;
      tag?: string | undefined;
      times?: readonly Readonly<{ at: number; go: () => void }>[];
    }>;
export type Column = Readonly<{ key: string; label: string; num?: boolean }>;
export type Row = Readonly<{
  key: string | number;
  cells: Readonly<Record<string, Cell>>;
}>;
</script>

<script setup lang="ts" generic="R extends Row">
import EstimateMark from "./EstimateMark.vue";
import ScrollRegion from "./ScrollRegion.vue";
import TimeButton from "./TimeButton.vue";

// A table whose rows turn into cards on a narrow screen. The first column names the row; a slot with a column's key
// draws that column's cells itself.
const props = withDefaults(
  defineProps<{
    label: string;
    columns: readonly Column[];
    rows: readonly R[];
    // Without a header row, a card still labels each value.
    head?: boolean;
    // Whether a card labels the first column too.
    labelFirst?: boolean;
  }>(),
  { head: true, labelFirst: false },
);
defineSlots<Record<string, (p: { row: R }) => unknown>>();
const cell = (row: R, key: string) => {
  const c = row.cells[key];
  return typeof c === "object" ? c : { text: c };
};
const labelOf = (c: Column, i: number) =>
  i || props.labelFirst ? c.label : undefined;
</script>

<template>
  <ScrollRegion cards :label="label">
    <table class="data">
      <thead v-if="head">
        <tr>
          <th
            v-for="c in columns"
            :key="c.key"
            scope="col"
            :class="{ num: c.num }"
          >
            {{ c.label }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.key">
          <component
            :is="i ? 'td' : 'th'"
            v-for="(c, i) in columns"
            :key="c.key"
            v-bind="i ? {} : { scope: 'row' }"
            :data-label="labelOf(c, i)"
            :class="[{ num: c.num }, cell(row, c.key).tone]"
          >
            <slot :name="c.key" :row="row">
              <TimeButton
                v-for="time in cell(row, c.key).times ?? []"
                :key="time.at"
                :from-ms="time.at"
                precise
                @pick="time.go"
              />
              <EstimateMark v-if="cell(row, c.key).estimate">{{
                cell(row, c.key).text
              }}</EstimateMark>
              <template v-else>{{ cell(row, c.key).text }}</template>
              <span v-if="cell(row, c.key).tag" class="tag">{{
                cell(row, c.key).tag
              }}</span>
            </slot>
          </component>
        </tr>
      </tbody>
    </table>
  </ScrollRegion>
</template>

<style scoped>
.tag {
  margin-inline-start: 8px;
}
td.good {
  color: var(--good);
}
td.hold {
  color: var(--hold);
  font-weight: 600;
}
td.muted {
  color: var(--muted);
}
</style>
