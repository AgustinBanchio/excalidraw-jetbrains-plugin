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

      return code.slice(0, registration.index) +
        "this.resizePixelRatio = window.devicePixelRatio;\n" +
        registration[0] +
        `if (this.resizePixelRatio !== window.devicePixelRatio) {
          this.resizePixelRatio = window.devicePixelRatio;
          ${invalidate.slice(0, -1)};
        }
        ` + code.slice(end);
    }
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), excalidrawFontAssets(), excalidrawResizeCache()],
  optimizeDeps: {
    rolldownOptions: { plugins: [excalidrawResizeCache()] }
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    chunkSizeWarningLimit: 2500
  }
});
