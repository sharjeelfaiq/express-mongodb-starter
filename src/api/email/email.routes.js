import express from "express";

import { emailSendLimit } from "#middlewares/rateLimit.middleware.js";
import { validateDto } from "#middlewares/validation.middleware.js";
import { sendVerificationEmailDto } from "./email.dto.js";
import { emailController } from "./email.controller.js";

export const emailRoutes = express.Router();

emailRoutes
  .get("/verify-email/:verificationToken", emailController.verify)
  .post(
    "/send-verification-email",
    emailSendLimit("send-verification-email"),
    validateDto(sendVerificationEmailDto),
    emailController.send,
  );
