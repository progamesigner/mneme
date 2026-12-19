import { expect, test } from "vitest";
import { contentSecurityPolicy, OTHER_ORIGINS } from "./csp";

const directives = (policy: string) =>
  new Map(
    policy.split(";").map((d) => {
      const [name = "", ...sources] = d.trim().split(/\s+/);
      return [name, sources] as const;
    }),
  );

// requests.test.ts checks the page's code against OTHER_ORIGINS; the policy lets the browser reach those and no more.
test("the policy allows the same other sites that requests.test.ts allows, and nothing else", () => {
  const policy = directives(contentSecurityPolicy("<script>x</script>"));
  const sites = new Set(
    [...policy.values()].flat().filter((s) => /^[a-z]+:\/\//.test(s)),
  );
  expect([...sites]).toEqual([...OTHER_ORIGINS]);
  expect(policy.get("default-src")).toEqual(["'self'"]);
  expect(policy.get("img-src")).toEqual(["'self'", ...OTHER_ORIGINS]);
  expect(policy.get("connect-src")).toEqual(["'self'", ...OTHER_ORIGINS]);
  expect(policy.get("frame-ancestors")).toEqual(["'none'"]);
  expect(policy.get("base-uri")).toEqual(["'none'"]);
  expect(policy.get("form-action")).toEqual(["'none'"]);
});
