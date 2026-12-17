package com.agustinbanchio.excalidraw.editor

import java.awt.Canvas
import java.awt.event.InputEvent
import java.awt.event.MouseWheelEvent
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class WindowsTrackpadPanTest {
    private val canvas = Canvas()
    private val pan = FractionalWheelPan.windows()
    private var previous: MouseWheelEvent? = null

    private fun sample(
        rotation: Double,
        modifiers: Int = 0,
        amount: Int = 3,
        type: Int = MouseWheelEvent.WHEEL_UNIT_SCROLL,
        x: Int = 20,
    ): Double? {
        val event = MouseWheelEvent(
            canvas, MouseWheelEvent.MOUSE_WHEEL, 0, modifiers,
            x, 20, x, 20, 0, false, type, amount, rotation.toInt(), rotation,
        )
        return pan.delta(event, previous).also { previous = if (it == null) null else event }
    }

    @Test
    fun `unknown display rate still gives the second axis time to arrive`() {
        assertEquals(17, trackpadFrameDelayMs(null, splitPan = false, waitForAxis = true))
        assertEquals(9, trackpadFrameDelayMs(120, splitPan = false, waitForAxis = true))
        assertEquals(0, trackpadFrameDelayMs(null, splitPan = false))
    }

    @Test
    fun `diagonal pairs keep the same displacement in either order`() {
        val accumulator = TrackpadScrollAccumulator()
        for (horizontalFirst in listOf(true, false)) {
            var dx = 0.0
            var dy = 0.0
            repeat(12) {
                for (horizontal in listOf(horizontalFirst, !horizontalFirst)) {
                    if (horizontal) accumulator.add(sample(-0.125, InputEvent.SHIFT_DOWN_MASK)!!, 0.0)
                    else accumulator.add(0.0, sample(0.0625)!!)
                }
                val step = accumulator.dispatchIfIdle()!!
                dx += step.deltaX
                dy += step.deltaY
                accumulator.acknowledge(step.sequence)
            }
            assertEquals(144.0, dx)
            assertEquals(60.0, dy)
            previous = null
        }
    }

    @Test
    fun `single axis preserves fractional ticks until a turn or boundary`() {
        assertEquals(66.0, List(12) { sample(0.0625)!! }.sum())
        assertEquals(5.0, sample(0.0625))
        assertEquals(-5.0, sample(-0.0625))
        assertEquals(-5.0, sample(-0.0625, x = 70))
        assertEquals(-9.0, sample(-0.0625, amount = 5, x = 70))
        previous = null
        assertEquals(-5.0, sample(-0.0625, x = 70))
        assertNull(sample(1.0))
        assertEquals(-5.0, sample(-0.0625, x = 70))
    }

    @Test
    fun `rotation uses Windows lines or characters and horizontal sign`() {
        assertEquals(50.0, sample(0.5))
        assertEquals(-50.0, sample(0.5, InputEvent.SHIFT_DOWN_MASK))
        assertEquals(25.0, sample(-0.25, InputEvent.SHIFT_DOWN_MASK))
        assertEquals(-25.0, sample(-0.25))
        assertEquals(100.0, sample(0.5, amount = 6))
        assertEquals(5.0 / 6, sample(1.0 / 120)!!, 1e-8)
    }

    @Test
    fun `returning to JCEF cancels only the split axis reversed by an integer wheel step`() {
        fun remaining(dx: Double, dy: Double, modifiers: Int): TrackpadScrollDispatch? {
            val accumulator = TrackpadScrollAccumulator()
            accumulator.add(12.0, 0.0)
            accumulator.dispatchIfIdle()
            accumulator.add(dx, dy)
            val wheel = MouseWheelEvent(
                canvas, MouseWheelEvent.MOUSE_WHEEL, 0, modifiers,
                20, 20, 20, 20, 0, false, MouseWheelEvent.WHEEL_UNIT_SCROLL, 3, 1, 1.0,
            )
            assertNull(pan.delta(wheel, previous))
            pan.cancelReversedPan(wheel, accumulator)
            return accumulator.finishGesture()
        }

        val shift = InputEvent.SHIFT_DOWN_MASK
        assertEquals(TrackpadScrollDispatch(2, 0.0, 5.0), remaining(100.0, 5.0, shift))
        assertEquals(TrackpadScrollDispatch(2, 12.0, 0.0), remaining(12.0, -100.0, 0))
        assertEquals(TrackpadScrollDispatch(2, -100.0, 5.0), remaining(-100.0, 5.0, shift))
        assertEquals(TrackpadScrollDispatch(2, 12.0, 5.0), remaining(12.0, 5.0, shift))
        assertNull(remaining(100.0, 0.0, shift))
    }

    @Test
    fun `standard wheels zoom and JBR touch stay on their original paths`() {
        assertEquals(5.0, sample(0.0625))
        assertNull(sample(1.0))
        assertNull(sample(-1.0, InputEvent.SHIFT_DOWN_MASK))
        val modifiers = listOf(
            InputEvent.CTRL_DOWN_MASK, InputEvent.META_DOWN_MASK,
            InputEvent.ALT_DOWN_MASK, InputEvent.ALT_GRAPH_DOWN_MASK,
        )
        for (mask in modifiers) {
            assertNull(sample(0.5, mask))
        }
        for (type in MouseWheelEvent.WHEEL_BLOCK_SCROLL..4) assertNull(sample(0.5, type = type))
        assertNull(sample(0.5, amount = 0))
        assertNull(sample(0.0))
        assertNull(sample(Double.NaN))
        assertNull(sample(Double.POSITIVE_INFINITY))
    }
}
