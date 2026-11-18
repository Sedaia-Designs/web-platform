import { login } from './core.ts';
import { passkey } from './passkey.ts';
import { password } from './password.ts';

// Each step is its own router, mounted under /v2/admin/login. `core.ts` adds the
// per-IP rate limit first, so it covers every route mounted here.
login.route('/password', password);
login.route('/passkey', passkey);

export { login };
