import { readFileSync, writeFileSync } from "node:fs";
import type { Plugin } from "vite";

export const thirdPartyLicenses: Plugin = {
  name: "mneme-licenses",
  writeBundle({ dir }) {
    const root = new URL("../../", import.meta.url);
    const copied: Record<string, string[]> = {
      cactbot: ["Apache-2.0", "https://github.com/OverlayPlugin/cactbot"],
      xivanalysis: ["MIT", "https://github.com/xivanalysis/xivanalysis"],
    };
    const rows: { name: string; text?: string }[] = JSON.parse(
      readFileSync(`${dir}/licenses/dependencies.json`, "utf8"),
    );
    rows.push(
      ...[
        "@fontsource/cinzel",
        "@fontsource/dotgothic16",
        "workbox-core",
        "idb",
        ...Object.keys(copied),
      ].map((name) => ({ name })),
    );
    for (const entry of rows) {
      const source = copied[entry.name];
      const file = new URL(`node_modules/${entry.name}/package.json`, root);
      const pkg = source
        ? { version: "", license: source[0], repository: source[1] }
        : JSON.parse(readFileSync(file, "utf8"));
      const repository =
        typeof pkg.repository === "string"
          ? pkg.repository
          : pkg.repository.url;
      const licenseFile = source
        ? new URL(`licenses/${entry.name}/LICENSE`, root)
        : new URL("LICENSE", file);
      Object.assign(entry, {
        version: pkg.version,
        identifier: pkg.license,
        repository: repository
          .replace(/^git(?:\+https)?/, "https")
          .replace(/\.git$/, ""),
        text: entry.text ?? readFileSync(licenseFile, "utf8"),
      });
      if (!entry.text?.trim())
        throw new Error(`Missing licence text: ${entry.name}`);
    }
    writeFileSync(`${dir}/licenses/notices.json`, JSON.stringify(rows));
  },
};
