<script setup lang="ts">
import { computed } from "vue";
import { useFormat } from "../format";

// An amount on one line: a million or more shows short (−998萬), whole in its title and for screen readers.
const props = defineProps<{ value: number; sign?: "−" | "+" }>();
const { number, compact } = useFormat();
const full = computed(() => `${props.sign ?? ""}${number(props.value)}`);
const short = computed(() =>
  props.value >= 1_000_000 ? `${props.sign ?? ""}${compact(props.value)}` : "",
);
</script>

<template>
  <span v-if="short" class="amount" :title="full"
    ><span aria-hidden="true">{{ short }}</span
    ><span class="visually-hidden">{{ full }}</span></span
  >
  <span v-else class="amount">{{ full }}</span>
</template>

<style scoped>
.amount {
  white-space: nowrap;
}
</style>
