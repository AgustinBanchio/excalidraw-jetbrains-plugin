import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { createReadStream, cpSync, existsSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

function excalidrawFontsDir() {
  const packageRoot = dirname(dirname(dirname(require.resolve("@excalidraw/excalidraw"))));
  return resolve(packageRoot, "dist/prod/fonts");
}

function serveFontAsset(url: string | undefined, response: any, next: () => void) {
  if (!url?.startsWith("/fonts/")) {
    next();
    return;
  }

  let relativePath: string;
  try {
    relativePath = decodeURIComponent(url.slice("/fonts/".length).split(/[?#]/, 1)[0]);
  } catch {
    response.statusCode = 400;
    response.end("Bad font request");
    return;
  }

  if (!relativePath || relativePath.includes("\\") || relativePath.split("/").includes("..")) {
    response.statusCode = 404;
    response.end("Font not found");
    return;
  }

  const fontsDir = excalidrawFontsDir();
  const filePath = resolve(fontsDir, relativePath);
  if (!filePath.startsWith(fontsDir) || !filePath.endsWith(".woff2") || !existsSync(filePath) || !statSync(filePath).isFile()) {
    response.statusCode = 404;
    response.end("Font not found");
    return;
  }

  response.setHeader("Content-Type", "font/woff2");
  response.setHeader("Cache-Control", "no-cache");
  createReadStream(filePath).pipe(response);
}

function excalidrawFontAssets() {
  return {
    name: "excalidraw-font-assets",
    configureServer(server: any) {
      server.middlewares.use((request: any, response: any, next: () => void) => {
        serveFontAsset(request.url, response, next);
      });
    },
    configurePreviewServer(server: any) {
      server.middlewares.use((request: any, response: any, next: () => void) => {
        serveFontAsset(request.url, response, next);
      });
    },
    closeBundle() {
      const source = excalidrawFontsDir();
      const target = resolve("dist/fonts");

      if (!existsSync(source)) {
        throw new Error(`Could not find Excalidraw font assets at ${source}`);
      }

      cpSync(source, target, { recursive: true });
    }
  };
}

// Excalidraw 0.18.1 drops every shape on window resize, even when the backing
// pixel ratio stays the same. Keep its layout and breakpoint updates intact.
function excalidrawResizeCache() {
  return {
    name: "excalidraw-resize-cache",
    transform(code: string, id: string) {
      if (!/\/@excalidraw\/excalidraw\/dist\/(dev|prod)\/index\.js$/.test(id.replaceAll("\\", "/"))) {
        return null;
      }

      // The production package minifies the field initializer and cache names.
      const handler = /[\w$]+\(this,\s*"onResize",\s*[\w$]+\(\(\)\s*=>\s*\{\s*/;
      const registration = handler.exec(code);
      const start = registration && registration.index + registration[0].length;
      const end = code.indexOf("this.refreshViewportBreakpoints()", start ?? 0);
      const invalidate = code.slice(start ?? 0, end).trim();
      if (!registration || !/^this\.scene\.getElementsIncludingDeleted\(\)\.forEach\([^;,\n]+\.delete\(\w+\)\)[;,]$/.test(invalidate)) {
        throw new Error("Excalidraw resize handler changed. Review the shape cache optimization.");
      }

      const patched = code.slice(0, registration.index) +
        "this.resizePixelRatio = window.devicePixelRatio;\n" +
        registration[0] +
        `if (this.resizePixelRatio !== window.devicePixelRatio) {
          this.resizePixelRatio = window.devicePixelRatio;
          ${invalidate.slice(0, -1)};
        }
        ` + code.slice(end);

      // Excalidraw 0.18.1 exposes neither the static scene renderer nor its culler.
      const call = /([\w$]+)\(\s*\{\s*canvas(?:\s*:\s*[\w$]+)?,\s*rc:\s*([\w$]+)\.rc,\s*scale:\s*[\w$]+\.scale,/;
      const paint = call.exec(patched);
      const culler = /for\s*\(\s*(?:let|const)\s+[\w$]+\s+of\s+[\w$]+\.values\(\)\s*\)\s*(?:\{\s*if\s*\(\s*)?([\w$]+)\(\s*[\w$]+,\s*[\w$]+,\s*[\w$]+,\s*\{\s*zoom\b/.exec(patched);
      if (!paint || !culler) throw new Error("Cannot locate static canvas paint or culling.");
      const module = JSON.stringify(resolve("src/panRaster.ts"));
      return "import { paintPan as __paintPan } from " + module + ";\n" +
        patched.slice(0, paint.index) +
        "__paintPan(" + paint[1] + "," + culler[1] + "," + paint[2] + ".sceneNonce," +
        patched.slice(paint.index + paint[1].length + 1);
    }
  };
}

// Guard the private hooks against renderer changes when upgrading Excalidraw.
function excalidrawRasterCache() {
  const helper = JSON.stringify(resolve("src/elementRasters.ts"));
  return {
    name: "excalidraw-raster-cache",
    transform(code: string, id: string) {
      if (!/\/@excalidraw\/excalidraw\/dist\/(dev|prod)\/[^/]+\.js$/.test(id.replaceAll("\\", "/"))) return null;
      const file = id.replaceAll("\\", "/");
      if (file.endsWith("/index.js")) {
        const mount = "this.scene.onUpdate(this.triggerRender)";
        const unmount = "this.renderer.destroy()";
        if (code.split(mount).length !== 2 || code.split(unmount).length !== 2) {
          throw new Error("Excalidraw editor lifecycle changed. Check canvas recovery.");
        }
        return "import { watchSceneCanvases as __watchCanvases } from " + helper + ";\n" + code
          .replace(mount, "(" + mount + ",this.detachCanvasWatcher=__watchCanvases(this))")
          .replace(unmount, "(this.detachCanvasWatcher?.()," + unmount + ")");
      }

      if (!code.includes(".boundTextCanvas.width")) return null;
      const cache = /([\w$]+)\s*=\s*(?:\/\* @__PURE__ \*\/\s*)?new WeakMap(?:\(\))?(?=[,;][\s\S]{1,250}?\1\.get\([\w$]+\)[\s\S]{1,120}?\.zoomValue)/g;
      const matches = [...code.matchAll(cache)];
      const name = matches[0]?.[1];
      // The minified build returns the new entry via a comma expression.
      const call = file.includes("/dev/")
        ? /([\w$]+)\.set\(([\w$]+),\s*([\w$]+)\);\s*return \3;/g
        : /\(([\w$]+)\.set\(([\w$]+),([\w$]+)\),\3\)/g;
      const writes = [...code.matchAll(call)].filter(match => match[1] === name);
      if (matches.length !== 1 || writes.length !== 1) {
        throw new Error("Excalidraw element cache changed. Check raster ownership.");
      }
      // Only drawElementFromCanvas's labelled arrow branch reads this surface.
      const label = /([\w$]+)\s*=\s*document\.createElement\("canvas"\)[,;]\s*(?:const )?([\w$]+)\s*=\s*\1\.getContext\("2d"\);\s*if\s*\(([\w$]+\([\w$]+\)\s*&&\s*[\w$]+)\)\s*\{/g;
      const allocations = [...code.matchAll(label)];
      if (allocations.length !== 1) throw new Error("Excalidraw arrow label allocation changed.");
      const [allocation, canvas, context, condition] = allocations[0];
      const lazy = canvas + "=(" + condition + ')?document.createElement("canvas"):null;' +
        "if(" + canvas + "){const " + context + "=" + canvas + '.getContext("2d");';
      const [write, , key, value] = writes[0];
      const result = name + ".commitRaster(" + key + "," + value + ")";
      return "import { elementRasters as __elementRasters } from " + helper + ";\n" +
        code.replace(allocation, lazy).replace(cache, "$1=__elementRasters")
          .replace(write, file.includes("/dev/") ? "return " + result + ";" : result);
    }
  };
}

// Excalidraw 0.18.1 builds its own context menu inside JCEF.
function selectionAttachments() {
  return {
    name: "excalidraw-selection-attachments",
    transform(code: string, id: string) {
      if (!/\/@excalidraw\/excalidraw\/dist\/(dev|prod)\/index\.js$/.test(id.replaceAll("\\", "/"))) return null;
      const menu = /items:\s*this\.getContextMenuItems\(([\w$]+)\)/g;
      const label = /([\w$]+)\(([\w$]+)\.label\)(?=[\s\S]{0,950}?"context-menu-item__label")/g;
      if (code.match(menu)?.length !== 1 || code.match(label)?.length !== 1) {
        throw new Error("Excalidraw context menu changed. Review selection attachments.");
      }
      return code.replace(menu, (_, type) =>
        `items:window.excalidrawPlugin?.selectionMenu?.(${type},this.getContextMenuItems(${type})) ?? this.getContextMenuItems(${type})`
      ).replace(label, (original, _, action) =>
        `(${action}.name==="attachSelection"?${action}.label:${original})`
      );
    }
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), excalidrawFontAssets(), excalidrawResizeCache(), excalidrawRasterCache(), selectionAttachments()],
  optimizeDeps: {
    // Keep the native pan scope shared between the app and renderer in dev.
    rolldownOptions: {
      plugins: [
        excalidrawResizeCache(),
        excalidrawRasterCache(),
        selectionAttachments(),
        {
          name: "shared-pan-raster",
          resolveId(id: string) {
            if (id === resolve("src/panRaster.ts")) {
              return { id: "/src/panRaster.ts", external: true };
            }
          }
        }
      ]
    }
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    chunkSizeWarningLimit: 2500
  }
});
