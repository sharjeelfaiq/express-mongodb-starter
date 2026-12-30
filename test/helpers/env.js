// Import before any module under src/: env.config.js parses process.env at import time.
// env.config.js also loads the developer's .env, which fills every variable that
// is not set here. Set all of them, optional ones too, so that .env cannot change
// a test result or point the tests at a real Redis.
export const testEnv = {
  NODE_ENV: "test",
  PORT: "8000",
  APP_NAME: "Test App",
  DATABASE_URI: "mongodb://127.0.0.1:27017/unit-test",
  FRONTEND_URL: "http://localhost:3000",
  CORS_ORIGINS: "",
  BACKEND_URL: "http://localhost:8000",
  TRUST_PROXY: "0",
  REDIS_URL: "",
  RATE_LIMIT_GLOBAL_MAX: "100",
  RATE_LIMIT_WINDOW_MINUTES: "15",
  RATE_LIMIT_EMAIL_MAX: "5",
  RATE_LIMIT_ATTEMPT_MAX: "10",
  JWT_SECRET_KEY: "unit-test-secret",
  JWT_SHORT_EXPIRY: "15m",
  COOKIE_NAME: "access_token",
  COOKIE_HTTP_ONLY: "true",
  COOKIE_SAME_SITE: "lax",
  COOKIE_PATH: "/",
  COOKIE_SHORT_EXPIRY: "900000",
  COOKIE_LONG_EXPIRY: "604800000",
  REFRESH_COOKIE_NAME: "refresh_token",
  EMAIL_HOST: "smtp.test",
  EMAIL_SERVICE: "test",
  EMAIL_PORT: "587",
  USER_EMAIL: "sender@test.dev",
  USER_PASSWORD: "test",
  CLOUDINARY_CLOUD_NAME: "test",
  CLOUDINARY_API_KEY: "test",
  CLOUDINARY_API_SECRET: "test",
  METRICS_TOKEN: "unit-metrics-secret",
  ERROR_TRACKING_DSN: "",
};

Object.assign(process.env, testEnv);
