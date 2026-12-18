package com.agustinbanchio.excalidraw.settings

import com.agustinbanchio.excalidraw.i18n.ExcalidrawLocale
import com.intellij.openapi.application.ApplicationManager
import com.intellij.util.messages.Topic
import com.intellij.openapi.components.PersistentStateComponent
import com.intellij.openapi.components.Service
import com.intellij.openapi.components.State
import com.intellij.openapi.components.Storage
import com.intellij.openapi.components.service
import com.intellij.ui.JBColor

fun interface ExcalidrawLocaleChangeListener {
    fun languageChanged(language: ExcalidrawLocale)
}

@Service(Service.Level.APP)
@State(name = "ExcalidrawThemeSettings", storages = [Storage("excalidraw.xml")])
class ExcalidrawThemeSettings : PersistentStateComponent<ExcalidrawThemeSettings.SettingsState> {
    private var settingsState = SettingsState()

    val preferredTheme: String
        get() = settingsState.preferredTheme ?: if (JBColor.isBright()) LIGHT else DARK

    var language: ExcalidrawLocale
        get() = ExcalidrawLocale.fromCode(settingsState.language)
        set(value) {
            if (settingsState.language == value.code) return
            settingsState.language = value.code
            ApplicationManager.getApplication().messageBus
                .syncPublisher(LANGUAGE_CHANGED_TOPIC)
                .languageChanged(value)
        }

    var adaptiveOsrFrameRateEnabled: Boolean
        get() = settingsState.adaptiveOsrFrameRateEnabled
        set(value) {
            settingsState.adaptiveOsrFrameRateEnabled = value
        }

    var nativeTrackpadZoomEnabled: Boolean
        get() = settingsState.nativeTrackpadZoomEnabled
        set(value) {
            settingsState.nativeTrackpadZoomEnabled = value
        }

    var coalescedTrackpadScrollingEnabled: Boolean
        get() = settingsState.coalescedTrackpadScrollingEnabled
        set(value) {
            settingsState.coalescedTrackpadScrollingEnabled = value
        }

    fun rememberTheme(theme: String) {
        if (theme == LIGHT || theme == DARK) {
            settingsState.preferredTheme = theme
        }
    }

    override fun getState(): SettingsState = settingsState

    override fun loadState(state: SettingsState) {
        settingsState = state
    }

    class SettingsState {
        var preferredTheme: String? = null
        var language: String = ExcalidrawLocale.ENGLISH.code
        var adaptiveOsrFrameRateEnabled: Boolean = true
        var nativeTrackpadZoomEnabled: Boolean = true
        var coalescedTrackpadScrollingEnabled: Boolean = true
    }

    companion object {
        const val LIGHT = "light"
        const val DARK = "dark"

        val LANGUAGE_CHANGED_TOPIC = Topic.create(
            "Excalidraw language changed",
            ExcalidrawLocaleChangeListener::class.java,
        )

        fun getInstance(): ExcalidrawThemeSettings = service()
    }
}
