package com.agustinbanchio.excalidraw.i18n

import com.agustinbanchio.excalidraw.settings.ExcalidrawThemeSettings
import com.intellij.openapi.application.ApplicationManager
import java.text.MessageFormat
import java.util.ResourceBundle

object ExcalidrawMessages {
    private const val BUNDLE_NAME = "messages.ExcalidrawMessages"
    private val BUNDLE_CONTROL = ResourceBundle.Control.getNoFallbackControl(
        ResourceBundle.Control.FORMAT_PROPERTIES,
    )

    fun message(key: String, vararg arguments: Any?): String {
        val language = ApplicationManager.getApplication()
            ?.getService(ExcalidrawThemeSettings::class.java)
            ?.language
            ?: ExcalidrawLocale.ENGLISH
        return message(language, key, *arguments)
    }

    fun message(language: ExcalidrawLocale, key: String, vararg arguments: Any?): String {
        val bundle = ResourceBundle.getBundle(
            BUNDLE_NAME,
            language.locale,
            ExcalidrawMessages::class.java.classLoader,
            BUNDLE_CONTROL,
        )
        val pattern = bundle.getString(key)
        return if (arguments.isEmpty()) pattern else MessageFormat(pattern, language.locale).format(arguments)
    }
}
