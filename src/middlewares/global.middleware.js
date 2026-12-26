import morgan from "morgan";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import compression from "compression";
import swaggerUi from "swagger-ui-express";
import cookieParser from "cookie-parser";
import createError from "http-errors";

import { env } from "#config/env.config.js";
import { allowedOrigins, trustedWriteOrigins } from "#config/origins.config.js";
import { logger } from "#lib/logger.lib.js";
import { reportError } from "#lib/errorReporter.lib.js";
import { getMetrics, requestMetrics } from "#lib/metrics.lib.js";
import { globalLimit } from "#middlewares/rateLimit.middleware.js";
import { rejectUnsafeKeys } from "#middlewares/validation.middleware.js";
import { swaggerConfig } from "#config/swagger.config.js";

const { NODE_ENV } = env;

// Only listed origins get CORS headers. Other origins can still send simple
// requests, but the browser will not let them read the response.
const corsOptions = {
  origin: (origin, callback) =>
    callback(null, Boolean(origin) && allowedOrigins.includes(origin)),
  credentials: true,
};

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// CSRF protection. Browsers send Origin on cross-site POST, PUT, PATCH and
// DELETE requests, so a state-changing request from an untrusted site is
// refused before it reaches a route. Requests without Origin (curl, Postman,
// server-to-server) are allowed unless the browser marks them cross-site.
const rejectUntrustedWrites = (req, _res, next) => {
  if (!UNSAFE_METHODS.has(req.method)) return next();

  const origin = req.get("origin");
  if (origin === undefined) {
    if (req.get("sec-fetch-site") === "cross-site") {
      throw createError(403, "Cross-site request blocked");
    }
    return next();
  }
  if (!trustedWriteOrigins.includes(origin)) {
    throw createError(403, "Cross-site request blocked");
  }
  next();
};

// Mongoose throws a CastError (with no statusCode) when a route ID is not
// a valid ObjectId. That is the client's mistake, not a server failure.
const isCastError = (err) => err.name === "CastError";

const isValidationError = (err) => err.name === "ValidationError";

const isDuplicateKeyError = (err) => err.code === 11000;

const isUnexpectedError = (err) =>
  !err.statusCode &&
  !isCastError(err) &&
  !isDuplicateKeyError(err) &&
  !isValidationError(err);

const duplicateKeyMessage = (err) => {
  const field = Object.keys(err.keyPattern ?? {})[0];
  return field
    ? `This ${field} is already in use.`
    : "This value is already in use.";
};

const validationErrorMessage = (err) => {
  const messages = Object.values(err.errors ?? {})
    .map((e) => e?.message)
    .filter(Boolean);
  return messages.length > 0 ? messages.join(", ") : "Validation failed.";
};

const clientErrorMessage = (err) => {
  if (isCastError(err)) return "Invalid id";
  if (isValidationError(err)) return validationErrorMessage(err);
  if (isDuplicateKeyError(err)) return duplicateKeyMessage(err);
  return null;
};

const serializeError = (err, nodeEnv = NODE_ENV) => {
  const dbClientMessage = !err.statusCode ? clientErrorMessage(err) : null;
  let message;
  if (dbClientMessage) {
    message = dbClientMessage;
  } else if (nodeEnv === "production" && isUnexpectedError(err)) {
    message = "Something went wrong";
  } else {
    message = err.message || "Something went wrong";
  }
  const errorResponse = {
    status: err.statusCode || (dbClientMessage ? 400 : 500),
    message,
  };

  if (nodeEnv !== "production") {
    errorResponse.stack = err.stack;
  }

  return errorResponse;
};

// eslint-disable-next-line no-unused-vars
const errorHandler = async (err, req, res, __) => {
  const errorResponse = serializeError(err);

  // In production the response hides the details of an unexpected error, so
  // log the original error instead of the response.
  logger.error(
    isUnexpectedError(err)
      ? err.stack || err.message || String(err)
      : JSON.stringify(errorResponse, null, 2),
  );
  if (errorResponse.status >= 500) {
    await reportError(err, {
      status: errorResponse.status,
      method: req.method,
      path: req.originalUrl,
    });
  }
  res.status(errorResponse.status).json(errorResponse);
};

const invalidPromiseHandler = (req, res) => {
  res.status(404).json({ message: "Endpoint not found" });
};

// Multipart bodies are parsed later, by the upload middleware, which runs
// the same check on them.
const validateRequestData = (req, _res, next) => {
  rejectUnsafeKeys(req.body);
  rejectUnsafeKeys(req.query);
  rejectUnsafeKeys(req.params);
  next();
};

const applyGlobalMiddleware = (app, router) => {
  // req.ip (used by the rate limits) comes from X-Forwarded-For only when
  // TRUST_PROXY says how many proxies sit in front of the API.
  app.set("trust proxy", env.TRUST_PROXY);
  app.use(requestMetrics);
  app.use(morgan("dev"));
  app.use(cors(corsOptions));
  app.use(rejectUntrustedWrites);
  app.use(cookieParser());
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(helmet());
  app.use(compression());
  app.use(validateRequestData);
  app.use(globalLimit());
  app.get("/metrics", getMetrics);
  app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerConfig));
  app.use(router);
  app.use(invalidPromiseHandler);
  app.use(errorHandler);
};

export { applyGlobalMiddleware, serializeError };
