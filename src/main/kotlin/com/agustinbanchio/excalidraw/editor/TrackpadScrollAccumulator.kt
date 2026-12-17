package com.agustinbanchio.excalidraw.editor

import kotlin.math.abs
import kotlin.math.ceil

// Keep ordinary trackpad samples together and bound the tail of a large flick.
private const val PAN_STEP_PX = 64.0
private const val MAX_PAN_STEPS = 3
private const val FALLBACK_REFRESH_HZ = 60
private const val SLOW_FRAME_MS = 34L // Two frame intervals at 60 Hz.

internal fun trackpadFrameDelayMs(refreshRate: Int?, splitPan: Boolean, waitForAxis: Boolean = false): Int {
    // With no display rate, still allow a frame for the second axis or the next split step.
    val rate = refreshRate ?: if (splitPan || waitForAxis) FALLBACK_REFRESH_HZ else return 0
    return ceil(1_000.0 / rate).toInt().coerceAtLeast(1)
}

internal data class TrackpadScrollDispatch(
    val sequence: Long,
    val deltaX: Double,
    val deltaY: Double,
)

internal class TrackpadScrollAccumulator {
    private var nextSequence = 1L
    private var pendingDeltaX = 0.0
    private var pendingDeltaY = 0.0
    // Zero for a normal batch, positive until the last part of a split pan is sent.
    private var panStepsRemaining = 0

    var inFlightSequence: Long? = null
        private set

    val hasPending: Boolean
        get() = pendingDeltaX != 0.0 || pendingDeltaY != 0.0

    val hasSplitPan: Boolean
        get() = panStepsRemaining > 0

    private val distance: Double
        get() = maxOf(abs(pendingDeltaX), abs(pendingDeltaY))

    // If the pointer moved, return any previous batch for delivery at its original position.
    fun add(
        deltaX: Double,
        deltaY: Double,
        isZoom: Boolean = false,
        pointerMoved: Boolean = false,
    ): TrackpadScrollDispatch? {
        cancelReversedPan(deltaX, deltaY)
        val previous = if (pointerMoved && hasPending) finishGesture() else null
        pendingDeltaX += deltaX
        pendingDeltaY += deltaY
        panStepsRemaining = when {
            isZoom -> 0
            distance > PAN_STEP_PX -> ceil(distance / PAN_STEP_PX).toInt().coerceAtMost(MAX_PAN_STEPS)
            panStepsRemaining > 0 -> 1
            else -> 0
        }
        return previous
    }

    // A reversal supersedes undelivered pan steps on that axis only, even when
    // the next sample will be handled directly by JCEF.
    fun cancelReversedPan(deltaX: Double, deltaY: Double) {
        if (!hasSplitPan) return
        if (pendingDeltaX * deltaX < 0) pendingDeltaX = 0.0
        if (pendingDeltaY * deltaY < 0) pendingDeltaY = 0.0
        if (!hasPending) panStepsRemaining = 0
    }

    fun dispatchIfIdle(): TrackpadScrollDispatch? {
        if (inFlightSequence != null) return null
        return takePending()?.also { inFlightSequence = it.sequence }
    }

    // A zoom must anchor to the current view without a jump from a split pan.
    // Invalidate the old sequence so late replies cannot release the next gesture.
    fun finishGesture(startingZoom: Boolean = false): TrackpadScrollDispatch? {
        if (startingZoom && panStepsRemaining > 0) {
            reset()
            return null
        }
        inFlightSequence = null
        panStepsRemaining = 0
        return takePending()
    }

    private fun takePending(): TrackpadScrollDispatch? {
        if (!hasPending) return null
        // Use the same divisor on both axes to preserve the direction of a diagonal.
        val steps = panStepsRemaining.coerceAtLeast(1)
        val dispatch = TrackpadScrollDispatch(nextSequence++, pendingDeltaX / steps, pendingDeltaY / steps)
        pendingDeltaX -= dispatch.deltaX
        pendingDeltaY -= dispatch.deltaY
        panStepsRemaining = steps - 1
        return dispatch
    }

    fun acknowledge(sequence: Long, elapsedMs: Long = 0, isWindows: Boolean = false): Boolean {
        if (sequence != inFlightSequence) return false

        inFlightSequence = null
        // Slow Windows redraws make a long tail costly. Keep the last step
        // marked as split so a reversal or zoom can still cancel it.
        if (isWindows && elapsedMs >= SLOW_FRAME_MS && panStepsRemaining > 1) {
            panStepsRemaining = if (distance <= 2 * PAN_STEP_PX) 1 else 2
        }
        return true
    }

    fun reset() {
        panStepsRemaining = 0
        pendingDeltaX = 0.0
        pendingDeltaY = 0.0
        inFlightSequence = null
    }
}
