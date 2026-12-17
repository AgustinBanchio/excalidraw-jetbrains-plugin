package com.agustinbanchio.excalidraw.editor

import java.awt.Canvas
import java.awt.event.InputEvent
import java.awt.event.MouseWheelEvent
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class FractionalWheelPanTest {
    private val canvas = Canvas()
    private val shift = InputEvent.SHIFT_DOWN_MASK

    private fun wheel(
        rotation: Double,
        modifiers: Int = 0,
        amount: Int = 3,
        type: Int = MouseWheelEvent.WHEEL_UNIT_SCROLL,
    ) = MouseWheelEvent(
        canvas, MouseWheelEvent.MOUSE_WHEEL, 0, modifiers,
        310, 302, 310, 302, 0, false, type, amount, rotation.toInt(), rotation,
    )

    @Test
    fun `Windows before 2026_2 uses the registry factor and truncates each sample`() {
        for (baseline in listOf(253, 261)) {
            val pan = checkNotNull(FractionalWheelPan.create(true, baseline, 10))
            val half = wheel(0.5)
            assertEquals(12.0, pan.delta(half))
            assertEquals(-12.0, pan.delta(wheel(0.5, shift)))
            val small = wheel(0.0625)
            assertEquals(0.0, pan.delta(small))
            assertEquals(0.0, pan.delta(small))
            val custom = checkNotNull(FractionalWheelPan.create(true, baseline, 20))
            assertEquals(25.0, custom.delta(half))
        }
    }

    @Test
    fun `2026_2 rounds before applying scroll amount including negative ties`() {
        val win = checkNotNull(FractionalWheelPan.create(true, 262, 40))
        assertEquals(7.0, win.delta(wheel(0.0625)))
        assertEquals(-5.0, win.delta(wheel(-0.0625)))
        assertEquals(12.0, win.delta(wheel(-0.125, shift)))
        val linux = checkNotNull(FractionalWheelPan.create(false, 262, 40))
        assertEquals(2.0, linux.delta(wheel(0.0625, amount = 1)))
        assertEquals(-3.0, linux.delta(wheel(-0.0625, amount = 1)))
    }

    @Test
    fun `new Windows and Linux wheels keep their own signs and factors`() {
        val win = checkNotNull(FractionalWheelPan.create(true, 263, 40))
        assertEquals(50.0, win.delta(wheel(0.5)))
        assertEquals(-50.0, win.delta(wheel(0.5, shift)))
        val linux = checkNotNull(FractionalWheelPan.create(false, 263, 28))
        assertEquals(14.0, linux.delta(wheel(0.5, shift, 1)))
        assertEquals(42.0, linux.delta(wheel(0.5)))
    }

    @Test
    fun `both axis orders preserve distance and a delayed reversal returns to the start`() {
        val pan = checkNotNull(FractionalWheelPan.create(true, 263, 40))
        val x = wheel(-0.125, shift)
        val y = wheel(0.0625)
        for (pair in listOf(listOf(x, y), listOf(y, x))) {
            pan.reset()
            val scroll = TrackpadScrollAccumulator()
            repeat(12) {
                for (event in pair) {
                    val delta = checkNotNull(pan.delta(event))
                    if (event.isShiftDown) scroll.add(delta, 0.0) else scroll.add(0.0, delta)
                }
            }
            assertEquals(TrackpadScrollDispatch(1, 144.0, 60.0), scroll.dispatchIfIdle())
            repeat(60) { scroll.add(0.0, 8.0) }
            repeat(60) { scroll.add(0.0, -8.0) }
            assertNull(scroll.dispatchIfIdle())
            scroll.acknowledge(1)
            assertNull(scroll.dispatchIfIdle())
        }
    }

    @Test
    fun `current platforms only carry fractional ticks along a continuous axis`() {
        val pan = checkNotNull(FractionalWheelPan.create(true, 263, 40))
        val vertical = wheel(0.0625)
        assertEquals(5.0, pan.delta(vertical))
        assertEquals(6.0, pan.delta(vertical))
        assertEquals(5.0, pan.delta(vertical))
        assertEquals(-5.0, pan.delta(wheel(-0.0625)))
        assertEquals(5.0, pan.delta(wheel(-0.0625, shift)))
        assertEquals(5.0, pan.delta(vertical))
    }

    @Test
    fun `fractional ticks accumulate before the first dispatch and reset at boundaries`() {
        val pan = checkNotNull(FractionalWheelPan.create(false, 263, 40))
        val halfTick = wheel(0.0125, amount = 1)
        assertEquals(listOf(0.0, 1.0, 0.0, 1.0), List(4) { pan.delta(halfTick) })
        assertEquals(0.0, pan.delta(halfTick))
        pan.reset()
        assertEquals(0.0, pan.delta(halfTick))
        assertEquals(0.0, pan.delta(wheel(0.0125, shift, 1)))
        assertEquals(0.0, pan.delta(wheel(-0.0125, shift, 1)))
        assertEquals(-1.0, pan.delta(wheel(-0.0125, shift, 1)))
    }

    @Test
    fun `integer wheels zoom and JBR touch never enter the fractional path`() {
        assertNull(FractionalWheelPan.create(false, 263, 0))
        assertNull(FractionalWheelPan.create(true, 261, -1))
        val pan = checkNotNull(FractionalWheelPan.create(true, 263, 40))
        val previous = wheel(0.0625)
        assertEquals(5.0, pan.delta(previous))
        for (rotation in listOf(0.0, -1.0, 1.0, Double.NaN, Double.POSITIVE_INFINITY)) {
            assertNull(pan.delta(wheel(rotation, shift)))
        }
        for (mod in listOf(InputEvent.CTRL_DOWN_MASK, InputEvent.META_DOWN_MASK, InputEvent.ALT_DOWN_MASK)) {
            assertNull(pan.delta(wheel(0.5, mod)))
        }
        for (type in MouseWheelEvent.WHEEL_BLOCK_SCROLL..4) {
            assertNull(pan.delta(wheel(0.5, type = type)))
        }
    }
}
