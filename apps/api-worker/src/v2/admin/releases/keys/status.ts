import { API_KEY_EXPIRING_DAYS } from '~/v2/ci/lib/constants';
import type { ApiKeyStatus, ApiKeySummary } from '../types';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Where a key stands at `now`, first match wins: revoked, expired (expires at or before `now`),
 * expiring (expires within {@link API_KEY_EXPIRING_DAYS} days, so an unused key about to
 * expire reads as expiring), unused (never used), otherwise active.
 */
export function apiKeyStatus(
    key: Pick<ApiKeySummary, 'revokedAt' | 'expiresAt' | 'lastUsedAt'>,
    now: Date = new Date(),
): ApiKeyStatus {
    if (key.revokedAt !== null) return 'revoked';
    const expires = new Date(key.expiresAt).getTime();
    if (expires <= now.getTime()) return 'expired';
    if (expires - now.getTime() <= API_KEY_EXPIRING_DAYS * DAY_MS) {
        return 'expiring';
    }
    return key.lastUsedAt === null ? 'unused' : 'active';
}
