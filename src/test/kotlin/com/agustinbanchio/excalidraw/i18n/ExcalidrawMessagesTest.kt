package com.agustinbanchio.excalidraw.i18n

import java.util.Locale
import java.util.ResourceBundle
import kotlin.test.assertEquals
import kotlin.test.Test

class ExcalidrawMessagesTest {
    @Test
    fun `English and Chinese bundles expose the same keys`() {
        val english = bundle(Locale.ENGLISH)
        val chinese = bundle(Locale.SIMPLIFIED_CHINESE)

        assertEquals(english.keySet(), chinese.keySet())
    }

    @Test
    fun `English does not fall back to the default Chinese locale`() {
        val originalLocale = Locale.getDefault()
        try {
            Locale.setDefault(Locale.SIMPLIFIED_CHINESE)

            assertEquals(
                "Language:",
                ExcalidrawMessages.message(ExcalidrawLocale.ENGLISH, "settings.language"),
            )
            assertEquals(
                "语言：",
                ExcalidrawMessages.message(ExcalidrawLocale.SIMPLIFIED_CHINESE, "settings.language"),
            )
        } finally {
            Locale.setDefault(originalLocale)
        }
    }

    @Test
    fun `message arguments are formatted for the selected locale`() {
        val message = ExcalidrawMessages.message(
            ExcalidrawLocale.SIMPLIFIED_CHINESE,
            "action.newImage.fileExists",
            "drawing.excalidraw.svg",
        )

        assertEquals("已存在名为 drawing.excalidraw.svg 的文件。", message)
    }

    private fun bundle(locale: Locale): ResourceBundle =
        ResourceBundle.getBundle(
            "messages.ExcalidrawMessages",
            locale,
            javaClass.classLoader,
            ResourceBundle.Control.getNoFallbackControl(ResourceBundle.Control.FORMAT_PROPERTIES),
        )
}
