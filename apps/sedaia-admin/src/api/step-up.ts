import { ApiError } from '@sedaia/api';

/** The step-up a guard on the worker asked for before it would run an action. */
export type StepUpKind = 'confirmation' | 'elevation';

/**
 * The `error` of each guard's 403. `requireRole` also answers 403, with `'Forbidden'`, which no
 * step-up can fix, so the body, not the status, tells them apart.
 */
const GUARD_ERRORS: Record<string, StepUpKind> = {
    // requireDangerConfirmed: no unused password confirmation (/auth/check)
    'Confirmation required': 'confirmation',
    // requireElevated: no current security key step-up (/auth/elevate)
    'Elevation required': 'elevation',
};

/**
 * Which step-up a failed admin call needs before it can be retried, or `null` when the failure is
 * anything else, including a 403 `'Forbidden'` from a role check. The one place the client reads
 * the guards' answers.
 */
export function stepUpNeeded(error: unknown): StepUpKind | null {
    if (!(error instanceof ApiError) || error.status !== 403) return null;
    const body = error.body;
    if (typeof body !== 'object' || body === null || !('error' in body)) {
        return null;
    }
    return typeof body.error === 'string' &&
        Object.hasOwn(GUARD_ERRORS, body.error)
        ? GUARD_ERRORS[body.error]!
        : null;
}
