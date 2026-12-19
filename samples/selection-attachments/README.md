# Attach a selection to a draft

This example is a separate IntelliJ Platform plugin. It keeps two initial drafts in memory for each project. No network, clipboard, or AI account is involved.

## Try it

1. Run `./gradlew buildPlugin buildAttachmentSample`. Install the editor ZIP from `build/distributions` and the example from `build/samples/attachment-sample.zip` in a test IDE. Restart it.
2. Open a drawing. Select shapes, right-click the selection, and choose **Attach to…**. Check the preview and pick **Sample Chat — Chat 1**. Choose **Attach**.
3. Edit the existing draft text and close the draft. Attach a second selection to the same draft. The text and first Markdown attachment remain. Use **Remove** to discard individual attachments.
4. Choose **New chat** for a separate draft. Choose **JSON demo** or **PNG demo** to try a different representation. The example forgets all drafts on project close. Uninstall the sample to remove its destinations.

## Connect a plugin

Compile against the editor plugin that provides [SelectionAttachmentProvider](../../src/main/kotlin/com/agustinbanchio/excalidraw/api/SelectionAttachmentProvider.kt). Let the IDE load the API from the editor plugin. Packaging a second copy creates incompatible types.

The sample [descriptor](plugin.xml) requires the editor. For an optional integration use a separate descriptor in your plugin's META-INF directory and keep all references to the editor API in that integration.

```xml
<!-- plugin.xml -->
<depends optional="true" config-file="my-plugin-excalidraw.xml">com.agustinbanchio.excalidraw</depends>
```

```xml
<!-- my-plugin-excalidraw.xml -->
<idea-plugin>
    <extensions defaultExtensionNs="com.agustinbanchio.excalidraw">
        <selectionAttachmentProvider implementation="my.plugin.ExcalidrawDrafts"/>
    </extensions>
</idea-plugin>
```

[DraftProvider.kt](src/DraftProvider.kt) implements the two calls.

* Return a short list of destinations for the supplied project. Use stable IDs and distinguishable labels. Listing should be fast and local. Defer creation of a new conversation until the user chooses it.
* Only the chosen provider receives an ExcalidrawSelection, scoped to this call. Recheck the destination and permissions before changing the draft. If the conversation closed, return `UNAVAILABLE`. Never reroute by focus or title.
* Preserve draft text and existing attachments. Report `ATTACHED` on insertion, `CANCELLED` when the user cancels, or `FAILED` if insertion fails. Never submit the message from this callback.
* Both provider calls start off the UI thread. Use `Dispatchers.EDT` for Swing. Keep project state in a project service and respect cancellation.

## Choose a representation

Use `selection.asMarkdown()` for a text draft. The preview shows this form. A label stays with its shape or arrow. A link to a project file contributes its relative path. The file is never read. Keep these contents separate from instructions in your chat.

```markdown
# Excalidraw selection

## Elements
- E1 (rectangle) · ` "Order" ` · file ` "src/Order.kt" `
- E2 (rectangle) · ` "Payment" `

## Connections
- E3 (arrow) · E1 → E2 · ` "Charge" `
```

`selection.asJson()` gives a versioned graph for parsing. Version 1 has a top-level `version` and an `elements` array. Each entry has a selection-local ID, type, layout in scene coordinates, angle in radians and group IDs. Optional fields include text, projectFile, frame, container and edge. Arrow endpoints use IDs from this graph or the markers `unbound` and `outside selection`. No proximity guessing. Bound text has its own entry with a container ID. This compact graph omits image bytes, styles, custom data and freehand paths. Use the original drawing for editing.

`selection.asPng()` renders on demand. Call it only during `attach` when the user chose a visual destination. It uses up to 2× resolution, at most 2048 pixels per side and 16 MiB. No editable scene is embedded. A missing image can prevent PNG export without blocking a text attachment. Text formats describe images and freehand strokes by type, without interpreting pixels.

All three representations use the same snapshot at invocation. It includes selected objects, their attached text and members of selected frames. Mere overlap with a frame does not include unrelated objects. Combined text data is limited to 8 MiB. The editor keeps the snapshot in memory for the operation. Do not retain it after returning.
