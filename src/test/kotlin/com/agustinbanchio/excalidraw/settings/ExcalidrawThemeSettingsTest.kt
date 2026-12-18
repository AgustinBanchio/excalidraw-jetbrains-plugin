package com.agustinbanchio.excalidraw.settings

import com.agustinbanchio.excalidraw.i18n.ExcalidrawLocale
import kotlin.test.assertEquals
import kotlin.test.Test
import kotlin.test.assertTrue

class ExcalidrawThemeSettingsTest {
    @Test
    fun `osr compatibility options default to enabled`() {
        val state = ExcalidrawThemeSettings.SettingsState()

        assertTrue(state.adaptiveOsrFrameRateEnabled)
        assertTrue(state.nativeTrackpadZoomEnabled)
        assertTrue(state.coalescedTrackpadScrollingEnabled)
    }

    @Test
    fun `language defaults to English and unknown codes fall back to English`() {
        assertEquals(ExcalidrawLocale.ENGLISH.code, ExcalidrawThemeSettings.SettingsState().language)
        assertEquals(ExcalidrawLocale.ENGLISH, ExcalidrawLocale.fromCode(null))
        assertEquals(ExcalidrawLocale.ENGLISH, ExcalidrawLocale.fromCode("fr"))
        assertEquals(ExcalidrawLocale.SIMPLIFIED_CHINESE, ExcalidrawLocale.fromCode("zh-CN"))
    }
}
