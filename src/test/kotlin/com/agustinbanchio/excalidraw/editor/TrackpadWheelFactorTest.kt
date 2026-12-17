package com.agustinbanchio.excalidraw.editor

import java.awt.event.MouseWheelEvent
import kotlin.test.Test
import kotlin.test.assertEquals

class TrackpadWheelFactorTest {
    @Test
    fun `macOS trackpad panning uses JCEF pixels per unit`() {
        assertEquals(10.0, trackpadWheelFactor(MouseWheelEvent.WHEEL_UNIT_SCROLL, isMac = true, isZoom = false))
    }

    @Test
    fun `zoom keeps its original sensitivity`() {
        assertEquals(40.0, trackpadWheelFactor(MouseWheelEvent.WHEEL_UNIT_SCROLL, isMac = true, isZoom = true))
    }

    @Test
    fun `block and JBR touch scrolling keep their original scale`() {
        for (type in MouseWheelEvent.WHEEL_BLOCK_SCROLL..4) {
            assertEquals(40.0, trackpadWheelFactor(type, isMac = true, isZoom = false))
        }
    }

    @Test
    fun `the macOS unit conversion does not apply on other platforms`() {
        assertEquals(40.0, trackpadWheelFactor(MouseWheelEvent.WHEEL_UNIT_SCROLL, isMac = false, isZoom = false))
    }
}
