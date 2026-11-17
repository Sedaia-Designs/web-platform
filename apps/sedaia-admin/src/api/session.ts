import { query } from '@solidjs/router';
import { redirect } from '@solidjs/web';
import { paths } from '../router';
import { User } from '../lib/user';

export const requireUser = query(async (from: string): Promise<User> => {
    const response = await fetch('v2/admin/session', { cache: 'no-store' });

    if (response.status === 401) {
        throw redirect(String(paths.login({ redirect: from })));
    }
    if (!response.ok) throw new Error('Could not check the admin session');

    return response.json();
}, 'requireUser');
