import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

// apps/web builds the site; this project builds the Worker and deploys that build as its static files.
export default defineConfig({
  publicDir: "../web/dist",
  plugins: [cloudflare()],
});
