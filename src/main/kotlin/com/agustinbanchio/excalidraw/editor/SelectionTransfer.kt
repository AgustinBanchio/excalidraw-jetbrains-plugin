package com.agustinbanchio.excalidraw.editor

import com.agustinbanchio.excalidraw.api.ExcalidrawSelection
import com.fasterxml.jackson.core.JsonFactory
import com.fasterxml.jackson.core.JsonToken
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.ByteArrayInputStream
import java.io.IOException
import java.util.Base64
import javax.imageio.ImageIO
import javax.imageio.stream.MemoryCacheImageInputStream

// Separate from document persistence: attaching must never trigger a save or change a revision.
internal class SelectionTransfer {
    private var current: String? = null
    private var source = 0L
    private var next = 0
    private var total = 0
    private var data = StringBuilder()

    fun clear() {
        current = null
        data = StringBuilder()
    }

    /** Chunks of one export arrive in order from a single JCEF query. EDT only. */
    fun accept(packet: String, revision: Long): String? {
        if (packet.length > CHUNK + 96) return reject()
        val parts = packet.split('\n', limit = 6)
        if (parts.size != 6 || parts[0].toLongOrNull() != revision) return reject()
        val (_, id, number, length, chunk) = parts
        if (parts[5].toIntOrNull() != chunk.hashCode()) return reject()
        val index = number.toIntOrNull() ?: return reject()
        val count = length.toIntOrNull() ?: return reject()
        if (id.isBlank() || id.length > 32 || count !in 1..MAX_CHUNKS || index !in 0 until count ||
            chunk.length !in 1..CHUNK || (index < count - 1 && chunk.length != CHUNK)) return reject()
        if (index == 0) {
            clear()
            current = id
            source = revision
            total = count
            next = 0
        }
        if (revision != source || id != current || index != next || count != total) return reject()
        data.append(chunk)
        next++
        if (next != total) return null
        return data.toString().also { clear() }
    }

    private fun reject(): String? {
        clear()
        return null
    }

    companion object {
        const val CHUNK = 16_000
        const val MAX_BYTES = 16 * 1024 * 1024
        const val MAX_CHUNKS = ((MAX_BYTES + 2) / 3 * 4 + CHUNK - 1) / CHUNK
    }
}

internal class SelectionSnapshot(encoded: String, private val render: suspend () -> String) : ExcalidrawSelection {
    private val json: String
    private val markdown: String
    private val mutex = Mutex()
    private var image: ByteArray? = null

    init {
        val bytes = Base64.getDecoder().decode(encoded)
        require(bytes.size <= 8 * 1024 * 1024)
        val data = bytes.decodeToString(throwOnInvalidSequence = true)
        val separator = data.indexOf('\n')
        require(separator > 0 && separator < data.lastIndex)
        json = data.substring(0, separator)
        markdown = data.substring(separator + 1)
        require(markdown.startsWith("# Excalidraw selection\n"))
        // The sender writes a compact versioned graph in a fixed field order.
        JsonFactory().createParser(json).use { parser ->
            require(parser.nextToken() == JsonToken.START_OBJECT)
            require(parser.nextFieldName() == "version" && parser.nextIntValue(-1) == 1)
            require(parser.nextFieldName() == "elements" && parser.nextToken() == JsonToken.START_ARRAY)
            var count = 0
            while (parser.nextToken() == JsonToken.START_OBJECT) {
                count++
                require(parser.nextFieldName() == "id" && parser.nextTextValue() == "E$count")
                require(parser.nextFieldName() == "type" && !parser.nextTextValue().isNullOrBlank())
                while (parser.nextToken() == JsonToken.FIELD_NAME) {
                    parser.nextToken()
                    parser.skipChildren()
                }
                require(parser.currentToken() == JsonToken.END_OBJECT)
            }
            require(count > 0 && parser.currentToken() == JsonToken.END_ARRAY)
            require(parser.nextToken() == JsonToken.END_OBJECT && parser.nextToken() == null)
        }
    }

    override fun asMarkdown() = markdown
    override fun asJson() = json
    override suspend fun asPng() = mutex.withLock {
        try {
            val png = image ?: decodePng(render()).also { image = it }
            png.copyOf()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            throw IOException("Could not render the selection as PNG", failure)
        }
    }

    private fun decodePng(encoded: String): ByteArray {
        val bytes = Base64.getDecoder().decode(encoded)
        require(bytes.size in 1..SelectionTransfer.MAX_BYTES)
        val reader = ImageIO.getImageReadersByFormatName("png").next()
        try {
            MemoryCacheImageInputStream(ByteArrayInputStream(bytes)).use { input ->
                reader.setInput(input, true, true)
                require(reader.getWidth(0) in 1..2048 && reader.getHeight(0) in 1..2048)
                reader.read(0).flush()
            }
        } finally {
            reader.dispose()
        }
        return bytes
    }
}
