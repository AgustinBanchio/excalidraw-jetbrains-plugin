package com.agustinbanchio.excalidraw.actions

import com.agustinbanchio.excalidraw.ExcalidrawIcons
import com.agustinbanchio.excalidraw.i18n.ExcalidrawMessages
import com.intellij.ide.actions.CreateFileFromTemplateAction
import com.intellij.ide.actions.CreateFileFromTemplateDialog
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.NonEmptyInputValidator
import com.intellij.psi.PsiDirectory

class ExcalidrawNewFileAction : CreateFileFromTemplateAction(
    ExcalidrawMessages.message("action.newFile.text"),
    ExcalidrawMessages.message("action.newFile.description"),
    ExcalidrawIcons.File,
), DumbAware {
    override fun update(event: AnActionEvent) {
        super.update(event)
        event.presentation.text = ExcalidrawMessages.message("action.newFile.text")
        event.presentation.description = ExcalidrawMessages.message("action.newFile.description")
    }

    override fun buildDialog(project: Project, directory: PsiDirectory, builder: CreateFileFromTemplateDialog.Builder) {
        builder
            .setTitle(ExcalidrawMessages.message("action.newFile.dialogTitle"))
            .addKind(ExcalidrawMessages.message("action.newFile.kind"), ExcalidrawIcons.File, TEMPLATE_NAME)
            .setValidator(NonEmptyInputValidator())
    }

    override fun getActionName(directory: PsiDirectory?, newName: String, templateName: String?): String =
        ExcalidrawMessages.message("action.newFile.actionName")

    companion object {
        const val TEMPLATE_NAME = "Excalidraw Drawing"
    }
}
