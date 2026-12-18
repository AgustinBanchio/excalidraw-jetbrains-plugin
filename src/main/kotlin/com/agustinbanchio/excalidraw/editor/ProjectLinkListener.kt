package com.agustinbanchio.excalidraw.editor

import com.agustinbanchio.excalidraw.file.ExcalidrawFileType
import com.intellij.openapi.application.EDT
import com.intellij.openapi.application.readAction
import com.intellij.openapi.application.smartReadAction
import com.intellij.openapi.command.WriteCommandAction
import com.intellij.openapi.components.Service
import com.intellij.openapi.components.service
import com.intellij.openapi.diagnostic.thisLogger
import com.intellij.openapi.fileEditor.FileDocumentManager
import com.intellij.openapi.fileEditor.FileEditorManager
import com.intellij.openapi.progress.ProcessCanceledException
import com.intellij.openapi.project.Project
import com.intellij.openapi.roots.ProjectFileIndex
import com.intellij.openapi.vfs.VFileProperty
import com.intellij.openapi.vfs.VirtualFile
import com.intellij.openapi.vfs.newvfs.BulkFileListener
import com.intellij.openapi.vfs.newvfs.events.VFileEvent
import com.intellij.openapi.vfs.newvfs.events.VFileMoveEvent
import com.intellij.openapi.vfs.newvfs.events.VFilePropertyChangeEvent
import com.intellij.psi.search.FileTypeIndex
import com.intellij.psi.search.GlobalSearchScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.WeakHashMap

internal class ProjectLinkListener(private val project: Project) : BulkFileListener {
    override fun after(events: List<VFileEvent>) {
        if (project.isDisposed) return
        val root = project.basePath?.trimEnd('/')?.plus("/") ?: return
        val moves = events.mapNotNull { event ->
            if (event.isFromRefresh) return@mapNotNull null
            val oldPath = when (event) {
                is VFileMoveEvent -> event.oldPath
                is VFilePropertyChangeEvent -> if (event.isRename) event.oldPath else return@mapNotNull null
                else -> return@mapNotNull null
            }
            val file = event.file ?: return@mapNotNull null
            if (!file.isValid || !file.isInLocalFileSystem || !oldPath.startsWith(root) || !file.path.startsWith(root) ||
                !ProjectFileIndex.getInstance(project).isInContent(file)) return@mapNotNull null
            val from = oldPath.removePrefix(root)
            val to = file.path.removePrefix(root)
            if (from == to || !validProjectPath(from) || !validProjectPath(to)) return@mapNotNull null
            ProjectMove(from, to, file.isDirectory)
        }
        if (moves.isNotEmpty()) project.service<ProjectLinkUpdates>().enqueue(moves)
    }
}

@Service(Service.Level.PROJECT)
internal class ProjectLinkUpdates(private val project: Project, scope: CoroutineScope) {
    private val queue = Channel<List<ProjectMove>>(Channel.UNLIMITED)

    // Only the queue consumer accesses this cache. A new VFS stamp or an
    // unsaved document invalidates a negative result.
    private val unlinked = WeakHashMap<VirtualFile, Long>()

    init {
        scope.launch(Dispatchers.Default) {
            for (batch in queue) {
                val moves = batch.toMutableList()
                while (true) moves.addAll(queue.tryReceive().getOrNull() ?: break)
                try {
                    update(moves)
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (failure: Exception) {
                    if (failure !is ProcessCanceledException) thisLogger().warn("Could not update project links", failure)
                }
            }
        }
    }

    fun enqueue(moves: List<ProjectMove>) {
        queue.trySend(moves)
    }

    private suspend fun update(moves: List<ProjectMove>) {
        val editors = FileEditorManager.getInstance(project)
        // The live scene can be ahead of the IDE document, including during a drag.
        val open = withContext(Dispatchers.EDT) {
            editors.allEditors.filterIsInstance<ExcalidrawFileEditor>()
                .filter { it.hasLiveScene && writable(it.file) }
                .onEach { it.moveProjectLinks(moves) }.map { it.file }.toSet()
        }
        val drawings = smartReadAction(project) {
            FileTypeIndex.getFiles(ExcalidrawFileType, GlobalSearchScope.projectScope(project)).toList()
        }
        for (drawing in drawings) {
            if (drawing in open) continue
            try {
                updateDocument(drawing, moves, editors)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                if (failure !is ProcessCanceledException) thisLogger().warn("Could not update links in $drawing", failure)
            }
        }
    }

    private suspend fun updateDocument(
        drawing: VirtualFile,
        moves: List<ProjectMove>,
        editors: FileEditorManager,
    ) {
        val manager = FileDocumentManager.getInstance()
        val snapshot = readAction {
            if (!writable(drawing)) return@readAction null
            val stamp = drawing.modificationStamp
            if (unlinked[drawing] == stamp && !manager.isFileModified(drawing)) return@readAction null
            val document = manager.getDocument(drawing) ?: return@readAction null
            Triple(document, document.immutableCharSequence, stamp)
        } ?: return
        val (document, contents, stamp) = snapshot
        if ("project:/" !in contents && '\\' !in contents) {
            if (!manager.isDocumentUnsaved(document)) unlinked[drawing] = stamp
            return
        }
        val after = DrawingLinks.rewrite(contents.toString(), moves) ?: return
        withContext(Dispatchers.EDT) {
            if (!writable(drawing)) return@withContext
            val live = editors.getEditors(drawing).filterIsInstance<ExcalidrawFileEditor>().filter { it.hasLiveScene }
            if (live.isNotEmpty()) {
                live.forEach { it.moveProjectLinks(moves) }
                return@withContext
            }
            if (!document.isWritable || drawing.modificationStamp != stamp ||
                !document.immutableCharSequence.contentEquals(contents)) return@withContext
            val unsaved = manager.isDocumentUnsaved(document)
            WriteCommandAction.runWriteCommandAction(project, Runnable { document.setText(after) })
            if (!unsaved) manager.saveDocument(document)
        }
    }

    private fun writable(file: VirtualFile): Boolean {
        val root = project.basePath ?: return false
        if (!file.isValid || !file.isWritable || !file.isInLocalFileSystem ||
            !file.path.startsWith("$root/") || !ProjectFileIndex.getInstance(project).isInContent(file)) return false
        var item = file
        while (item.path != root) {
            if (item.`is`(VFileProperty.SYMLINK)) return false
            item = item.parent ?: return false
        }
        return true
    }
}
