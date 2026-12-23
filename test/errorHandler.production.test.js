import "./helpers/env.js";
import assert from "node:assert/strict";
import { after, afterEach, before, mock, test } from "node:test";
import express from "express";
import createError from "http-errors";

// env.config.js reads NODE_ENV at import time, so set production before
// importing anything from src/. Production also requires PORT and refuses a
// short JWT secret.
process.env.NODE_ENV = "production";
process.env.PORT = "8000";
process.env.JWT_SECRET_KEY = "unit-test-secret-of-at-least-32-characters";

const { applyGlobalMiddleware } =
  await import("#middlewares/global.middleware.js");
const { logger } = await import("#lib/logger.lib.js");

const unexpectedError = new Error("E11000 duplicate key error");
const errorWithoutStack = new Error("no stack here");
errorWithoutStack.stack = undefined;
const castError = new Error("Cast to ObjectId failed");
castError.name = "CastError";

let server;
let base;

before(async () => {
  const app = express();
  const router = express.Router();
  const throwOn = (path, error) =>
    router.get(path, () => {
      throw error;
    });
  throwOn("/unexpected", unexpectedError);
  throwOn("/no-stack", errorWithoutStack);
  throwOn("/not-an-error", "plain string");
  throwOn("/http-error", createError(500, "Failed to send email."));
  throwOn("/cast-error", castError);
  applyGlobalMiddleware(app, router);
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

afterEach(() => mock.restoreAll());

after(async () => {
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
});

const requestAndLog = async (path) => {
  const log = mock.method(logger, "error", () => {});
  const response = await fetch(`${base}${path}`);
  return {
    status: response.status,
    body: await response.json(),
    logged: log.mock.calls.map((call) => call.arguments[0]),
  };
};

test("an unexpected error is logged with its stack but hidden from the client", async () => {
  const { status, body, logged } = await requestAndLog("/unexpected");

  assert.equal(status, 500);
  assert.deepEqual(body, { status: 500, message: "Something went wrong" });
  assert.deepEqual(logged, [unexpectedError.stack]);
  assert.match(logged[0], /E11000 duplicate key error\n\s+at /);
});

test("an unexpected error without a stack is still logged", async () => {
  const noStack = await requestAndLog("/no-stack");
  assert.equal(noStack.body.message, "Something went wrong");
  assert.deepEqual(noStack.logged, ["no stack here"]);

  mock.restoreAll();
  const notAnError = await requestAndLog("/not-an-error");
  assert.equal(notAnError.body.message, "Something went wrong");
  assert.deepEqual(notAnError.logged, ["plain string"]);
});

test("http-errors and CastErrors keep their response and log", async () => {
  const httpError = await requestAndLog("/http-error");
  const httpBody = { status: 500, message: "Failed to send email." };
  assert.equal(httpError.status, 500);
  assert.deepEqual(httpError.body, httpBody);
  assert.deepEqual(httpError.logged, [JSON.stringify(httpBody, null, 2)]);

  mock.restoreAll();
  const cast = await requestAndLog("/cast-error");
  const castBody = { status: 400, message: "Invalid id" };
  assert.equal(cast.status, 400);
  assert.deepEqual(cast.body, castBody);
  assert.deepEqual(cast.logged, [JSON.stringify(castBody, null, 2)]);
});
