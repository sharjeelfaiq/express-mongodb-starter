import "./helpers/env.js";
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import nodemailer from "nodemailer";

import { env } from "#config/env.config.js";
import { sendEmail } from "#lib/email.lib.js";
import { logger } from "#lib/logger.lib.js";
import { generateOtp } from "#lib/otp.lib.js";

// No test sender is installed in this file, so sendEmail runs for real up to the SMTP transport.
const sendMail = mock.fn(async () => ({ accepted: ["a@test.dev"] }));
mock.method(nodemailer, "createTransport", () => ({ sendMail }));

afterEach(() => sendMail.mock.resetCalls());

test("sendEmail rejects unsupported template types", async () => {
  await assert.rejects(
    sendEmail("nope", { email: "a@test.dev", subject: "s" }),
    { status: 400 },
  );
});

test("sendEmail requires a recipient and subject", async () => {
  await assert.rejects(sendEmail("otp-email", { subject: "s" }), {
    status: 400,
  });
  await assert.rejects(sendEmail("otp-email", { email: "a@test.dev" }), {
    status: 400,
  });
});

test("sendEmail sends to exactly one address", async () => {
  for (const email of [
    ["a@test.dev", "b@test.dev"],
    "a@test.dev, b@test.dev",
    "a@test.dev;b@test.dev",
    { address: "a@test.dev" },
  ]) {
    await assert.rejects(
      sendEmail("otp-email", { email, subject: "s", otpCode: "1" }),
      { status: 400 },
    );
  }
  assert.equal(sendMail.mock.callCount(), 0);
});

test("sendEmail renders the template with HTML-escaped variables", async () => {
  await sendEmail("otp-email", {
    email: "a@test.dev",
    subject: "Code",
    otpCode: "<b>123456</b>",
  });

  const message = sendMail.mock.calls[0].arguments[0];
  assert.equal(message.to, "a@test.dev");
  assert.equal(message.from, "sender@test.dev");
  assert.match(message.html, /&lt;b&gt;123456&lt;\/b&gt;/);
  assert.doesNotMatch(message.html, /<b>123456<\/b>/);
});

test("sendEmail maps transport failures to a 500", async () => {
  sendMail.mock.mockImplementationOnce(async () => {
    throw new Error("connection refused");
  });
  await assert.rejects(
    sendEmail("otp-email", {
      email: "a@test.dev",
      subject: "s",
      otpCode: "1",
    }),
    { status: 500, message: "Failed to send email." },
  );
});

test("sendEmail logs the names of template variables that were not filled", async (t) => {
  const warn = t.mock.method(logger, "warn", () => {});
  await sendEmail("otp-email", { email: "a@test.dev", subject: "s" });
  assert.deepEqual(
    warn.mock.calls.map((call) => call.arguments),
    [["Unmatched template variables: ${otpCode}"]],
  );
});

const TEMPLATES = {
  "otp-email": { otpCode: "123456" },
  "reset-password": { resetToken: "t", FRONTEND_URL: "http://localhost:3000" },
  "verification-email": {
    verificationToken: "t",
    BACKEND_URL: "http://localhost:8000",
  },
  "verification-success": { FRONTEND_URL: "http://localhost:3000" },
};

const render = async (type) => {
  await sendEmail(type, {
    email: "a@test.dev",
    subject: "s",
    ...TEMPLATES[type],
  });
  return sendMail.mock.calls.at(-1).arguments[0].html;
};

test("every template fills APP_NAME and the current year, with no placeholders left", async () => {
  for (const type of Object.keys(TEMPLATES)) {
    const html = await render(type);
    assert.ok(html.includes(env.APP_NAME), type);
    assert.match(html, new RegExp(String(new Date().getFullYear())), type);
    assert.doesNotMatch(html, /\$\{[^}]+\}/, type);
    assert.doesNotMatch(html, /App Service|2025/, type);
  }
});

test("the OTP email describes the code that generateOtp makes", async () => {
  const { rawOtp, expiresAt } = await generateOtp();
  const html = await render("otp-email");
  assert.match(html, new RegExp(`${rawOtp.length}-digit code`));
  const minutes = Math.round((expiresAt.getTime() - Date.now()) / 60000);
  // The template uses a non-breaking space before "minutes"; \s matches it.
  assert.match(html, new RegExp(`expires\\s+in\\s+${minutes}\\s+minutes`));
});

test("the verification success email has no text from other products", async () => {
  const html = await render("verification-success");
  assert.doesNotMatch(html, /text-to-speech|pricing plan|audio/i);
});
