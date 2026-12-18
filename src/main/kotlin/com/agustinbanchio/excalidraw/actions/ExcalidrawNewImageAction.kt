package com.agustinbanchio.excalidraw.actions

import com.agustinbanchio.excalidraw.ExcalidrawIcons
import com.agustinbanchio.excalidraw.i18n.ExcalidrawMessages
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.actionSystem.ActionUpdateThread
import com.intellij.openapi.actionSystem.LangDataKeys
import com.intellij.openapi.command.WriteCommandAction
import com.intellij.openapi.fileEditor.OpenFileDescriptor
import com.intellij.openapi.project.DumbAwareAction
import com.intellij.openapi.ui.InputValidator
import com.intellij.openapi.ui.Messages
import com.intellij.openapi.vfs.VirtualFile

abstract class ExcalidrawNewImageAction(private val extension: String) : DumbAwareAction() {
    override fun getActionUpdateThread(): ActionUpdateThread = ActionUpdateThread.BGT

    override fun update(event: AnActionEvent) {
        val format = extension.uppercase()
        event.presentation.isEnabledAndVisible = event.project != null && event.getData(LangDataKeys.IDE_VIEW) != null
        event.presentation.icon = ExcalidrawIcons.File
        event.presentation.text = ExcalidrawMessages.message("action.newImage.text", format)
        event.presentation.description = ExcalidrawMessages.message("action.newImage.description", format)
    }

    override fun actionPerformed(event: AnActionEvent) {
        val project = event.project ?: return
        val directory = event.getData(LangDataKeys.IDE_VIEW)?.orChooseDirectory?.virtualFile ?: return
        val format = extension.uppercase()
        val errorTitle = ExcalidrawMessages.message("action.newImage.errorTitle")
        val name = Messages.showInputDialog(
            project,
            ExcalidrawMessages.message("action.newImage.fileName"),
            ExcalidrawMessages.message("action.newImage.dialogTitle", format),
            ExcalidrawIcons.File,
            "drawing",
            object : InputValidator {
                override fun checkInput(inputString: String): Boolean = inputString.trim().let {
                    it.isNotEmpty() && it != "." && it != ".." && !it.contains(Regex("""[\\/:*?"<>|]"""))
                }
                override fun canClose(inputString: String): Boolean = checkInput(inputString)
            },
        )?.trim() ?: return
        val suffix = ".excalidraw.$extension"
        val fileName = if (name.endsWith(suffix, ignoreCase = true)) name else name + suffix
        if (directory.findChild(fileName) != null) {
            Messages.showErrorDialog(
                project,
                ExcalidrawMessages.message("action.newImage.fileExists", fileName),
                errorTitle,
            )
            return
        }
        try {
            lateinit var file: VirtualFile
            WriteCommandAction.runWriteCommandAction(project, Runnable {
                file = directory.createChildData(this, fileName)
            })
            // Opening an editor can initialize JCEF and must happen outside the write action.
            // Empty image files open as a blank scene, as in the VS Code extension.
            OpenFileDescriptor(project, file).navigate(true)
        } catch (error: Exception) {
            Messages.showErrorDialog(
                project,
                error.message ?: ExcalidrawMessages.message("action.newImage.createFailed"),
                errorTitle,
            )
        }
    }
}

class ExcalidrawNewSvgAction : ExcalidrawNewImageAction("svg")
class ExcalidrawNewPngAction : ExcalidrawNewImageAction("png")
