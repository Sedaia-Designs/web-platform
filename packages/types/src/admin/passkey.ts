/** A credential as offered in `allowCredentials`. */
export interface PasskeyDescriptor {
    credential_id: string;
    transports: string[];
}

/** A stored credential, as `verifyAuthenticationResponse` needs it. */
export interface Passkey {
    public_key_cose: Uint8Array;
    sign_count: number;
    transports: string[];
    /** The WebAuthn BE flag: a syncable key. Only keys without it can elevate. */
    backup_eligible: boolean;
}

/** A verified registration for `insertPasskey`. */
export interface NewPasskey {
    credentialId: string;
    userId: string;
    publicKeyCose: Uint8Array;
    signCount: number;
    transports: string[];
    backupEligible: boolean;
    nickname: string | null;
}
