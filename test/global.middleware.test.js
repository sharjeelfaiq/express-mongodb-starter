import "./helpers/env.js";
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import express from "express";
import createError from "http-errors";

import {
  applyGlobalMiddleware,
  serializeError,
} from "#middlewares/global.middleware.js";
import { setErrorReporter } from "#lib/errorReporter.lib.js";

let server;
let base;

before(async () => {
  const app = express();
  const router = express.Router();
  router.post("/echo", (req, res) => res.json(req.body));
  router.get("/item/:id", (req, res) => res.json({ id: req.params.id }));
  router.get("/conflict", () => {
    throw createError(409, "already exists");
  });
  router.get("/boom", () => {
    throw new Error("internal failure");
  });
  router.patch("/notifications/:id", () => {
    const error = new Error("Cast to ObjectId failed");
    error.name = "CastError";
    throw error;
  });
  router.post("/duplicate-key", () => {
    const error = new Error(
      "E11000 duplicate key error collection: db.users index: username_1 dup key: { username: 'alice' }",
    );
    error.code = 11000;
    error.keyPattern = { username: 1 };
    throw error;
  });
  router.post("/validation-error", () => {
    const error = new Error("User validation failed");
    error.name = "ValidationError";
    error.errors = {
      firstName: { message: "First name must be at least 2 characters long" },
    };
    throw error;
  });
  applyGlobalMiddleware(app, router);
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

afterEach(() => setErrorReporter(null));

after(async () => {
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
});

const request = (path, options) => fetch(`${base}${path}`, options);

test("global validation rejects nested unsafe fields and HTML markup", async () => {
  const unsafeBodies = [
    { nested: { $where: "x" } },
    { nested: [{ "a.b": 1 }] },
    { nested: { constructor: "x" } },
    { text: "<script>bad</script>" },
  ];
  for (const body of unsafeBodies) {
    const result = await request("/echo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    assert.equal(result.status, 400);
  }
  assert.equal((await request("/item/one?name%2Efirst=x")).status, 400);
  assert.equal((await request("/item/one?name=Ada")).status, 200);
});

test("metrics require the operator token and count requests and errors", async () => {
  assert.equal((await request("/metrics")).status, 401);
  assert.equal(
    (await request("/metrics", { headers: { authorization: "Bearer bad" } }))
      .status,
    401,
  );
  assert.equal((await request("/boom")).status, 500);
  // Metrics are recorded on the response's "finish" event, which can run
  // after the client already has the response. Poll briefly so a slow CI
  // runner does not read /metrics before /boom is counted.
  const readMetrics = async () => {
    const response = await request("/metrics", {
      headers: { authorization: "Bearer unit-metrics-secret" },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return response.json();
  };
  let metrics = await readMetrics();
  for (let i = 0; i < 40 && metrics.errors.server < 1; i++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    metrics = await readMetrics();
  }
  assert.equal(metrics.errors.client >= 2, true);
  assert.equal(metrics.errors.server >= 1, true);
  assert.equal(
    metrics.requests.some(
      (item) => item.route === "/boom" && item.status === 500,
    ),
    true,
  );
  assert.equal(
    metrics.requests.every((item) => item.totalDurationMs >= 0),
    true,
  );
  assert.doesNotMatch(
    JSON.stringify(metrics),
    /unit-metrics-secret|internal failure/,
  );
});

test("an invalid id (Mongoose CastError) returns 400, not 500", async () => {
  const response = await request("/notifications/abc", { method: "PATCH" });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).message, "Invalid id");
});

test("a MongoDB duplicate key error returns 400 without leaking E11000", async () => {
  const response = await request("/duplicate-key", { method: "POST" });
  const body = await response.json();
  assert.equal(response.status, 400);
  assert.equal(body.message.includes("E11000"), false);
  assert.match(body.message, /username/i);
});

test("a Mongoose ValidationError returns 400 with field messages", async () => {
  const response = await request("/validation-error", { method: "POST" });
  const body = await response.json();
  assert.equal(response.status, 400);
  assert.equal(body.message, "First name must be at least 2 characters long");
});

test("production error serialization omits stacks and hides unexpected messages", () => {
  const error = new Error("E11000 duplicate key error");
  assert.deepEqual(serializeError(error, "production"), {
    status: 500,
    message: "Something went wrong",
  });

  const httpError = createError(500, "Failed to send email.");
  assert.deepEqual(serializeError(httpError, "production"), {
    status: 500,
    message: "Failed to send email.",
  });

  const castError = new Error("Cast to ObjectId failed");
  castError.name = "CastError";
  assert.deepEqual(serializeError(castError, "production"), {
    status: 400,
    message: "Invalid id",
  });

  assert.deepEqual(serializeError(error, "development"), {
    status: 500,
    message: "E11000 duplicate key error",
    stack: error.stack,
  });

  const duplicateKeyError = new Error(
    "E11000 duplicate key error collection: db.users index: username_1 dup key: { username: 'alice' }",
  );
  duplicateKeyError.code = 11000;
  duplicateKeyError.keyPattern = { username: 1 };
  const serializedDuplicate = serializeError(duplicateKeyError, "production");
  assert.equal(serializedDuplicate.status, 400);
  assert.equal(serializedDuplicate.message.includes("E11000"), false);
  assert.equal("stack" in serializedDuplicate, false);

  const validationError = new Error("User validation failed");
  validationError.name = "ValidationError";
  validationError.errors = {
    firstName: { message: "First name must be at least 2 characters long" },
  };
  assert.deepEqual(serializeError(validationError, "production"), {
    status: 400,
    message: "First name must be at least 2 characters long",
  });
});

test("5xx errors are forwarded to the registered reporter", async () => {
  const reports = [];
  setErrorReporter((error, context) => {
    reports.push({ message: error.message, context });
  });

  const response = await request("/boom?x=1");

  assert.equal(response.status, 500);
  assert.equal(reports.length, 1);
  assert.equal(reports[0].message, "internal failure");
  assert.deepEqual(reports[0].context, {
    status: 500,
    method: "GET",
    path: "/boom?x=1",
    dsn: "",
  });
});

test("4xx errors and unknown routes are not reported", async () => {
  let calls = 0;
  setErrorReporter(() => {
    calls += 1;
  });

  assert.equal((await request("/conflict")).status, 409);
  assert.equal((await request("/missing")).status, 404);
  assert.equal(calls, 0);
});

test("a failing reporter does not change the error response", async () => {
  setErrorReporter(async () => {
    throw new Error("reporter down");
  });

  const response = await request("/boom");

  assert.equal(response.status, 500);
  assert.equal((await response.json()).message, "internal failure");
});

const jsonPost = (path, headers = {}) =>
  request(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ name: "Ada" }),
  });

test("CORS credentials are granted only to allowed origins", async () => {
  const allowed = await request("/item/one", {
    headers: { origin: "http://localhost:3000" },
  });
  assert.equal(
    allowed.headers.get("access-control-allow-origin"),
    "http://localhost:3000",
  );
  assert.equal(allowed.headers.get("access-control-allow-credentials"), "true");

  const other = await request("/item/one", {
    headers: { origin: "https://evil.example" },
  });
  assert.equal(other.status, 200);
  assert.equal(other.headers.get("access-control-allow-origin"), null);

  const preflight = await request("/echo", {
    method: "OPTIONS",
    headers: {
      origin: "https://evil.example",
      "access-control-request-method": "POST",
    },
  });
  assert.equal(preflight.headers.get("access-control-allow-origin"), null);
});

test("state-changing requests from untrusted origins are blocked", async () => {
  for (const origin of ["https://evil.example", "null"]) {
    const blocked = await jsonPost("/echo", { origin });
    assert.equal(blocked.status, 403, origin);
    assert.equal((await blocked.json()).message, "Cross-site request blocked");
  }
  const crossSiteNoOrigin = await jsonPost("/echo", {
    "sec-fetch-site": "cross-site",
  });
  assert.equal(crossSiteNoOrigin.status, 403);
});

test("state-changing requests from trusted origins and non-browser clients pass", async () => {
  for (const headers of [
    { origin: "http://localhost:3000" }, // FRONTEND_URL
    { origin: "http://localhost:8000" }, // BACKEND_URL, for Swagger UI
    { "sec-fetch-site": "same-origin" },
    {}, // curl, Postman, server-to-server
  ]) {
    const response = await jsonPost("/echo", headers);
    assert.equal(response.status, 200, JSON.stringify(headers));
    assert.deepEqual(await response.json(), { name: "Ada" });
  }
  const read = await request("/item/one", {
    headers: { origin: "https://evil.example" },
  });
  assert.equal(read.status, 200);
});
