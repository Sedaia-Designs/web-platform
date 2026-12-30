import type { Audit } from '~/v2/admin/lib';
import type { Client } from 'pg';
import type { AppEnv } from '~/env.ts';
import type { ReleaseAction } from '../audit';
import type { Actor } from './actor';
import type { ReleaseErrorCode, ReleaseErrorResponse } from '../types';

/** What a release service call needs from its request, in place of the Hono context. */
export interface ReleaseContext {
    db: Client;
    env: AppEnv['Bindings'];
    /** The audit the caller made for the request; the service writes its entries with it. */
    audit: Audit;
    actor: Actor;
    /**
     * Makes the audit for another action, registered the way the request's own is. Publishing
     * a release switches to `release.schedule` once it knows the date is later than today.
     */
    auditFor: (action: ReleaseAction) => Promise<Audit>;
}

/**
 * A refusal the caller answers with `releaseError(c, status, code, message, extra)`. The service
 * has already audited it where today's routes do; the caller must not audit it again.
 */
export interface Refused {
    ok: false;
    status: 400 | 404 | 409 | 422 | 502;
    code: ReleaseErrorCode;
    message: string;
    extra?: Omit<ReleaseErrorResponse, 'code' | 'message'>;
}

/** What a service call returns: its result, or a {@link Refused}. */
export type Outcome<T> = ({ ok: true } & T) | Refused;

/** The refusal for a project, release or build that doesn't exist; not audited. */
export function missing(): Refused {
    return {
        ok: false,
        status: 404,
        code: 'not_found',
        message: 'Not found',
    };
}
