// The site's first-party analytics client (@sedaia/analytics). Page views aren't sent: the API
// reads them from Cloudflare's own request data. Events post to `/v2/analytics/events` on this
// origin, which the Worker passes to the API. Outside a browser, such as while prerendering, the
// client does nothing.

import { createAnalytics } from '@sedaia/analytics';

export const analytics = createAnalytics({ api: '' });
