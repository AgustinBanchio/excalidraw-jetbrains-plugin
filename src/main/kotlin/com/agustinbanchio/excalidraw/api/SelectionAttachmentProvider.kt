package com.agustinbanchio.excalidraw.api

import com.intellij.openapi.project.Project

/** Snapshot of one selection. Consume inside attach(), never retain the handle. */
interface ExcalidrawSelection {
    /** Default attachment. Labels, project paths, groups and explicit connections. */
    fun asMarkdown(): String

    /** Versioned selection graph with layout. No original file, image bytes, or private metadata. */
    fun asJson(): String

    /**
     * Optional raster of the same snapshot. Request only for a visual destination.
     * @throws java.io.IOException if the image is unavailable, invalid or times out.
     * Coroutine cancellation propagates to the caller.
     */
    suspend fun asPng(): ByteArray
}

/**
 * Register under com.agustinbanchio.excalidraw.selectionAttachmentProvider.
 * An application-level extension must not retain projects or conversations.
 * Both suspending methods start on a background dispatcher. Switch to EDT for UI.
 */
interface SelectionAttachmentProvider {
    val displayName: String

    /**
     * Return local choices without starting a conversation. Suspend cooperatively.
     * The editor skips failed lookups and cancels discovery after three seconds per provider.
     */
    suspend fun destinations(project: Project): List<Destination>

    /**
     * Append to the chosen draft without submitting it or replacing its text.
     * Resolve the exact window/chat again before insertion. If gone, return UNAVAILABLE.
     * Do not substitute the focused chat. Return ATTACHED after insertion only.
     */
    suspend fun attach(project: Project, destinationId: String, selection: ExcalidrawSelection): AttachResult
}

/** [id] must be unique within the provider and project, stable during selection and safe to show for duplicate labels. */
data class Destination(val id: String, val label: String)

enum class AttachResult { ATTACHED, CANCELLED, UNAVAILABLE, FAILED }
