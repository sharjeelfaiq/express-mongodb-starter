import "./helpers/env.js";
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";

import { generateOtp } from "#lib/otp.lib.js";

test("generateOtp returns a six digit code and a matching bcrypt hash", async () => {
  const { rawOtp, hashedOtp } = await generateOtp();

  assert.match(rawOtp, /^\d{6}$/);
  assert.notEqual(hashedOtp, rawOtp);
  assert.equal(await bcrypt.compare(rawOtp, hashedOtp), true);
  assert.equal(await bcrypt.compare("000000", hashedOtp), false);
});

test("generateOtp expires the code in about five minutes", async () => {
  const before = Date.now();
  const { expiresAt } = await generateOtp();
  const ttl = expiresAt.getTime() - before;

  assert.equal(expiresAt instanceof Date, true);
  assert.equal(ttl >= 5 * 60 * 1000 && ttl < 5 * 60 * 1000 + 5000, true);
});

test("generateOtp issues a fresh salt for each hash", async () => {
  const first = await generateOtp();
  const second = await generateOtp();

  assert.notEqual(first.hashedOtp, second.hashedOtp);
});

test("generateOtp can issue 999999, the top of the six digit range", async () => {
  const randomInt = mock.method(crypto, "randomInt", (min, max) => {
    assert.equal(min, 100000);
    // The upper bound of crypto.randomInt is exclusive, so it must be
    // one past the largest six digit code.
    assert.equal(max, 1000000);
    return max - 1;
  });

  try {
    const { rawOtp } = await generateOtp();
    assert.equal(rawOtp, "999999");
  } finally {
    randomInt.mock.restore();
  }
});
