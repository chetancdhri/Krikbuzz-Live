import { defineConfig } from 'vitest/config';

const PG = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5433/krikbuzz_test?connection_limit=30';
const REDIS = process.env.TEST_REDIS_URL ?? 'redis://localhost:6380/1';

export default defineConfig({
  test: {
    globals: false,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globalSetup: ['tests/globalSetup.ts'],
    fileParallelism: false,
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
    testTimeout: 30000,
    hookTimeout: 60000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: PG,
      REDIS_URL: REDIS,
      REDIS_PREFIX: 'krik-test',
      JWT_SECRET: 'test-secret-test-secret-test-secret',
      SIM_AUTOSTART: 'false',
      SIM_INTERVAL_MS: '200',
      MATCH_OVERS: '20',
      AI_PROVIDER: 'none',
      AI_COMMENTARY: 'all',
      RUN_WORKERS: 'true',
      ADMIN_EMAIL: 'admin@test.local',
      ADMIN_PASSWORD: 'AdminPass123!',
      CHAT_RATE_LIMIT: '5',
      CHAT_RATE_WINDOW_MS: '10000',
      LOG_LEVEL: 'silent',
    },
  },
});
