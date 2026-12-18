# Excalidraw Editor for JetBrains IDEs

An unofficial, free, open-source JetBrains IDE plugin for opening and editing
`.excalidraw`, `.excalidraw.svg`, and `.excalidraw.png` drawings without leaving the IDE.

The plugin registers the `.excalidraw` file type and opens drawings in a custom
JCEF-backed editor tab. It bundles the official Excalidraw React component,
loads drawing JSON or an image's embedded scene, and saves canvas changes through
the IDE. SVG/PNG drawings remain displayable images with editable scene data.

This repository is a modern Kotlin implementation built with the IntelliJ
Platform Gradle Plugin 2.x. It is not a fork of an older Excalidraw plugin.

## Features

- Open and edit `.excalidraw`, `.excalidraw.svg`, and `.excalidraw.png` files.
- Include editable SVG/PNG drawings directly in Markdown; saving updates the image.
- Create Excalidraw drawings from the IDE's New menu.
- Create initialized Excalidraw scratch files.
- Use the familiar Excalidraw canvas and drawing tools.
- Link project files by dragging them from the Project view onto a drawing.
- Load drawings created by Excalidraw and other compatible editors.
- Sync canvas changes into the IDE document automatically.
- Save through `Ctrl+S` / `Cmd+S`, Save All, or normal IDE autosave.
- Remember the last manually selected Excalidraw theme for new drawings.
- Keep drawings local, portable, and version-control friendly.
- Run without a cloud account.

Canvas changes are sent to the IDE document after a short debounce. They become
persisted on disk when the IDE saves the document.

Existing drawings keep their saved light or dark theme. When a drawing has no
saved theme, the editor uses the last theme manually selected in Excalidraw.
Before a theme has been selected, new drawings follow the IDE appearance. The
preference is stored in the user's IDE settings and shared across projects.

## Compatibility

Only one installed plugin should register the `.excalidraw` file type. Disable
or uninstall other Excalidraw editor plugins before enabling this plugin to
avoid file-type and editor conflicts.

The plugin requires JetBrains Platform build `253.29346`, corresponding to
JetBrains IDEs version `2025.3.1`, or newer. No upper build limit is declared.
Compatibility with newer IDE releases should be checked with Plugin Verifier
before publishing each release.

The embedded editor requires a JetBrains Runtime with JCEF, which is included
with normal JetBrains IDE installations.

JetBrains Marketplace determines the supported-product list from the declared
IntelliJ Platform modules. JetBrains Gateway itself is not supported because it
does not provide the general language module used by the file type integration;
remote-development hosts and JetBrains Client are listed separately by
Marketplace.

## Editable SVG and PNG drawings

Open a file ending in `.excalidraw.svg` or `.excalidraw.png` to edit its embedded
Excalidraw scene. Edits automatically save both the rendered image and its editable
data in that same file after a short debounce. Save and Save All also flush pending
edits immediately. No companion JSON file or manual export
is needed:

```markdown
![Architecture](./architecture.excalidraw.svg)
```

Use **New → Excalidraw SVG** or **New → Excalidraw PNG** to create
a drawing. New files start empty and become valid images on their first save.
You can also rename a closed `.excalidraw` JSON drawing to either image extension,
then open and save it to convert it. Ordinary images without embedded scene data
cannot be edited as Excalidraw shapes; opening an invalid drawing does not overwrite it.

Automatic image saves use a light rendering with the scene background included;
PNG uses 1× scale. The IDE's display theme does not select the image's theme.
The Excalidraw export dialog remains available for manual exports with other options.
Image rendering finishes before a tab or project closes; if saving fails, the
editor offers to keep editing or explicitly discard the changes.

The [VS Code examples](samples/vscode/README.md) include both formats and a Markdown
preview. Copy them before testing. After saving an edit, reopen the file and refresh
the Markdown preview to check both representations. PNG has binary Git diffs;
SVG is text, although its embedded scene is encoded.

Browser tests exercise the actual Excalidraw renderer and editor using these files:

```bash
cd frontend
npm ci
npx playwright install chromium
npm run test:images
```

## Current Stack

- Kotlin `2.5.0`, compiled with JetBrains Runtime 25 (with JCEF) to Java 21 bytecode.
- Gradle `9.9.3`.
- IntelliJ Platform Gradle Plugin `2.20.1`.
- IntelliJ IDEA `2026.2.6` as the default development platform.
- JCEF for the embedded web editor.
- Excalidraw `0.18.1`.
- React `19.3.1`.
- Vite `8.4.2` and Vitest `5.1.2`.
- TypeScript `7.0.2`.
- MIT license.

Frontend dependencies are pinned in `frontend/package.json` and
`frontend/package-lock.json`. Narrow npm overrides keep Excalidraw transitive
dependencies compatible with React 19 and address known vulnerabilities.
Mermaid, its parser, Nano ID, and Immutable stay on the compatible release lines
used by Excalidraw. DOMPurify and KaTeX are pinned to patched versions.
CI audits both production and development dependencies.

The installed IDE supplies JCEF and the Java runtime. Keep the IDE and its
bundled JetBrains Runtime updated to receive their security fixes; updating
this plugin does not replace the host runtime.

## How It Works

1. `plugin.xml` registers the `.excalidraw` file type and
   `ExcalidrawFileEditorProvider`.
2. Opening a drawing creates `ExcalidrawFileEditor` and a `JBCefBrowser`.
3. The editor browser's own resource request handler serves the bundled Vite
   build from `https://excalidraw-jetbrains-plugin/index.html`. This also works
   in Remote Development, and other JCEF browsers in the IDE cannot load it.
4. The editor restricts navigation and its privileged Kotlin bridge to that
   bundled origin.
5. The resource handler adapts at runtime to the JCEF API provided by the
   installed IDE, including upcoming platform versions.
6. Kotlin sends the drawing contents and format to the React app.
7. React imports the JSON or embedded scene and sends debounced changes back to Kotlin.
8. JSON and SVG use IDE text documents. PNG uses a binary buffer and VFS writes.
   Image exports always embed scene data, and save/close hooks await the latest export.

The frontend is built during Gradle resource processing and bundled inside the
plugin ZIP. Generated `frontend/dist` files are not committed.

The bundled frontend also includes the font assets shipped with
`@excalidraw/excalidraw`. Excalidraw loads some drawing fonts at runtime for
font subsetting, so the plugin serves those files from its own JCEF origin
instead of allowing external font fetches.

## Requirements

- JDK 25 to run Gradle. Compilation uses JetBrains Runtime 25 with JCEF;
  Gradle downloads this toolchain automatically if it is not installed.
- Node.js `22.12+` (22.x), `24.x`, or `26+`; CI uses `24.24.0` from `.node-version`.
- npm.
- The Gradle wrapper included in this repository.

If Java is not on `PATH`, set `JAVA_HOME` before running Gradle.

Windows PowerShell:

```powershell
$env:JAVA_HOME='<path-to-jbr-25>'
$env:Path="$env:JAVA_HOME\bin;$env:Path"
```

macOS or Linux:

```bash
export JAVA_HOME="<path-to-jbr-25>"
export PATH="$JAVA_HOME/bin:$PATH"
```

## Repository Structure

- `src/main/kotlin/com/agustinbanchio/excalidraw` - Kotlin plugin source.
- `src/main/resources/META-INF/plugin.xml` - plugin descriptor and Marketplace
  description.
- `src/main/resources/META-INF/pluginIcon*.svg` - light and dark plugin icons.
- `src/main/resources/icons` - `.excalidraw` file type icon.
- `src/main/resources/fileTemplates/internal` - blank drawing template used by
  new files and scratch files.
- `frontend` - Vite, React, and Excalidraw frontend.
- `samples/hello.excalidraw` - sample drawing for manual testing.
- `samples/vscode` - editable SVG and PNG examples, also used by the browser tests.
- `.github/workflows/build.yml` - CI build, tests, dependency audit, and Plugin
  Verifier.

## Run in a Sandbox IDE

macOS or Linux:

```bash
./gradlew runIde
```

Windows PowerShell:

```powershell
.\gradlew.bat runIde
```

Gradle runs `npm ci`, builds the frontend, bundles it into the plugin resources,
and launches an isolated development IDE with the plugin installed.

In the sandbox IDE:

1. Open this repository folder.
2. Open `samples/hello.excalidraw`.
3. Edit the drawing.
4. Press `Ctrl+S` or `Cmd+S`.
5. Close and reopen the file to confirm the changes persisted.

The sandbox IDE uses separate settings and installed plugins from your normal
IDE.

## Frontend Development

Run the frontend by itself for faster React and Excalidraw UI iteration:

```bash
cd frontend
npm install
npm run dev
```

The standalone Vite app does not have the IntelliJ bridge. Plugin builds use
`npm ci` and the committed lockfile.

After changing dependencies, update the lockfile and verify the frontend:

```bash
cd frontend
npm outdated
npm audit
npm run licenses
npm run build
```

`npm run licenses` regenerates the committed `THIRD_PARTY_NOTICES.md` from
the locked production dependency graph. Gradle's `check` task verifies that
the notice remains current.

`npm run fonts:check` verifies that every runtime Excalidraw font referenced by
the built JavaScript exists in `frontend/dist/fonts` and that the CSP allows the
same-origin font fetches Excalidraw performs internally.

### Upgrading Excalidraw

`frontend/vite.config.ts` patches Excalidraw's bundled code at build time, and
some frontend code relies on its internals. The patches fail the build when the
code they look for changes. After an upgrade, review each of these:

- Window resize: `excalidrawResizeCache` keeps cached shapes when the pixel
  ratio stays the same. Resize the editor on a large drawing.
- Shape canvases: `excalidrawRasterCache` and `src/elementRasters.ts` free
  replaced shape canvases, create label canvases only for labelled arrows, and
  redraw after the browser drops a canvas. `npm run test:images` covers this.
- Pans: `excalidrawResizeCache` also wraps the static canvas paint for
  `src/panRaster.ts`, which shifts the canvas during trackpad pans and mirrors
  Excalidraw's canvas padding. `npm run test:images` covers this.
- Fonts: `excalidrawFontAssets` copies `dist/prod/fonts`. Run
  `npm run fonts:check`.
- Saved settings: `src/scenePersistence.ts` lists the app state fields
  Excalidraw saves in JSON.
- Shortcuts: `src/keyCode.ts` fills in `KeyboardEvent.code`, which Excalidraw's
  shortcuts match on.
- Theme: the `theme` prop in `src/app.tsx` stops actions that don't return a
  theme from switching to light mode.

## Debugging JCEF Console Output

The plugin can forward JCEF console messages from the embedded editor to the IDE
log for debugging Marketplace or installed-plugin issues. Enable it with either
of these before launching the IDE:

```bash
export EXCALIDRAW_PLUGIN_DEBUG=true
```

or add this VM option:

```text
-Dexcalidraw.plugin.debug=true
```

Console messages are written to the IDE log with the `Excalidraw JCEF console`
prefix. Leave this disabled for normal use.

## Profiling the Embedded Editor

The frontend can be profiled with Chromium DevTools because it runs in JCEF.
Set the `ide.browser.jcef.debug.port` registry key to an available port such as
`9222`, restart the IDE, and attach Chrome DevTools or an IntelliJ
JavaScript/Chrome debug configuration to that port. JetBrains also documents an
embedded **Open DevTools** context-menu action for internal mode when
`ide.browser.jcef.contextMenu.devTools.enabled` is enabled.

In the DevTools **Performance** panel, record an idle period followed by a long
drag, freehand stroke, and trackpad pan/zoom. The useful checks are:

- idle recordings should contain no recurring plugin serialization or bridge
  work;
- `serializeScene` / `serializeAsJSON` should run after the interaction settles
  or a pointer is released, rather than once per rendered frame;
- JCEF callback work should occur once per coalesced scene revision, with large
  documents split into transfer chunks only at that point;
- the Rendering panel's FPS meter can distinguish canvas rendering cost from
  bridge or serialization cost.

The plugin does not disable Chromium GPU acceleration. GPU availability and
off-screen/out-of-process rendering are controlled by the JetBrains runtime and
the IDE's JCEF registry settings. Keep those settings at their defaults when
profiling unless comparing a suspected platform-specific JCEF issue.

## Build and Install Locally

Build the installable plugin ZIP:

```bash
./gradlew buildPlugin
```

On Windows, use `.\gradlew.bat buildPlugin`. The ZIP is written to
`build/distributions`.

To install it in a regular JetBrains IDE:

1. Open **Settings | Plugins**.
2. Open the gear menu and choose **Install Plugin from Disk...**.
3. Select the generated ZIP.
4. Restart the IDE to activate the plugin.

## Sign the Plugin

Signing is configured through environment variables. Set `PLUGIN_SIGNING_DIR`
to a directory outside the repository containing:

```text
chain.crt
private.pem
```

The private key must be encrypted. On Windows PowerShell:

```powershell
$env:PLUGIN_SIGNING_DIR='<path-to-signing-directory>'

$securePassword = Read-Host 'Private key password' -AsSecureString
$env:PRIVATE_KEY_PASSWORD = [System.Net.NetworkCredential]::new('', $securePassword).Password

.\gradlew.bat signPlugin
.\gradlew.bat verifyPluginSignature

Remove-Item Env:PRIVATE_KEY_PASSWORD
Remove-Item Env:PLUGIN_SIGNING_DIR
```

The signed ZIP is written under `build/distributions`. Never commit private
keys, certificates, passwords, or signing environment variables. Keep a secure
backup of the private key and password so future releases use the same signing
identity.

## Verify a Release

Before publishing:

```bash
cd frontend
npm outdated
npm audit
npm run test:images
cd ..
./gradlew check buildPlugin verifyPlugin
```

Plugin Verifier checks the built plugin against several IDE releases, from the
minimum supported version to the newest one. `platformVersion` in
`gradle.properties` is only the version the plugin is compiled against.

To try compiling against a newer JetBrains Platform release without changing
`gradle.properties`, override `platformVersion`:

```bash
./gradlew verifyPlugin -PplatformVersion=2026.3
```

On Windows PowerShell, quote the property argument:

```powershell
.\gradlew.bat verifyPlugin '-PplatformVersion=2026.3'
```

Compiling against 2026.3 currently fails verification on older IDEs, because
Kotlin generates a call to a method that only exists from 2026.3.

The development target can also be changed from IntelliJ IDEA to GoLand:

```powershell
.\gradlew.bat verifyPlugin '-PplatformProduct=goland' '-PplatformVersion=2026.1.4'
```

For a signed release, also run `./gradlew verifyPluginSignature`.

Expected results:

- `npm outdated` lists only updates held back on purpose, such as releases less
  than a week old.
- `npm audit` reports zero vulnerabilities across production and development dependencies.
- Frontend and plugin builds succeed.
- Plugin Verifier reports compatibility with every IDE version it checks.
- Signature verification succeeds for the signed ZIP.

## Version and Publish

The plugin is published on
[JetBrains Marketplace](https://plugins.jetbrains.com/plugin/32029-excalidraw-editor).

The plugin version is set in `build.gradle.kts`. The generated ZIP filename and
Marketplace version are derived from that value. Use semantic versioning and
keep the version in `frontend/package.json` and `frontend/package-lock.json` the
same.

To publish a new version:

1. Update the version and the release notes (`change-notes` in `plugin.xml`).
2. Complete the release verification steps.
3. Build and sign the plugin.
4. Create a GitHub release with the signed ZIP from `build/distributions`.
5. Upload the same ZIP to the plugin's JetBrains Marketplace page.

The Marketplace description comes directly from
`src/main/resources/META-INF/plugin.xml`. Plugin and file type icons use the
official Excalidraw favicon with attribution in `THIRD_PARTY_NOTICES.md`.
`LICENSE` and `THIRD_PARTY_NOTICES.md` are bundled into the distributed plugin.

Automated Marketplace publishing with `publishPlugin` is not configured yet. It
can be added using a JetBrains Marketplace personal access token stored outside
the repository.

See JetBrains' official
[Publishing a Plugin](https://plugins.jetbrains.com/docs/intellij/publishing-plugin.html)
and
[Plugin Signing](https://plugins.jetbrains.com/docs/intellij/plugin-signing.html)
documentation for the current Marketplace process.

## Current Scope

Included:

- `.excalidraw` file type registration and editing of `.excalidraw.svg` / `.excalidraw.png` images.
- New drawing and scratch file creation.
- JCEF-backed custom file editor.
- Bundled current Excalidraw React frontend.
- Kotlin-to-JavaScript and JavaScript-to-Kotlin bridge.
- Initial file loading, scene synchronization, and IDE document saving.
- Marketplace description, icons, and environment-based plugin signing.
- Origin-restricted JCEF navigation and Kotlin bridge access.

Not included as plugin-specific integrations:

- Excalidraw cloud sync or collaboration.
- Custom image export actions.
- Automated Marketplace publishing.

## License and Attribution

This project is licensed under the MIT License. See `LICENSE`.

The plugin uses the current official Excalidraw favicon from the active
`excalidraw/excalidraw` repository. Excalidraw and its favicon are MIT licensed;
see `THIRD_PARTY_NOTICES.md`.

This is an unofficial community plugin and is not endorsed by or affiliated
with Excalidraw.
