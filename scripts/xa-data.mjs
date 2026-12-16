// Loads xivanalysis ACTIONS and STATUSES (MIT) as the site sees them for one game patch: the root data with every
// layer up to that patch applied by xivanalysis's own applyLayer. Bundles the TypeScript with esbuild.

import { join } from "node:path";
import { build } from "esbuild";

// src: the xivanalysis src directory; patch: the game patch, such as "7.3".
export async function loadXaData(src, patch) {
  const entry = `
import {applyLayer} from 'data/layer'
import {root as actions} from 'data/ACTIONS/root'
import {layers as actionLayers} from 'data/ACTIONS/layers'
import {root as statuses} from 'data/STATUSES/root'
import {layers as statusLayers} from 'data/STATUSES/layers'
export const data = (wanted) => {
  const upTo = (layers) => layers.filter((l) => Number(l.patch) <= wanted)
  return {
    actions: upTo(actionLayers).reduce(applyLayer, actions),
    statuses: upTo(statusLayers).reduce(applyLayer, statuses),
    patches: [...actionLayers, ...statusLayers].map((l) => l.patch),
  }
}`;
  const out = await build({
    stdin: { contents: entry, resolveDir: src, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    logLevel: "silent",
    tsconfig: join(src, "../tsconfig.json"),
    // Packages (lodash, lingui, react) are only reached through helpers the data does not call: stub them.
    plugins: [
      {
        name: "stub-packages",
        setup(b) {
          b.onResolve({ filter: /^(?:lodash|@lingui|react)/ }, (args) => ({
            path: args.path,
            namespace: "stub",
          }));
          b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
            contents: "module.exports = new Proxy({}, { get: () => () => '' })",
            loader: "js",
          }));
        },
      },
    ],
  });
  const code = out.outputFiles[0]?.text ?? "";
  const mod = await import(
    `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`
  );
  const wanted = Number(patch);
  const result = mod.data(wanted);
  if (!result.patches.some((p) => Number(p) === wanted))
    throw new Error(`no xivanalysis layer for patch ${patch}`);
  return result;
}
