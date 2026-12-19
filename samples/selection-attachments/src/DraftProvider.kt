package example.drafts

import com.agustinbanchio.excalidraw.api.AttachResult
import com.agustinbanchio.excalidraw.api.Destination
import com.agustinbanchio.excalidraw.api.ExcalidrawSelection
import com.agustinbanchio.excalidraw.api.SelectionAttachmentProvider
import com.intellij.openapi.application.EDT
import com.intellij.openapi.components.Service
import com.intellij.openapi.components.service
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.DialogWrapper
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.awt.BorderLayout
import java.awt.Dimension
import java.awt.Image
import java.io.IOException
import javax.imageio.ImageIO
import javax.swing.*

/** A local recipient. Each project has its own drafts. Nothing is sent or saved to disk. */
class DraftProvider : SelectionAttachmentProvider {
    override val displayName = "Sample Chat"

    override suspend fun destinations(project: Project) = withContext(Dispatchers.EDT) {
        project.service<Drafts>().items.keys.map { Destination(it, it) } + listOf(
            Destination("new", "New chat"), Destination("json", "JSON demo"), Destination("png", "PNG demo"),
        )
    }

    override suspend fun attach(project: Project, destinationId: String, selection: ExcalidrawSelection): AttachResult {
        val content = when (destinationId) {
            "json" -> Attachment.Text(selection.asJson())
            "png" -> {
                val png = try {
                    selection.asPng()
                } catch (_: IOException) {
                    return AttachResult.FAILED
                }
                val image = ImageIO.read(png.inputStream()) ?: return AttachResult.FAILED
                val scale = minOf(1.0, 360.0 / image.width, 160.0 / image.height)
                val icon = ImageIcon(image.getScaledInstance(
                    maxOf(1, (image.width * scale).toInt()), maxOf(1, (image.height * scale).toInt()), Image.SCALE_SMOOTH,
                ))
                Attachment.Picture(png, icon)
            }
            else -> Attachment.Text(selection.asMarkdown())
        }
        return withContext(Dispatchers.EDT) {
            if (project.isDisposed) return@withContext AttachResult.UNAVAILABLE
            val store = project.service<Drafts>()
            val id = when (destinationId) {
                "new" -> "Chat ${store.items.size + 1}".also { store.items[it] = Draft("") }
                "json" -> "JSON demo"
                "png" -> "PNG demo"
                else -> destinationId
            }
            val draft = store.items[id] ?: store.demos[id] ?: return@withContext AttachResult.UNAVAILABLE
            draft.attachments.add(content)
            DraftDialog(project, id, draft).show()
            AttachResult.ATTACHED
        }
    }
}

internal sealed interface Attachment {
    class Text(val value: String) : Attachment
    class Picture(val bytes: ByteArray, val preview: Icon) : Attachment
}

internal class Draft(var text: String) {
    val attachments = mutableListOf<Attachment>()
}

@Service(Service.Level.PROJECT)
internal class Drafts {
    val items = linkedMapOf("Chat 1" to Draft("Review this diagram"), "Chat 2" to Draft(""))
    val demos = mapOf("JSON demo" to Draft(""), "PNG demo" to Draft(""))
}

private class DraftDialog(project: Project, id: String, private val draft: Draft) : DialogWrapper(project) {
    private val input = JTextArea(draft.text, 4, 32).apply { lineWrap = true }
    init {
        title = "Sample Chat — $id"
        setOKButtonText("Close")
        init()
    }

    override fun createActions() = arrayOf(okAction)
    override fun getPreferredFocusedComponent(): JComponent = input
    override fun dispose() {
        draft.text = input.text
        super.dispose()
    }

    override fun createCenterPanel() = JPanel(BorderLayout(0, 8)).apply {
        val strip = JPanel().apply { layout = BoxLayout(this, BoxLayout.Y_AXIS) }
        for (attachment in draft.attachments.toList()) {
            val row = JPanel(BorderLayout())
            val view = when (attachment) {
                is Attachment.Text -> JTextArea(attachment.value, 7, 30).apply {
                    isEditable = false
                    lineWrap = true
                    wrapStyleWord = true
                    caretPosition = 0
                }
                is Attachment.Picture -> JLabel(attachment.preview)
            }
            row.add(JScrollPane(view), BorderLayout.CENTER)
            row.add(JButton("Remove").apply {
                addActionListener {
                    draft.attachments.remove(attachment)
                    strip.remove(row)
                    strip.revalidate()
                    strip.repaint()
                }
            }, BorderLayout.EAST)
            strip.add(row)
        }
        add(JScrollPane(strip).apply { preferredSize = Dimension(510, 210) }, BorderLayout.CENTER)
        add(JScrollPane(input), BorderLayout.SOUTH)
    }
}
