package com.agustinbanchio.excalidraw.editor

import java.awt.event.FocusEvent
import java.awt.event.MouseEvent
import java.awt.event.MouseWheelEvent
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import javax.swing.JComponent
import javax.swing.SwingUtilities
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull

class OsrFrameRateSyncTest {
    private class Surface : JComponent() {
        var shown = true
        override fun isShowing() = shown

        fun scroll(time: Long) {
            val event = MouseWheelEvent(
                this, MouseEvent.MOUSE_WHEEL, time, 0,
                10, 10, 10, 10, 0, false, MouseWheelEvent.WHEEL_UNIT_SCROLL, 1, 0, 0.3,
            )
            mouseWheelListeners.forEach { it.mouseWheelMoved(event) }
            assertFalse(event.isConsumed)
        }
    }

    private val surface = Surface()
    private val applied = LinkedBlockingQueue<Boolean>()

    private fun withSync(check: (OsrFrameRateSync) -> Unit) {
        lateinit var sync: OsrFrameRateSync
        SwingUtilities.invokeAndWait {
            sync = OsrFrameRateSync(surface) { applied.add(SwingUtilities.isEventDispatchThread()) }
        }
        try {
            check(sync)
        } finally {
            SwingUtilities.invokeAndWait { sync.dispose() }
        }
    }

    private fun expectUpdate() {
        assertEquals(true, assertNotNull(applied.poll(3, TimeUnit.SECONDS)))
    }

    @Test
    fun `a continuous stream does not keep restarting the refresh timer`() = withSync {
        SwingUtilities.invokeAndWait { surface.scroll(1_000) }
        expectUpdate()
        // Event times are independent of how fast the test machine runs.
        SwingUtilities.invokeAndWait { for (i in 1..80) surface.scroll(1_000L + i * 8) }
        assertNull(applied.poll(250, TimeUnit.MILLISECONDS))
        SwingUtilities.invokeAndWait { surface.scroll(2_000) }
        expectUpdate()
    }

    @Test
    fun `a hidden view cancels pending work and can reapply on the same display`() = withSync { sync ->
        SwingUtilities.invokeAndWait {
            surface.scroll(1_000)
            surface.shown = false
            sync.onVisibilityChanged()
            sync.request()
        }
        assertNull(applied.poll(250, TimeUnit.MILLISECONDS))
        SwingUtilities.invokeAndWait {
            surface.shown = true
            sync.onVisibilityChanged()
        }
        expectUpdate()
        SwingUtilities.invokeAndWait {
            val focus = FocusEvent(surface, FocusEvent.FOCUS_GAINED)
            surface.focusListeners.forEach { it.focusGained(focus) }
        }
        expectUpdate()
    }

    @Test
    fun `closing an editor cancels its pending update and removes both listeners`() {
        withSync { sync ->
            SwingUtilities.invokeAndWait {
                sync.request()
                sync.dispose()
                sync.request()
                assertFalse(sync in surface.mouseWheelListeners)
                assertFalse(sync in surface.focusListeners)
            }
        }
        assertNull(applied.poll(250, TimeUnit.MILLISECONDS))
    }
}
