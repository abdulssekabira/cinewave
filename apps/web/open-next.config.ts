import { defineCloudflareConfig } from '@opennextjs/cloudflare';

// Every page is made fresh for each viewer, so no page cache is needed.
export default defineCloudflareConfig();
