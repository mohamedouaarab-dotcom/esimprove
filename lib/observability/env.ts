/**
 * Minimal environment shape accepted by the observability helpers. Using this
 * instead of `NodeJS.ProcessEnv` keeps the helpers easy to test with plain
 * objects and avoids requiring `NODE_ENV` in test fixtures.
 */
export type EnvLike = Record<string, string | undefined>;
