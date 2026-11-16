package org.sedaiadesigns.api.v2.admin.types

import java.time.Duration
import java.time.Instant
import java.time.temporal.ChronoUnit
import java.time.temporal.TemporalAmount
import java.util.Date
import java.util.UUID

/**
 * Represents the classification of a user within the system.
 *
 * Used to distinguish between standard users and users with elevated administrative privileges.
 */
enum class UserType() {
    DEFAULT,
    ADMIN,
    ROOT
}

enum class SessionStage() {
    EXPIRED,
    PASSWORD_VERIFIED,
    ACTIVE
}

/**
 * Represents an authenticated user session within the system.
 *
 * Contains the user identity, authorization classification, session token, login timestamp,
 * and expiration timestamp needed to validate and manage an active session.
 */
data class UserSession(
    val name: String,
    val uuid: UUID,
    val userType: UserType,

    // Session
    val sessionId: UUID,
    val tokenHash: String,
    val state: SessionStage,

    val createdAt: Instant,
    val sessionTimeout: Duration = Duration.ofHours(4),
    val expiresAt: Instant = createdAt.plus(sessionTimeout),
    val lastActivity: Instant,
    val idleTimeout: Duration = Duration.ofMinutes(5),
    val idleExpiresAt: Instant = lastActivity.plus(idleTimeout)
)
