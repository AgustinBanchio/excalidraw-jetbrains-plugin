package com.agustinbanchio.excalidraw.editor

import java.awt.image.BufferedImage
import java.io.ByteArrayOutputStream
import java.util.Base64
import javax.imageio.ImageIO
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFails
import kotlin.test.assertNull
import kotlinx.coroutines.runBlocking

class SelectionTransferTest {
    private val transfer = SelectionTransfer()
    private val chunk = "a".repeat(SelectionTransfer.CHUNK)
    private fun part(index: Int, id: String = "one", count: Int = 2, data: String = chunk) =
        "1\n$id\n$index\n$count\n$data\n${data.hashCode()}"

    @Test fun `requires ordered complete packets and forgets the finished image`() {
        assertNull(transfer.accept(part(0), 1))
        assertEquals(chunk + "tail", transfer.accept(part(1, data = "tail"), 1))
        assertNull(transfer.accept(part(1), 1))
        assertEquals("abcd", transfer.accept(part(0, count = 1, data = "abcd"), 1))
    }

    @Test fun `never mixes requests, counts or document revisions`() {
        for (invalid in listOf(part(1, id = "other"), part(1, count = 3), part(3), part(-1), "junk")) {
            assertNull(transfer.accept(part(0), 1))
            assertNull(transfer.accept(invalid, 1))
            assertNull(transfer.accept(part(1), 1))
        }
        assertNull(transfer.accept(part(0), 1))
        assertNull(transfer.accept(part(1), 2))
        transfer.accept(part(0), 1)
        transfer.clear()
        assertNull(transfer.accept(part(1), 1))
    }

    @Test fun `rejects oversized or malformed transfers`() {
        assertNull(transfer.accept(part(0, count = 1, data = "test").replace("test", "best"), 1))
        assertNull(transfer.accept(part(0, count = 1, data = chunk + "B"), 1))
        assertNull(transfer.accept(part(0, count = Int.MAX_VALUE), 1))
        assertNull(transfer.accept(part(0, data = "short"), 1))
        assertNull(transfer.accept(part(1), 1))
        assertFails { SelectionSnapshot("not base64!") { "" } }
        assertFails { SelectionSnapshot("AAAA") { "" } }
    }

    @Test fun `text is available immediately and png is produced lazily at most once`() = runBlocking {
        val json = """{"version":1,"elements":[{"id":"E1","type":"rectangle","groups":[]}]}"""
        val markdown = "# Excalidraw selection\nСхема"
        fun encode(graph: String) = Base64.getEncoder().encodeToString("$graph\n$markdown".toByteArray())
        val content = encode(json)
        for (invalid in listOf(json.dropLast(1), json + "{}", json.replace("E1", "E2"), "{}")) {
            assertFails { SelectionSnapshot(encode(invalid)) { "" } }
        }
        val png = png(2048, 320)
        var calls = 0
        val snapshot = SelectionSnapshot(content) { calls++; Base64.getEncoder().encodeToString(png) }
        assertEquals(markdown, snapshot.asMarkdown())
        assertEquals(json, snapshot.asJson())
        assertEquals(0, calls)
        assertContentEquals(png, snapshot.asPng())
        assertContentEquals(png, snapshot.asPng())
        assertEquals(1, calls)
        val large = SelectionSnapshot(content) { Base64.getEncoder().encodeToString(png(1, 2049)) }
        assertFails { large.asPng() }
        Unit
    }

    private fun png(w: Int, h: Int) = ByteArrayOutputStream().apply {
        ImageIO.write(BufferedImage(w, h, BufferedImage.TYPE_INT_ARGB), "png", this)
    }.toByteArray()
}
