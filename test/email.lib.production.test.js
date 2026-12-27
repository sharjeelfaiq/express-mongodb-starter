import "./helpers/env.js";
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import nodemailer from "nodemailer";

// env.config.js reads NODE_ENV at import time, so set production before
// importing anything from src/. Production also requires PORT and refuses a
// short JWT secret.
process.env.NODE_ENV = "production";
process.env.PORT = "8000";
process.env.JWT_SECRET_KEY = "unit-test-secret-of-at-least-32-characters";

const { sendEmail } = await import("#lib/email.lib.js");
const { logger } = await import("#lib/logger.lib.js");

test("in production, a failed send logs only the reason and hides it from the client", async () => {
  const smtpError = Object.assign(new Error("connect ECONNREFUSED"), {
    code: "ESOCKET",
    command: "CONN",
  });
  mock.method(nodemailer, "createTransport", () => ({
    sendMail: async () => {
      throw smtpError;
    },
  }));
  const log = mock.method(logger, "error", () => {});

  await assert.rejects(
    sendEmail("otp-email", {
      email: "a@test.dev",
      subject: "s",
      otpCode: "1",
    }),
    { status: 500, message: "Failed to send email." },
  );
  assert.deepEqual(
    log.mock.calls.map((call) => call.arguments),
    [["[Email Send Error] connect ECONNREFUSED"]],
  );
});
