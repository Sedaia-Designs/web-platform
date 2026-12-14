/** Types for `ci-publish.mjs`, so the specs under `src/` can import it. */

export interface CiPublishManifestBuild {
    name: string;
    fileName: string;
    contentType?: string;
    /** The local file; relative paths are read from `baseDir`. */
    path: string;
}

export interface CiPublishManifest {
    branch: string;
    version: string;
    changelog?: string;
    notes?: string;
    builds: CiPublishManifestBuild[];
}

export interface CiPublishLogger {
    info(message: string): void;
    warn(message: string): void;
}

export interface CiPublishOptions {
    apiUrl: string;
    token: string;
    project: string;
    manifest: CiPublishManifest;
    baseDir?: string;
    idempotencyKey: string;
    publish?: boolean;
    fetch?: typeof fetch;
    logger?: CiPublishLogger;
    sleep?: (ms: number) => Promise<void>;
}

export interface CiPublishResult {
    id: string;
    state: string;
    published: boolean;
}

export class CiPublishError extends Error {
    constructor(code: string, message: string, status?: number);
    code: string;
    status: number | undefined;
}

export function ciPublish(options: CiPublishOptions): Promise<CiPublishResult>;

export function main(
    argv: string[],
    env: Record<string, string | undefined>,
): Promise<number>;
