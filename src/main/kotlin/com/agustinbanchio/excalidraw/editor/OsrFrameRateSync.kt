package com.agustinbanchio.excalidraw.editor

import java.awt.Component
import java.awt.event.FocusAdapter
import java.awt.event.FocusEvent
import java.awt.event.MouseWheelEvent
import java.awt.event.MouseWheelListener
import javax.swing.Timer

// JCEF can resume at 60 Hz while still reporting the higher requested rate.
// Reapply it after the browser has handled activation or the start of scrolling.
internal class OsrFrameRateSync(
    private val component: Component,
    private val applyRate: () -> Unit,
) : FocusAdapter(), MouseWheelListener {
    private var disposed = false
    private var lastWheelAt: Long? = null
    private val timer = Timer(SETTLE_MS) {
        if (!disposed && component.isShowing) applyRate()
    }.apply { isRepeats = false }

    init {
        component.addFocusListener(this)
        component.addMouseWheelListener(this)
    }

    override fun focusGained(event: FocusEvent) = request()

    override fun mouseWheelMoved(event: MouseWheelEvent) {
        val previous = lastWheelAt
        lastWheelAt = event.`when`
        // A trailing debounce would postpone the update for the whole gesture.
        if (previous == null || event.`when` - previous >= IDLE_MS) request()
    }

    fun request() {
        if (!disposed && component.isShowing) timer.restart()
    }

    fun onVisibilityChanged() {
        lastWheelAt = null
        if (component.isShowing) request() else timer.stop()
    }

    fun dispose() {
        disposed = true
        timer.stop()
        component.removeFocusListener(this)
        component.removeMouseWheelListener(this)
    }

    private companion object {
        const val SETTLE_MS = 100
        const val IDLE_MS = 250L
    }
}
