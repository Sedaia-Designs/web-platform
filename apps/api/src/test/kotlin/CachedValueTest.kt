package org.sedaiadesigns.api

import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import org.sedaiadesigns.api.lib.CachedValue
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.time.Duration
import kotlin.time.Duration.Companion.minutes

class CachedValueTest {
    @Test
    fun concurrentCallersShareOneLoad() = runBlocking {
        val loads = AtomicInteger()
        val cache = CachedValue(5.minutes) {
            Thread.sleep(50)
            loads.incrementAndGet()
        }
        val values = List(10) { async { cache.get() } }.awaitAll()
        assertEquals(List(10) { 1 }, values)
        assertEquals(1, loads.get())
    }

    @Test
    fun expiredValueIsLoadedAgain() = runBlocking {
        val loads = AtomicInteger()
        val cache = CachedValue(Duration.ZERO) { loads.incrementAndGet() }
        assertEquals(1, cache.get())
        assertEquals(2, cache.get())
    }

    @Test
    fun failedLoadIsNotCached() = runBlocking {
        val attempts = AtomicInteger()
        val cache = CachedValue(5.minutes) {
            if (attempts.incrementAndGet() == 1) error("database unavailable")
            "catalog"
        }
        assertFailsWith<IllegalStateException> { cache.get() }
        assertEquals("catalog", cache.get())
    }
}
