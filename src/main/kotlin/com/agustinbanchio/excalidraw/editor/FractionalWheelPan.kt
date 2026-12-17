package com.agustinbanchio.excalidraw.editor

import java.awt.event.MouseWheelEvent
import kotlin.math.sign

private const val WINDOWS_WHEEL_DELTA = 120
private const val PIXELS_PER_LINE = 100.0 / 3

// Use the same wheel units and rounding as JBCefOsrComponent on each platform.
internal class FractionalWheelPan private constructor(
    private val windows: Boolean,
    private val baseline: Int,
    private val factor: Int,
) {
    companion object {
        fun create(windows: Boolean, baseline: Int, registryFactor: Int): FractionalWheelPan? {
            val factor = if (windows && baseline >= 263) WINDOWS_WHEEL_DELTA else registryFactor
            return if (factor > 0) FractionalWheelPan(windows, baseline, factor) else null
        }
    }

    private var remainder = 0.0
    private var horizontal = false
    private var amount = 0

    fun reset() {
        remainder = 0.0
    }

    fun delta(event: MouseWheelEvent): Double? {
        val rotation = event.preciseWheelRotation
        if (event.scrollType != MouseWheelEvent.WHEEL_UNIT_SCROLL || event.scrollAmount <= 0 ||
            event.isControlDown || event.isMetaDown || event.isAltDown || event.isAltGraphDown ||
            !rotation.isFinite() || rotation % 1.0 == 0.0
        ) {
            reset()
            return null
        }

        // A sample smaller than one tick may not dispatch anything. Keep the
        // direction here so the next sample can use the remainder.
        if (horizontal != event.isShiftDown || amount != event.scrollAmount || rotation.sign != remainder.sign) {
            reset()
        }
        horizontal = event.isShiftDown
        amount = event.scrollAmount
        val ticks = rotation * factor + remainder
        val wholeTicks = when {
            baseline < 262 -> ticks.toInt()
            baseline == 262 -> if (windows) Math.round(ticks).toInt() else -Math.round(-ticks).toInt()
            else -> ticks.toInt().also { remainder = ticks - it }
        }

        // Older JCEF multiplies by scrollAmount before CEF applies the Windows line setting.
        val units = if (windows && baseline >= 263) 1 else event.scrollAmount
        val scale = if (windows) units * event.scrollAmount * PIXELS_PER_LINE / WINDOWS_WHEEL_DELTA else units.toDouble()
        val pixels = (wholeTicks * scale).toInt().toDouble()
        return if (windows && event.isShiftDown) -pixels else pixels
    }
}
