package com.agustinbanchio.excalidraw.editor

import java.awt.Canvas
import java.awt.event.InputEvent
import java.awt.event.MouseWheelEvent
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class LinuxTrackpadPanTest {
    private val canvas = Canvas()
    private val pan = checkNotNull(FractionalWheelPan.linux(40))

    private fun wheel(
        rotation: Double,
        modifiers: Int = 0,
        amount: Int = 1,
        type: Int = MouseWheelEvent.WHEEL_UNIT_SCROLL,
        x: Int = 10,
    ) = MouseWheelEvent(
        canvas, MouseWheelEvent.MOUSE_WHEEL, 0, modifiers,
        x, 20, x, 20, 0, false, type, amount, rotation.toInt(), rotation,
    )

    @Test
    fun `empty wheel samples are ignored before finishing a pending gesture`() {
        assertTrue(wheel(0.0).isEmptyWheelSample())
        assertTrue(wheel(-0.0, InputEvent.CTRL_DOWN_MASK).isEmptyWheelSample())
        assertTrue(wheel(0.0, type = MouseWheelEvent.WHEEL_BLOCK_SCROLL).isEmptyWheelSample())
        assertTrue(wheel(Double.NaN).isEmptyWheelSample())
        assertFalse(wheel(1.0 / 120).isEmptyWheelSample())
        assertFalse(wheel(1.0, InputEvent.SHIFT_DOWN_MASK).isEmptyWheelSample())
        for (type in 2..4) assertFalse(wheel(0.0, type = type).isEmptyWheelSample())
    }

    @Test
    fun `horizontal and vertical Linux samples keep their sign and use the JCEF factor`() {
        val x = wheel(0.3, InputEvent.SHIFT_DOWN_MASK)
        val y = wheel(0.125)
        assertEquals(12.0, pan.delta(x, null))
        assertEquals(5.0, pan.delta(y, x))
        assertEquals(-20.0, pan.delta(wheel(-0.5, InputEvent.SHIFT_DOWN_MASK), y))
        assertEquals(-20.0, pan.delta(wheel(-0.5), null))
        assertEquals(15.0, pan.delta(wheel(0.125, amount = 3), null))
        val custom = checkNotNull(FractionalWheelPan.linux(28))
        assertEquals(14.0, custom.delta(wheel(0.5), null))
        assertEquals(24.0, custom.delta(wheel(0.3, amount = 3), null))
    }

    @Test
    fun `carry whole ticks before applying the scroll amount only within a continuous axis`() {
        val sample = wheel(0.0625, amount = 3)
        assertEquals(6.0, pan.delta(sample, null))
        assertEquals(9.0, pan.delta(sample, sample))
        assertEquals(6.0, pan.delta(sample, sample))
        assertEquals(6.0, pan.delta(wheel(0.0625, InputEvent.SHIFT_DOWN_MASK, 3), sample))
        assertEquals(-6.0, pan.delta(wheel(-0.0625, amount = 3), sample))
        val shifted = wheel(-0.0625, amount = 3, x = 25)
        assertEquals(-6.0, pan.delta(shifted, sample))
        assertEquals(-6.0, pan.delta(shifted, null))
    }

    @Test
    fun `subpixel movement is delivered once`() {
        val tiny = wheel(1.0 / 120)
        assertEquals(1.0 / 3, pan.delta(tiny, null)!!, 1e-8)
        assertEquals(1.0 / 3, pan.delta(tiny, tiny)!!, 1e-8)
        assertEquals(5.0, pan.delta(wheel(0.125), tiny))
    }

    @Test
    fun `invalid factors and other input routes bypass fractional panning`() {
        assertNull(FractionalWheelPan.linux(0))
        assertNull(FractionalWheelPan.linux(-1))
        val previous = wheel(0.0625)
        assertEquals(2.0, pan.delta(previous, null))
        for (rotation in listOf(0.0, -1.0, 1.0, Double.NaN, Double.POSITIVE_INFINITY)) {
            assertNull(pan.delta(wheel(rotation), previous))
        }
        for (type in MouseWheelEvent.WHEEL_BLOCK_SCROLL..4) {
            assertNull(pan.delta(wheel(0.125, type = type), previous))
        }
        assertNull(pan.delta(wheel(0.125, amount = 0), previous))
        assertNull(pan.delta(wheel(0.125, InputEvent.CTRL_DOWN_MASK), previous))
        assertNull(pan.delta(wheel(0.125, InputEvent.META_DOWN_MASK), previous))
        assertNull(pan.delta(wheel(0.125, InputEvent.ALT_DOWN_MASK), previous))
        assertEquals(2.0, pan.delta(previous, previous))
    }

    @Test
    fun `a reversed integer step discards only the matching axis of a large pan`() {
        fun remaining(step: MouseWheelEvent): TrackpadScrollDispatch? {
            val accumulator = TrackpadScrollAccumulator()
            accumulator.add(80.0, 5.0)
            pan.cancelReversedPan(step, accumulator)
            return accumulator.finishGesture()
        }

        assertEquals(TrackpadScrollDispatch(1, 0.0, 5.0), remaining(wheel(-1.0, InputEvent.SHIFT_DOWN_MASK)))
        assertEquals(TrackpadScrollDispatch(1, 80.0, 0.0), remaining(wheel(-1.0)))
        assertEquals(TrackpadScrollDispatch(1, 80.0, 5.0), remaining(wheel(1.0, InputEvent.SHIFT_DOWN_MASK)))
    }
}
