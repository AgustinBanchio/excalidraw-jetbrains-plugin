package com.agustinbanchio.excalidraw.editor

import java.awt.event.MouseWheelEvent
import kotlin.math.sign

private const val WHEEL_DELTA = 120
private const val PIXELS_PER_LINE = 100.0 / 3

// A zero rotation is not a switch to an ordinary wheel. JBR touch begin/end
// may carry zero movement and must still reach the gesture handler.
internal fun MouseWheelEvent.isEmptyWheelSample(): Boolean =
    (scrollType == MouseWheelEvent.WHEEL_UNIT_SCROLL || scrollType == MouseWheelEvent.WHEEL_BLOCK_SCROLL) &&
        (preciseWheelRotation == 0.0 || !preciseWheelRotation.isFinite())

// JCEF uses Windows wheel ticks and the IDE's configured wheel factor on Linux.
internal class FractionalWheelPan private constructor(
    private val factor: Int,
    private val windows: Boolean,
) {
    companion object {
        fun windows() = FractionalWheelPan(WHEEL_DELTA, windows = true)
        fun linux(factor: Int) = if (factor > 0) FractionalWheelPan(factor, windows = false) else null
    }

    private var remainder = 0.0

    private fun rotation(event: MouseWheelEvent): Double? {
        if (event.scrollType != MouseWheelEvent.WHEEL_UNIT_SCROLL || event.scrollAmount <= 0 ||
            event.isControlDown || event.isMetaDown || event.isAltDown || event.isAltGraphDown ||
            !event.preciseWheelRotation.isFinite()
        ) return null

        // Windows alone reverses the sign of horizontal wheel events.
        return if (windows && event.isShiftDown) -event.preciseWheelRotation else event.preciseWheelRotation
    }

    fun cancelReversedPan(event: MouseWheelEvent, accumulator: TrackpadScrollAccumulator) {
        val direction = rotation(event) ?: return
        if (event.isShiftDown) accumulator.cancelReversedPan(direction, 0.0)
        else accumulator.cancelReversedPan(0.0, direction)
    }

    fun delta(event: MouseWheelEvent, previous: MouseWheelEvent?): Double? {
        val rotation = rotation(event)
        if (rotation == null || rotation % 1.0 == 0.0) {
            remainder = 0.0
            return null
        }

        // Like JBCefOsrWheelRotation, carry fractional ticks only along the same axis.
        // A null previous event means the editor reset or finished the gesture.
        if (previous == null || previous.isShiftDown != event.isShiftDown ||
            previous.scrollAmount != event.scrollAmount ||
            previous.x != event.x || previous.y != event.y || rotation.sign != remainder.sign
        ) {
            remainder = 0.0
        }
        val ticks = rotation * factor + remainder
        val wholeTicks = ticks.toInt()
        remainder = ticks - wholeTicks

        // On Linux JCEF multiplies whole ticks by the scroll amount. Windows applies
        // the system lines/chars per notch before truncating to pixels.
        val scale = if (windows) {
            event.scrollAmount * PIXELS_PER_LINE / WHEEL_DELTA
        } else {
            event.scrollAmount.toDouble()
        }
        val pixels = (wholeTicks * scale).toInt()
        return if (pixels == 0) {
            // The canvas also accepts subpixel input. Don't count those ticks twice.
            remainder = 0.0
            ticks * scale
        } else {
            pixels.toDouble()
        }
    }
}
