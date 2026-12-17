package com.agustinbanchio.excalidraw.editor

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class TrackpadScrollAccumulatorTest {
    @Test
    fun `coalesces samples before dispatch`() {
        val accumulator = TrackpadScrollAccumulator()
        accumulator.add(10.0, 0.0)
        accumulator.add(-2.0, 5.0)

        assertEquals(TrackpadScrollDispatch(1, 8.0, 5.0), accumulator.dispatchIfIdle())
    }

    @Test
    fun `keeps accumulating while a dispatch is in flight`() {
        val accumulator = TrackpadScrollAccumulator()
        accumulator.add(10.0, 0.0)
        val first = accumulator.dispatchIfIdle()!!
        accumulator.add(4.0, 7.0)
        accumulator.add(1.0, -2.0)

        assertNull(accumulator.dispatchIfIdle())
        assertFalse(accumulator.acknowledge(first.sequence + 1))
        assertTrue(accumulator.acknowledge(first.sequence))
        assertEquals(TrackpadScrollDispatch(2, 5.0, 5.0), accumulator.dispatchIfIdle())
    }

    @Test
    fun `a gesture boundary drains pending movement without blocking the next gesture`() {
        val accumulator = TrackpadScrollAccumulator()
        accumulator.add(4.0, 0.0)
        val first = accumulator.dispatchIfIdle()!!
        accumulator.add(1.0, -3.0)
        val tail = accumulator.finishGesture()!!
        assertEquals(TrackpadScrollDispatch(2, 1.0, -3.0), tail)
        assertNull(accumulator.finishGesture())

        accumulator.add(0.0, 7.0)
        val zoom = accumulator.dispatchIfIdle()!!
        assertEquals(TrackpadScrollDispatch(3, 0.0, 7.0), zoom)
        assertFalse(accumulator.acknowledge(first.sequence))
        assertFalse(accumulator.acknowledge(tail.sequence))
        assertTrue(accumulator.acknowledge(zoom.sequence))
    }

    @Test
    fun `reset drops pending and in-flight movement`() {
        val accumulator = TrackpadScrollAccumulator()
        accumulator.add(10.0, 20.0)
        val dispatch = accumulator.dispatchIfIdle()!!

        accumulator.reset()

        assertFalse(accumulator.acknowledge(dispatch.sequence))
        assertNull(accumulator.dispatchIfIdle())
    }

    @Test
    fun `small pans including the threshold stay in one frame`() {
        val accumulator = TrackpadScrollAccumulator()
        accumulator.add(0.25, -64.0)
        assertEquals(TrackpadScrollDispatch(1, 0.25, -64.0), accumulator.dispatchIfIdle())
        assertFalse(accumulator.hasPending)
    }

    @Test
    fun `a burst behind a slow frame drains in three acknowledged steps`() {
        val accumulator = TrackpadScrollAccumulator()
        accumulator.add(3.0, 0.0)
        val first = accumulator.dispatchIfIdle()!!
        repeat(8) { accumulator.add(33.0, 0.0) }
        assertNull(accumulator.dispatchIfIdle())
        assertTrue(accumulator.acknowledge(first.sequence))

        for (sequence in 2L..4L) {
            assertEquals(TrackpadScrollDispatch(sequence, 88.0, 0.0), accumulator.dispatchIfIdle())
            assertFalse(accumulator.acknowledge(sequence - 1))
            assertNull(accumulator.dispatchIfIdle())
            assertTrue(accumulator.acknowledge(sequence))
        }
        assertFalse(accumulator.hasPending)
        assertNull(accumulator.dispatchIfIdle())
    }

    @Test
    fun `even a very large diagonal preserves direction and fractional distance`() {
        val accumulator = TrackpadScrollAccumulator()
        accumulator.add(-1_000.25, 100.025)
        var x = 0.0
        var y = 0.0
        repeat(3) {
            val step = accumulator.dispatchIfIdle()!!
            assertEquals(-step.deltaX / 10, step.deltaY, 1e-10)
            x += step.deltaX
            y += step.deltaY
            assertTrue(accumulator.acknowledge(step.sequence))
        }
        assertEquals(-1_000.25, x, 1e-10)
        assertEquals(100.025, y, 1e-10)
        assertFalse(accumulator.hasPending)
    }

    @Test
    fun `new movement joins a split pan and only the reversed axis loses its tail`() {
        val accumulator = TrackpadScrollAccumulator()
        accumulator.add(100.0, 40.0)
        assertEquals(TrackpadScrollDispatch(1, 50.0, 20.0), accumulator.dispatchIfIdle())
        accumulator.add(2.0, 3.0)
        accumulator.add(-0.25, 0.0)
        assertTrue(accumulator.acknowledge(1))
        assertEquals(TrackpadScrollDispatch(2, -0.25, 23.0), accumulator.dispatchIfIdle())
        assertFalse(accumulator.hasPending)
    }

    @Test
    fun `reversing a large backlog before its first dispatch cancels the old direction`() {
        val accumulator = TrackpadScrollAccumulator()
        accumulator.add(0.0, 1.0)
        accumulator.dispatchIfIdle()
        repeat(4) { accumulator.add(0.0, -40.0) }
        accumulator.add(0.0, 0.5)
        assertTrue(accumulator.acknowledge(1))
        assertEquals(TrackpadScrollDispatch(2, 0.0, 0.5), accumulator.dispatchIfIdle())
        assertFalse(accumulator.hasPending)
    }

    @Test
    fun `moving the pointer drains only unreversed movement at the old position`() {
        val accumulator = TrackpadScrollAccumulator()
        accumulator.add(267.0, -90.0)
        assertEquals(TrackpadScrollDispatch(1, 89.0, -30.0), accumulator.dispatchIfIdle())
        val previous = accumulator.add(-5.0, 0.0, pointerMoved = true)
        assertEquals(TrackpadScrollDispatch(2, 0.0, -60.0), previous)
        assertEquals(TrackpadScrollDispatch(3, -5.0, 0.0), accumulator.dispatchIfIdle())
        assertFalse(accumulator.acknowledge(1))
        assertFalse(accumulator.acknowledge(2))
        assertTrue(accumulator.acknowledge(3))
    }

    @Test
    fun `zoom interrupts a split pan and is never split itself`() {
        val accumulator = TrackpadScrollAccumulator()
        accumulator.add(267.0, 0.0)
        val pan = accumulator.dispatchIfIdle()!!
        assertNull(accumulator.finishGesture(startingZoom = true))
        assertFalse(accumulator.hasPending)
        accumulator.add(0.0, -120.0, isZoom = true)
        assertEquals(TrackpadScrollDispatch(2, 0.0, -120.0), accumulator.dispatchIfIdle())
        assertFalse(accumulator.acknowledge(pan.sequence))
        assertFalse(accumulator.hasPending)
    }

    @Test
    fun `zoom still receives the small unsplit pan before changing scale`() {
        val accumulator = TrackpadScrollAccumulator()
        accumulator.add(10.0, 0.0)
        assertEquals(TrackpadScrollDispatch(1, 10.0, 0.0), accumulator.finishGesture(startingZoom = true))
        accumulator.add(0.0, 80.0)
        assertNull(accumulator.finishGesture(startingZoom = true))
        assertFalse(accumulator.hasPending)
    }

    @Test
    fun `reset drops a split pan without losing small adjustments to the next gesture`() {
        val accumulator = TrackpadScrollAccumulator()
        accumulator.add(150.0, 0.0)
        val pan = accumulator.dispatchIfIdle()!!
        accumulator.reset()
        accumulator.add(8.0, 0.0)
        accumulator.add(-1.0, 0.0)
        assertEquals(TrackpadScrollDispatch(2, 7.0, 0.0), accumulator.dispatchIfIdle())
        assertFalse(accumulator.acknowledge(pan.sequence))
        assertFalse(accumulator.hasPending)
    }
}
