import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

// helpers/env.js fills process.env with every required variable BEFORE
// anything under src/ is imported; the child processes inherit it, so the
// only difference between the two cases is the .env file in the cwd.
import { testEnv } from "./helpers/env.js";
import { env } from "#config/env.config.js";

const envConfigUrl = new URL("../src/config/env.config.js", import.meta.url);

const runProbe = (cwd) =>
  new Promise((resolve, reject) => {
    // #config/... imports only work inside the project folder, so the child
    // imports env.config.js by its full URL; envalid resolves from the
    // project's node_modules because the importing module lives there.
    const script = `
      import { envFileLoaded } from "${envConfigUrl.href}";
      console.log("envFileLoaded=" + envFileLoaded);
    `;
    const child = spawn(
      process.execPath,
      ["--input-type=module", "--eval", script],
      {
        cwd,
        env: process.env,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );

    let output = "";
    let errors = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (errors += chunk));
    child.on("exit", (code) => {
      if (code !== 0)
        reject(new Error(errors || `child exited with code ${code}`));
      else resolve(output.trim());
    });
  });

test("envFileLoaded is false when no .env file exists in the working directory", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "env-config-no-dotenv-"));
  try {
    assert.equal(await runProbe(tmp), "envFileLoaded=false");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("envFileLoaded is true when a .env file was loaded", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "env-config-with-dotenv-"));
  try {
    fs.writeFileSync(path.join(tmp, ".env"), "# loaded by the child process\n");
    assert.equal(await runProbe(tmp), "envFileLoaded=true");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("the test setup sets every variable, so a developer's .env cannot change the tests", () => {
  const missing = Object.keys(env).filter((name) => !(name in testEnv));
  assert.deepEqual(missing, [], "add these to test/helpers/env.js");
});

// Loads env.config.js in a child process with these variables on top of
// helpers/env.js, from a folder with no .env file.
const loadEnv = (overrides) =>
  new Promise((resolve) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "env-config-secret-"));
    const child = spawn(
      process.execPath,
      [
        "--input-type=module",
        "--eval",
        `import "${envConfigUrl.href}"; console.log("loaded");`,
      ],
      {
        cwd: tmp,
        env: { ...process.env, ...overrides },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("exit", (code) => {
      fs.rmSync(tmp, { recursive: true, force: true });
      resolve({ code, stdout, stderr });
    });
  });

const EXAMPLE_SECRET = "dummy_jwt_secret_key_change_me";

test("production refuses the example JWT secret and short secrets", async () => {
  for (const secret of [EXAMPLE_SECRET, "x", "a".repeat(31)]) {
    const result = await loadEnv({
      NODE_ENV: "production",
      PORT: "8000",
      JWT_SECRET_KEY: secret,
    });
    assert.equal(result.code, 1, `accepted ${JSON.stringify(secret)}`);
    assert.match(result.stderr, /- JWT_SECRET_KEY: .*at least 32 characters/);
    // The error names the variable but never prints its value.
    if (secret.length > 1) assert.ok(!result.stderr.includes(secret));
  }
});

test("production accepts a random secret of 32 characters or more", async () => {
  const result = await loadEnv({
    NODE_ENV: "production",
    PORT: "8000",
    JWT_SECRET_KEY: "k".repeat(32),
  });
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout.trim(), "loaded");
});

test("development and tests still accept short and example secrets", async () => {
  for (const NODE_ENV of ["development", "test"]) {
    for (const secret of [EXAMPLE_SECRET, "dev"]) {
      const result = await loadEnv({ NODE_ENV, JWT_SECRET_KEY: secret });
      assert.equal(result.code, 0, `${NODE_ENV} ${secret}: ${result.stderr}`);
    }
  }
});
