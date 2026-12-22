<script setup lang="ts">
// A mark of the timeline, by shape first and color second, so a card or a list row can point at its lane.
// death: filled circle; revive: ring; bare: raidwide without mitigation, filled diamond; covered: hollow diamond;
// buff: party buff bar; self: the player's own burst bar; phase: accent square; downtime: hatched square.
defineProps<{
  kind:
    | "death"
    | "revive"
    | "bare"
    | "covered"
    | "buff"
    | "self"
    | "phase"
    | "downtime";
}>();
</script>

<template>
  <span class="event-mark" :class="kind" aria-hidden="true"></span>
</template>

<style scoped>
.event-mark {
  display: inline-block;
  flex: none;
  box-sizing: border-box;
  vertical-align: middle;
}
.death,
.revive {
  width: 10px;
  height: 10px;
  border-radius: 50%;
}
.death {
  background: var(--bad);
}
.revive {
  border: 2px solid var(--good);
}
.bare,
.covered {
  width: 9px;
  height: 9px;
  margin: 0 1px;
  rotate: 45deg;
}
.bare {
  background: var(--bad);
}
.covered {
  border: 2px solid var(--muted);
}
.buff,
.self {
  width: 16px;
  height: 6px;
  border-radius: 2px;
}
.buff {
  background: var(--buff);
}
.self {
  background: var(--self);
}
.phase,
.downtime {
  width: 10px;
  height: 10px;
  border-radius: 2px;
}
.phase {
  border: 2px solid var(--accent);
}
.downtime {
  border: 1px solid var(--line);
  background: repeating-linear-gradient(
    -45deg,
    var(--muted) 0 1.5px,
    transparent 1.5px 3.5px
  );
}
@media (forced-colors: active) {
  .event-mark {
    forced-color-adjust: none;
  }
}
</style>
