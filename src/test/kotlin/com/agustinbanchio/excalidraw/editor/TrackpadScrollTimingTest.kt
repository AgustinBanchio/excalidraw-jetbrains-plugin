package com.agustinbanchio.excalidraw.editor

import kotlin.test.Test
import kotlin.test.assertEquals

class TrackpadScrollTimingTest {
    @Test
    fun `a sample near the end of a 120 Hz frame does not wait a second frame`() {
        assertEquals(6, remainingPanDelayMs(120, 9, 2_000_000))
        assertEquals(1, remainingPanDelayMs(120, 9, 7_000_000))
        assertEquals(0, remainingPanDelayMs(120, 9, 8_000_000))
        assertEquals(0, remainingPanDelayMs(120, 9, 8_333_333))
    }

    @Test
    fun `uses the current display period before rounding to timer milliseconds`() {
        val elapsed = 7_000_000L
        assertEquals(9, remainingPanDelayMs(60, 17, elapsed))
        assertEquals(4, remainingPanDelayMs(90, 12, elapsed))
        assertEquals(1, remainingPanDelayMs(120, 9, elapsed))
        assertEquals(0, remainingPanDelayMs(144, 7, elapsed))
    }

    @Test
    fun `an overdue frame adds no wait even after a slow acknowledgement`() {
        assertEquals(0, remainingPanDelayMs(60, 17, 180_000_000))
        assertEquals(0, remainingPanDelayMs(120, 9, Long.MAX_VALUE))
    }

    @Test
    fun `an unknown rate uses the original fallback for this kind of input`() {
        assertEquals(0, remainingPanDelayMs(null, 0, 0))
        assertEquals(17, remainingPanDelayMs(null, 17, 0))
        assertEquals(9, remainingPanDelayMs(null, 17, 8_000_000))
        assertEquals(0, remainingPanDelayMs(null, 17, 17_000_000))
        assertEquals(9, remainingPanDelayMs(0, 17, 8_000_000))
    }
}
