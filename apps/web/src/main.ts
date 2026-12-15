import { createApp } from "vue";
import App from "./App.vue";
import { i18n, pickLocale, readLocale, setLocale } from "./i18n";
import { localStore } from "./theme";
import "./theme.css";
import "./ui.css";

// Info tips use the Popover API; older browsers get the polyfill, loaded only there.
if (!Object.hasOwn(HTMLElement.prototype, "popover"))
  void import("@oddbird/popover-polyfill");

// The page mounts once the chosen language's messages are in, so it never flashes another language.
const choice = readLocale(localStore);
const app = createApp(App).use(i18n);
setLocale(choice === "auto" ? pickLocale(navigator.languages) : choice).finally(
  () => app.mount("#app"),
);
