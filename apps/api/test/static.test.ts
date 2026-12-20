import { afterAll, beforeAll, expect, test } from "vitest";
import { apiServer } from "./harness";

// The Worker answers only /api/*: other paths are the static files in front of it, here a stand-in page with no
// _headers, so none of the API's own headers appear.
const server = apiServer();
let origin = "";
beforeAll(async () => {
  origin = (await server.listen()).url.origin;
}, 60_000);
afterAll(() => server.close());
const request = (url: string) => server.request(url);

test("pages outside /api/ are still served as static files", async () => {
  const page = await request(`${origin}/`);
  expect(page.status).toBe(200);
  expect(page.headers.get("Content-Type")).toContain("text/html");
  expect(page.headers.get("X-Content-Type-Options")).toBeNull();
  await page.arrayBuffer();
});

test("the test server opens no debugger port, so servers starting together cannot race for one", async () => {
  // With a debugger port, the plugin answers /__debug itself with a page linking to it.
  const debug = await request(`${origin}/__debug`);
  expect(debug.status).toBe(404);
  await debug.arrayBuffer();
});
