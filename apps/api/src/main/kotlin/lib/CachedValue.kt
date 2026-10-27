package org.sedaiadesigns.api.lib

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlin.time.Duration
import kotlin.time.TimeMark
import kotlin.time.TimeSource

/**
 * Loads a value on the IO dispatcher and reuses it until [ttl] has passed.
 *
 * Concurrent callers that find the value missing or expired wait for a single load
 * instead of each running [load], so a slow database is queried once per expiry.
 * A failed load is not cached; the next caller tries again.
 */
internal class CachedValue<T : Any>(private val ttl: Duration, private val load: () -> T) {
    private class Entry<T>(val value: T, val loadedAt: TimeMark)

    private val mutex = Mutex()

    @Volatile
    private var entry: Entry<T>? = null

    suspend fun get(): T {
        fresh()?.let { return it }
        return mutex.withLock {
            fresh() ?: withContext(Dispatchers.IO) { load() }.also {
                entry = Entry(it, TimeSource.Monotonic.markNow())
            }
        }
    }

    private fun fresh(): T? = entry?.takeIf { it.loadedAt.elapsedNow() < ttl }?.value
}
