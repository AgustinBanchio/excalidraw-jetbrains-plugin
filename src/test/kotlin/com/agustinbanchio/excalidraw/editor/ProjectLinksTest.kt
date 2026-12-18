package com.agustinbanchio.excalidraw.editor

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ProjectLinksTest {
    private val move = ProjectMove("a/x.kt", "b/y.kt", false)
    private val folder = ProjectMove("b", "docs", true)

    @Test fun `paths use the same segment encoding as the browser`() {
        assertEquals("project:/%D0%B4/one%20%2B%20two%20%23%252F%3F.md", projectLink("д/one + two #%2F?.md"))
        assertEquals("project:/a/!~*'()", projectLink("a/!~*'()"))
        assertTrue(validProjectPath("проект/a #100%.kt"))
    }

    @Test fun `reject traversal, absolute and system paths in bridge input`() {
        for (path in listOf("", ".", "/a", "a//b", "a/", "a/../b", "a/./b", "a\\b", "C:/file", "a\u0000b", "a\nb")) {
            assertFalse(validProjectPath(path), path)
        }
    }

    @Test fun `modify only direct links and preserve unrecognized data and spacing`() {
        val scene = """{
          "type": "excalidraw", "elements": [
            {"text":"📂 project:/a/x.kt","link":"project:/a/x.kt", "customData":{"link":"project:/a/x.kt"}},
            {"link":"project:/a/x.kt.old"},{"link":"project:/bb/test"},{"link":"project:/b/a.md"},
            {"link":"https://example.com/a/x.kt"},{"link":"#element=x"}, {"link":null}
          ], "other": 1.200, "files":{"link":"project:/a/x.kt"}
        }"""
        val expected = scene.replaceFirst(""""link":"project:/a/x.kt"""", """"link":"project:/docs/y.kt"""")
            .replace("project:/b/a.md", "project:/docs/a.md")
        assertEquals(expected, DrawingLinks.rewrite(scene, listOf(move, folder)))
        assertNull(DrawingLinks.rewrite(expected, listOf(move, folder)))
    }

    @Test fun `generated captions follow the file and manually edited labels survive`() {
        fun drawing(text: String, original: String, auto: Boolean) =
            """{"elements":[{"text":"$text","link":"project:/a/x.kt","originalText":"$original","customData":{"projectFileLabel":$auto}}]}"""
        val generated = drawing("x.\\nkt", "x.kt", true)
        val automatic = drawing("y.kt", "y.kt", true).replace("project:/a/x.kt", "project:/b/y.kt")
        assertEquals(automatic, DrawingLinks.rewrite(generated, listOf(move)))
        for (scene in listOf(drawing("My code", "My code", true), drawing("x.kt", "x.kt", false))) {
            assertEquals(scene.replace("project:/a/x.kt", "project:/b/y.kt").replace(":true", ":false"), DrawingLinks.rewrite(scene, listOf(move)))
        }
    }

    @Test fun `escaping a new filename and directory suffix cannot break JSON`() {
        val scene = """{"elements":[{"link":"project:/a/x.kt","originalText":"x.kt","text":"x.kt","customData":{"projectFileLabel":true}}]}"""
        val rename = ProjectMove("a/x.kt", "a/y\".kt", false)
        val changed = DrawingLinks.rewrite(scene, listOf(rename))
        assertEquals(scene.replace("a/x.kt", "a/y%22.kt").replace("x.kt", "y\\\".kt"), changed)
        assertEquals(scene, DrawingLinks.rewrite(changed!!, listOf(ProjectMove(rename.to, rename.from, false))))
        val escaped = """{"elements":[{"link":"project:/b/a\"b"}]}"""
        assertEquals(escaped.replace("project:/b", "project:/docs"), DrawingLinks.rewrite(escaped, listOf(folder)))
    }

    @Test fun `skip malformed, duplicate or unrelated documents`() {
        val link = """{"link":"project:/a/x.kt"}"""
        for (source in listOf(
            """{"type":"other","elements":[$link]}""",
            """{"appState":[],"elements":[$link]}""",
            """{"files":[],"elements":[$link]}""",
            """{"elements":[$link""",
            """{"elements":[$link]}trailing""",
            """{"elements":[$link],"elements":[]}""",
            """{"elements":[$link, 3]}""",
            """{"appState":$link}""",
        )) assertNull(DrawingLinks.rewrite(source, listOf(move)), source)
    }

    @Test fun `a manual label cannot turn automatic when the file catches up to its name`() {
        val scene = """{"elements":[{"text":"y.kt","originalText":"y.kt","customData":{"projectFileLabel":true},"link":"project:/a/x.kt"}]}"""
        val second = ProjectMove("b/y.kt", "b/z.kt", false)
        val expected = scene.replace("a/x.kt", "b/z.kt").replace(":true", ":false")
        val once = DrawingLinks.rewrite(scene, listOf(move))
        assertEquals(expected, DrawingLinks.rewrite(once!!, listOf(second)))
        assertEquals(expected, DrawingLinks.rewrite(scene, listOf(move, second)))
    }

    @Test fun `match escaped JSON separators after decoding`() {
        val scene = """{"elements":[{"link":"project:\/a\/x.kt"}]}"""
        assertEquals("""{"elements":[{"link":"project:/b/y.kt"}]}""", DrawingLinks.rewrite(scene, listOf(move)))
    }
}
