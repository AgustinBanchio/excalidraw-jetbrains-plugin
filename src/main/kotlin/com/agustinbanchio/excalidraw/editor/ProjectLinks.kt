package com.agustinbanchio.excalidraw.editor

import com.fasterxml.jackson.core.JsonFactory
import com.fasterxml.jackson.core.JsonParser
import com.fasterxml.jackson.core.JsonToken
import com.fasterxml.jackson.core.io.JsonStringEncoder
import java.io.IOException
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

internal fun validProjectPath(path: String): Boolean =
    path.isNotBlank() && path.length <= 4096 &&
        path.none { it == '\\' || it == ':' || it.isISOControl() } &&
        path.split('/').none { it.isEmpty() || it == "." || it == ".." }

// Match encodeURIComponent on each path component, including literal '+' and '%'.
internal fun projectLink(path: String): String = "project:/" + path.split('/').joinToString("/") {
    URLEncoder.encode(it, StandardCharsets.UTF_8)
        .replace("+", "%20").replace("%21", "!").replace("%27", "'")
        .replace("%28", "(").replace("%29", ")").replace("%7E", "~")
}

internal data class ProjectMove(val from: String, val to: String, val directory: Boolean) {
    val oldLink = projectLink(from)
    val newLink = projectLink(to)

    fun rewrite(link: String): String = when {
        directory && link.startsWith("$oldLink/") -> newLink + link.substring(oldLink.length)
        !directory && link == oldLink -> newLink
        else -> link
    }
}

// Replace only string values in elements[]. Leave the original whitespace, numbers,
// unknown fields, embedded files and unrelated occurrences of the URL untouched.
internal object DrawingLinks {
    private val json = JsonFactory().enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
    private data class Value(val start: Int, val end: Int, val text: String, val quoted: Boolean = true)

    fun rewrite(source: String, moves: List<ProjectMove>): String? {
        if ('\\' !in source && moves.none { it.oldLink in source }) return null
        val changes = mutableListOf<Value>()
        try {
            json.createParser(source).use { parser ->
                if (parser.nextToken() != JsonToken.START_OBJECT) return null
                while (parser.nextToken() == JsonToken.FIELD_NAME) {
                    val key = parser.currentName()
                    val token = parser.nextToken()
                    if (key == "type" && parser.text != "excalidraw") return null
                    if ((key == "files" || key == "appState") && token != JsonToken.START_OBJECT) return null
                    if (key != "elements" || token != JsonToken.START_ARRAY) {
                        parser.skipChildren()
                        continue
                    }
                    while (parser.nextToken() == JsonToken.START_OBJECT) {
                        changes.addAll(rewriteElement(parser, moves))
                    }
                    if (parser.currentToken() != JsonToken.END_ARRAY) return null
                }
                if (parser.currentToken() != JsonToken.END_OBJECT || parser.nextToken() != null) return null
            }
        } catch (_: IOException) {
            return null
        }
        if (changes.isEmpty()) return null
        return buildString {
            var start = 0
            for (change in changes.sortedBy { it.start }) {
                append(source, start, change.start)
                if (change.quoted) {
                    append('"').append(JsonStringEncoder.getInstance().quoteAsString(change.text)).append('"')
                } else append(change.text)
                start = change.end
            }
            append(source, start, source.length)
        }
    }

    private fun rewriteElement(parser: JsonParser, moves: List<ProjectMove>): List<Value> {
        var link: Value? = null
        var text: Value? = null
        var original: Value? = null
        var marker: Value? = null
        while (parser.nextToken() == JsonToken.FIELD_NAME) {
            val name = parser.currentName()
            val token = parser.nextToken()
            when {
                name == "link" && token == JsonToken.VALUE_STRING -> link = parser.valueSpan()
                name == "text" && token == JsonToken.VALUE_STRING -> text = parser.valueSpan()
                name == "originalText" && token == JsonToken.VALUE_STRING -> original = parser.valueSpan()
                name == "customData" && token == JsonToken.START_OBJECT -> {
                    while (parser.nextToken() == JsonToken.FIELD_NAME) {
                        val key = parser.currentName()
                        if (parser.nextToken() == JsonToken.VALUE_TRUE && key == "projectFileLabel") {
                            marker = parser.valueSpan()
                        }
                        parser.skipChildren()
                    }
                }
                else -> parser.skipChildren()
            }
        }
        val url = link ?: return emptyList()
        var path = url.text
        var title = original?.text
        var automatic = marker != null
        for (move in moves) {
            val next = move.rewrite(path)
            if (path == next) continue
            if (automatic && !move.directory) {
                automatic = title == move.from.substringAfterLast('/')
                if (automatic) title = move.to.substringAfterLast('/')
            }
            path = next
        }
        if (url.text == path) return emptyList()
        val updates = mutableListOf(url.copy(text = path))
        if (!automatic && marker != null) updates += marker.copy(text = "false", quoted = false)
        if (text != null && original != null && title != null && title != original.text) {
            updates += original.copy(text = title)
            updates += text.copy(text = title)
        }
        return updates
    }

    private fun JsonParser.valueSpan(): Value {
        val start = currentTokenLocation().charOffset.toInt()
        val value = text // finish the lazy string token before reading its end offset
        return Value(start, currentLocation().charOffset.toInt(), value)
    }
}
