import {defineConfig} from 'vitest/config';

// Tests run in Node without the Cloudflare and PWA plugins.
export default defineConfig({test: {include: ['test/**/*.test.ts'], environment: 'node'}});
