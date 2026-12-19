package com.agustinbanchio.excalidraw.editor

import com.agustinbanchio.excalidraw.api.AttachResult
import com.agustinbanchio.excalidraw.api.Destination
import com.agustinbanchio.excalidraw.api.SelectionAttachmentProvider
import com.intellij.openapi.application.EDT
import com.intellij.openapi.components.Service
import com.intellij.openapi.diagnostic.thisLogger
import com.intellij.openapi.extensions.ExtensionPointName
import com.intellij.openapi.progress.ProcessCanceledException
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.ComboBox
import com.intellij.openapi.ui.DialogWrapper
import com.intellij.ui.components.JBScrollPane
import com.intellij.ui.components.JBTextArea
import com.intellij.util.ui.JBUI
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.withContext
import java.awt.BorderLayout
import java.util.concurrent.ConcurrentHashMap
import javax.swing.JComponent
import javax.swing.JPanel

internal data class AttachmentChoice(
    val provider: SelectionAttachmentProvider,
    val destination: Destination,
    val label: String,
) {
    override fun toString() = label
}

private suspend fun listChoices(
    project: Project,
    provider: SelectionAttachmentProvider,
): List<AttachmentChoice> {
    val name = provider.displayName.trim()
    val targets = provider.destinations(project)
    val ids = targets.groupingBy { it.id }.eachCount()
    return targets.mapNotNull { target ->
        if (name.isBlank() || target.label.isBlank() || target.id.isBlank() || ids[target.id] != 1) null
        else AttachmentChoice(provider, target, "$name — ${target.label.trim()}")
    }
}

internal suspend fun attachmentChoices(
    project: Project,
    providers: List<SelectionAttachmentProvider>,
    projectScope: CoroutineScope,
    busy: MutableSet<SelectionAttachmentProvider>,
): List<AttachmentChoice> = coroutineScope {
    val choices = providers.map { provider ->
        async {
            if (!busy.add(provider)) return@async emptyList()
            // Bound the await, not the plugin's code. A blocking call can ignore
            // cancellation. Keep it project-owned and never pile up more calls.
            val lookup = projectScope.async(Dispatchers.IO) {
                try {
                    listChoices(project, provider)
                } catch (e: LinkageError) {
                    // A receiver may depend on APIs absent from this IDE build.
                    provider.thisLogger().warn("Incompatible attachment provider", e)
                    emptyList()
                } catch (e: Exception) {
                    if (e !is CancellationException && e !is ProcessCanceledException) {
                        provider.thisLogger().warn("Could not list attachment destinations", e)
                    }
                    emptyList()
                }
            }
            lookup.invokeOnCompletion { busy.remove(provider) }
            try {
                withTimeoutOrNull(3_000) { lookup.await() }.orEmpty()
            } catch (e: CancellationException) {
                currentCoroutineContext().ensureActive()
                emptyList()
            } finally {
                lookup.cancel()
            }
        }
    }.awaitAll().flatten()
    val counts = choices.groupingBy { it.label }.eachCount()
    choices.map { choice ->
        if (counts[choice.label] == 1) choice
        else choice.copy(label = "${choice.label} (${choice.destination.id}, ${choice.provider.javaClass.name})")
    }
}

@Service(Service.Level.PROJECT)
internal class SelectionAttachments(private val project: Project, private val scope: CoroutineScope) {
    private val busy = ConcurrentHashMap.newKeySet<SelectionAttachmentProvider>()

    companion object {
        private val providers = ExtensionPointName.create<SelectionAttachmentProvider>(
            "com.agustinbanchio.excalidraw.selectionAttachmentProvider",
        )

        fun available(): Boolean = providers.hasAnyExtensions()
    }

    fun show(encoded: String, render: suspend () -> String, valid: () -> Boolean, notify: (String) -> Unit): Job =
        scope.launch(Dispatchers.Default) {
            val message = try {
                val snapshot = SelectionSnapshot(encoded, render)
                val choices = attachmentChoices(project, providers.extensionList, scope, busy)
                if (choices.isEmpty()) {
                    "No attachment destinations available."
                } else {
                    val choice = withContext(Dispatchers.EDT) {
                        if (!valid()) return@withContext null
                        val dialog = AttachmentDialog(project, snapshot.asMarkdown(), choices)
                        if (dialog.showAndGet() && valid()) dialog.selected else null
                    } ?: return@launch
                    when (choice.provider.attach(project, choice.destination.id, snapshot)) {
                        AttachResult.ATTACHED -> "Selection attached."
                        AttachResult.CANCELLED -> return@launch
                        AttachResult.UNAVAILABLE -> "Destination no longer available. Choose again."
                        AttachResult.FAILED -> "Could not attach the selection."
                    }
                }
            } catch (e: LinkageError) {
                thisLogger().warn("Incompatible attachment provider", e)
                "The attachment provider is incompatible with this IDE."
            } catch (e: Exception) {
                if (e is CancellationException || e is ProcessCanceledException) throw e
                thisLogger().warn("Could not attach the selection", e)
                "Could not attach the selection."
            }
            withContext(Dispatchers.EDT) { if (valid()) notify(message) }
        }
}

private class AttachmentDialog(
    project: Project,
    private val markdown: String,
    choices: List<AttachmentChoice>,
) : DialogWrapper(project) {
    private val destinations = ComboBox(choices.toTypedArray())
    val selected: AttachmentChoice get() = destinations.selectedItem as AttachmentChoice

    init {
        title = "Attach Selection"
        setOKButtonText("Attach")
        init()
    }

    override fun getPreferredFocusedComponent(): JComponent = destinations

    override fun createCenterPanel() = JPanel(BorderLayout(0, JBUI.scale(12))).apply {
        val preview = JBTextArea(markdown).apply {
            isEditable = false
            lineWrap = true
            wrapStyleWord = true
            caretPosition = 0
            border = JBUI.Borders.empty(8)
        }
        add(JBScrollPane(preview).apply { preferredSize = JBUI.size(500, 220) }, BorderLayout.CENTER)
        add(destinations, BorderLayout.SOUTH)
    }
}
