import type {
    CiTarget,
    ReleaseErrorCode,
    ReleaseErrorResponse,
    ReleaseResponse,
} from '~/v2/admin/releases/types';
import type { ApiKeyScope } from './lib';

/** Error kinds the CI routes answer with: the release routes' and two of their own. */
export type CiErrorCode =
    | ReleaseErrorCode
    /** The version already exists and isn't this key's draft. */
    | 'release_exists'
    /** The manifest's branch isn't in the key's `branches`. */
    | 'branch_not_allowed';

/** The body of a refused CI request; the release routes' shape with the CI codes. */
export type CiErrorResponse = Omit<ReleaseErrorResponse, 'code'> & {
    code: CiErrorCode;
};

/** `GET /whoami`: the key and where its builds go. */
export interface CiWhoamiResponse {
    name: string;
    scope: ApiKeyScope;
    /** ISO date-time. */
    expiresAt: string;
    target: CiTarget | null;
}

/** One build file the workflow `PUT`s, then finishes with `uploadId`. */
export interface CiUpload {
    buildId: string;
    /** The build's key, as the manifest named it. */
    name: string;
    /** Sent back to `POST /releases/{id}/builds/{buildId}/upload/finish`. */
    uploadId: string;
    url: string;
    method: 'PUT';
    /** Headers the `PUT` must carry. */
    headers: { 'Content-Type': string };
    /** When the URL stops working; a `PUT` already started keeps going. */
    expiresAt: string;
}

/**
 * `POST /releases` and `PUT /releases/{id}`: the release as stored, and an upload for each of
 * its builds that has no verified file.
 */
export interface CiReleaseResponse {
    release: ReleaseResponse;
    uploads: CiUpload[];
}
