package com.agustinbanchio.excalidraw.editor

import java.util.concurrent.TimeUnit

// A new input can arrive after the previous draw was already acknowledged.
// Subtract that time before rounding for Swing: 8.33 ms minus 8 ms must not cost another frame.
internal fun remainingPanDelayMs(refreshRate: Int?, fallbackMs: Int, elapsedNanos: Long): Int {
    val period = if (refreshRate != null && refreshRate > 0) {
        TimeUnit.SECONDS.toNanos(1) / refreshRate
    } else {
        TimeUnit.MILLISECONDS.toNanos(fallbackMs.toLong())
    }
    return TimeUnit.NANOSECONDS.toMillis((period - elapsedNanos.coerceAtLeast(0)).coerceAtLeast(0)).toInt()
}
