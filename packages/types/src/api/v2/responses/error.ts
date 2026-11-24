/**
 * Body of a refused `/v2` request: a failed sign-in or step-up (`Invalid attempt`, or
 * the expired temporary password message), a rate limit (429) or an oversized body (413).
 */
export interface ErrorResponse {
    error: string;
}
