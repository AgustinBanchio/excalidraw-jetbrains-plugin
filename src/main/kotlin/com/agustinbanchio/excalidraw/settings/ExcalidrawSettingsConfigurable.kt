package com.agustinbanchio.excalidraw.settings

import com.agustinbanchio.excalidraw.i18n.ExcalidrawLocale
import com.agustinbanchio.excalidraw.i18n.ExcalidrawMessages
import com.intellij.openapi.options.Configurable
import com.intellij.openapi.ui.ComboBox
import com.intellij.util.ui.FormBuilder
import javax.swing.JCheckBox
import javax.swing.JComponent
import javax.swing.JLabel
import javax.swing.JPanel

class ExcalidrawSettingsConfigurable : Configurable {
    private var settingsPanel: JPanel? = null
    private var languageComboBox: ComboBox<ExcalidrawLocale>? = null
    private var adaptiveFrameRateCheckBox: JCheckBox? = null
    private var nativeTrackpadZoomCheckBox: JCheckBox? = null
    private var coalescedTrackpadScrollingCheckBox: JCheckBox? = null

    override fun getDisplayName(): String = ExcalidrawMessages.message("settings.displayName")

    override fun createComponent(): JComponent {
        val settings = ExcalidrawThemeSettings.getInstance()
        languageComboBox = ComboBox(ExcalidrawLocale.entries.toTypedArray()).apply {
            selectedItem = settings.language
        }
        adaptiveFrameRateCheckBox = JCheckBox(ExcalidrawMessages.message("settings.adaptiveFrameRate"))
        nativeTrackpadZoomCheckBox = JCheckBox(ExcalidrawMessages.message("settings.nativeTrackpadZoom"))
        coalescedTrackpadScrollingCheckBox = JCheckBox(ExcalidrawMessages.message("settings.coalescedTrackpadScrolling"))

        return FormBuilder.createFormBuilder()
            .addLabeledComponent(JLabel(ExcalidrawMessages.message("settings.language")), languageComboBox!!)
            .addComponent(JLabel(ExcalidrawMessages.message("settings.rendering")))
            .addComponent(adaptiveFrameRateCheckBox!!)
            .addComponent(nativeTrackpadZoomCheckBox!!)
            .addComponent(coalescedTrackpadScrollingCheckBox!!)
            .addComponent(JLabel(ExcalidrawMessages.message("settings.note")))
            .addComponentFillVertically(JPanel(), 0)
            .panel
            .also { settingsPanel = it }
    }

    override fun isModified(): Boolean {
        val settings = ExcalidrawThemeSettings.getInstance()
        return languageComboBox?.selectedItem != settings.language ||
            adaptiveFrameRateCheckBox?.isSelected?.let { it != settings.adaptiveOsrFrameRateEnabled } == true ||
            nativeTrackpadZoomCheckBox?.isSelected?.let { it != settings.nativeTrackpadZoomEnabled } == true ||
            coalescedTrackpadScrollingCheckBox?.isSelected
                ?.let { it != settings.coalescedTrackpadScrollingEnabled } == true
    }

    override fun apply() {
        val settings = ExcalidrawThemeSettings.getInstance()
        (languageComboBox?.selectedItem as? ExcalidrawLocale)?.let { settings.language = it }
        settings.adaptiveOsrFrameRateEnabled = adaptiveFrameRateCheckBox?.isSelected ?: true
        settings.nativeTrackpadZoomEnabled = nativeTrackpadZoomCheckBox?.isSelected ?: true
        settings.coalescedTrackpadScrollingEnabled = coalescedTrackpadScrollingCheckBox?.isSelected ?: true
    }

    override fun reset() {
        val settings = ExcalidrawThemeSettings.getInstance()
        languageComboBox?.selectedItem = settings.language
        adaptiveFrameRateCheckBox?.isSelected = settings.adaptiveOsrFrameRateEnabled
        nativeTrackpadZoomCheckBox?.isSelected = settings.nativeTrackpadZoomEnabled
        coalescedTrackpadScrollingCheckBox?.isSelected = settings.coalescedTrackpadScrollingEnabled
    }

    override fun disposeUIResources() {
        settingsPanel = null
        languageComboBox = null
        adaptiveFrameRateCheckBox = null
        nativeTrackpadZoomCheckBox = null
        coalescedTrackpadScrollingCheckBox = null
    }
}
