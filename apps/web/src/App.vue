<script setup lang="ts">
import { Activity } from "@lucide/vue";
import { useLocalStorage } from "@vueuse/core";
import { computed } from "vue";
import { sample } from "./demo";

const opening = useLocalStorage("review:demo:opening", false);
const report = computed(() => sample(opening.value ? 1000 : 2000));
const number = new Intl.NumberFormat("zh-TW");
</script>
<template>
  <main>
    <header>
      <Activity aria-hidden="true" />戰鬥復盤 <small>合成資料示範</small>
    </header>
    <section>
      <div class="top">
        <h1>團隊傷害</h1>
        <div class="windows">
          <button
            type="button"
            :aria-pressed="!opening"
            @click="opening = false"
          >
            全程 2 秒
          </button><button
            type="button"
            :aria-pressed="opening"
            @click="opening = true"
          >
            首秒
          </button>
        </div>
      </div>
      <template v-if="report.isOk">
        <p aria-live="polite">
          <strong>{{ number.format(report.value.dps) }}</strong> DPS · 總傷害
          {{ number.format(report.value.damage) }}
        </p>
        <table>
          <thead>
            <tr>
              <th>成員</th>
              <th>傷害占比</th>
              <th>DPS</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in report.value.rows" :key="row.actor">
              <th scope="row">玩家 {{ row.actor }}</th>
              <td>
                <div class="bar">
                  <span :style="{ width: `${row.share * 100}%` }"></span>
                </div>
                {{ (row.share * 100).toFixed(1) }}%
              </td>
              <td>{{ number.format(row.dps) }}</td>
            </tr>
          </tbody>
        </table>
      </template>
      <p v-else>無法計算這段時間的傷害。</p>
    </section>
    <footer>
      切換時間範圍，查看成員的傷害占比與排名變化。此範例尚未接入 ACT 檔案。
    </footer>
  </main>
</template>
<style scoped>
:global(body) {
  margin: 0;
  background: #101419;
  color: #eef4f6;
  font:
    16px / 1.6 system-ui,
    sans-serif;
  font-variant-numeric: tabular-nums;
}
main {
  --accent: #77e3ca;
  --muted: #afbac4;
  --line: #303b44;
  max-width: 780px;
  margin: auto;
  padding: 5vh 4vw;
}
header,
.top,
.windows {
  display: flex;
  align-items: center;
  gap: 8px;
}
header {
  color: var(--accent);
  font-weight: 700;
}
small {
  margin-left: auto;
  color: var(--muted);
}
section {
  margin: 6vh 0 20px;
  padding: clamp(12px, 4vw, 40px);
  background: #191f26;
  border-radius: 16px;
}
.top {
  justify-content: space-between;
  flex-wrap: wrap;
}
h1 {
  font-size: 22px;
  margin: 0;
}
button {
  background: transparent;
  color: var(--muted);
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 0 12px;
  min-height: 44px;
  cursor: pointer;
  font: inherit;
}
button[aria-pressed="true"] {
  color: #101419;
  background: var(--accent);
}
p,
footer,
thead {
  color: var(--muted);
  font-size: 14px;
}
strong {
  color: white;
  font-size: clamp(28px, 5vw, 42px);
}
table {
  width: 100%;
  border-collapse: collapse;
  text-align: right;
}
td,
th {
  padding: 14px 0;
  border-top: 1px solid var(--line);
}
th:first-child {
  text-align: left;
}
.bar {
  display: inline-block;
  vertical-align: middle;
  width: clamp(34px, 28vw, 250px);
  margin-right: 8px;
  background: var(--line);
  border-radius: 3px;
  overflow: hidden;
}
span {
  display: block;
  height: 7px;
  background: var(--accent);
}
@media (max-width: 480px) {
  table {
    font-size: 14px;
  }
  .bar {
    width: 12vw;
  }
}
</style>
