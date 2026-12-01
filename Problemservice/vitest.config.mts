import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        environment: 'node',
        env: { NODE_ENV: 'test', LOG_TO_FILE: 'false' },
        hookTimeout: 120_000,
        testTimeout: 20_000,
        fileParallelism: false,
    },
});
