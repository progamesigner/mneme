// Set by vite.config.ts from apps/web/package.json and the built commit.
declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;

// SemVer with the short commit as build metadata (after +, so it does not change version order).
export const versionLabel = (version: string, commit: string) =>
  commit ? `v${version}+${commit.slice(0, 7)}` : `v${version}`;

// Empty where the build values are not defined (tests run from the root config).
export const APP_VERSION =
  typeof __APP_VERSION__ === "string"
    ? versionLabel(__APP_VERSION__, __APP_COMMIT__)
    : "";
