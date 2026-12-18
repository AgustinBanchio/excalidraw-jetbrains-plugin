// From frontend/: npx --no-install vite build --config scripts/overview/vite.config.mjs
// The result is a diagnostic bundle in build/overview-study, outside dist/.
import { cpSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import defaults from "../../vite.config.ts";

const output = resolve("../build/overview-study");
const modulePath = JSON.stringify(resolve("scripts/overview/renderer.mjs"));
const seen = new Set();

function replaceOnce(source, pattern, replacement) {
  if (source.split(pattern).length !== 2) throw new Error("Review Excalidraw overview hooks before benchmarking");
  return source.replace(pattern, () => replacement);
}

function instrument() {
  return {
    name: "overview-experiment",
    transform(source, id) {
      const file = id.replaceAll("\\", "/");
      if (file.endsWith("/src/panRaster.ts")) {
        seen.add("canvas");
        let code = replaceOnce(source, "export function paintPan(", "function drawPan(");
        code = replaceOnce(code, "ctx.drawImage(canvas, dx, dy);", "recordCopy(); ctx.drawImage(canvas, dx, dy);");
        // Use one idle timer for both isolated simplification and the combined path.
        const timer = /frame\.reset\s*=\s*window\.setTimeout\([\s\S]*?\},\s*SETTLE_MS\);/g;
        if ([...code.matchAll(timer)].length !== 1) throw new Error("Pan timer changed");
        code = code.replace(timer, "");
        return "import { studyFrame, recordCopy } from " + modulePath + ";\n" + code +
          "\nexport function paintPan(paint, inView, nonce, scene, throttle) {" +
          "studyFrame(scene, panning, fast => fast ? drawPan(paint,inView,nonce,scene,throttle) : paint(scene,throttle)," +
          " () => invalidate(scene.canvas));\n}";
      }
      if (!file.includes("/@excalidraw/excalidraw/dist/prod/") || !source.includes(".boundTextCanvas.width")) {
        return null;
      }
      // Excalidraw 0.18.1 applies opacity before its element switch. Preserve
      // that assignment, frame clipping and the unmodified export path.
      const point = /switch\((([\w$]+)\.globalAlpha=[^;]{1,140}?([\w$]+)\.elementsPendingErasure,[^;]{1,100}?),([\w$]+)\.type\)\{case"magicframe"/g;
      const matches = [...source.matchAll(point)];
      if (matches.length !== 1) throw new Error("Static element renderer changed");
      const [match, opacity, context, config, element] = matches[0];
      const preamble = source.slice(matches[0].index - 210, matches[0].index);
      const state = /([\w$]+)\.openDialog\?\.name==="elementLinkSelector"/.exec(preamble)?.[1];
      if (!state) throw new Error("Missing renderer state");
      seen.add("element");
      return "import { tryOverview } from " + modulePath + ";\n" + replaceOnce(source, match,
        opacity + ";if(tryOverview(" + [element, context, state, config].join(",") +
        '))return;switch(' + element + '.type){case"magicframe"');
    },
    closeBundle() {
      if (seen.size !== 2) throw new Error("Incomplete overview instrumentation");
      const require = createRequire(import.meta.url);
      const fonts = resolve(dirname(require.resolve("@excalidraw/excalidraw")), "fonts");
      cpSync(fonts, resolve(output, "fonts"), { recursive: true });
    }
  };
}

export default {
  ...defaults,
  plugins: [...defaults.plugins.filter(p => p.name !== "excalidraw-font-assets"), instrument()],
  build: { ...defaults.build, outDir: output }
};
