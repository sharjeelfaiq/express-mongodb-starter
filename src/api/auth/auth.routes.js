import express from "express";

import {
  signupDto,
  signinDto,
  forgotPasswordDto,
  resetPasswordDto,
} from "./auth.dto.js";
import { validateDto } from "#middlewares/validation.middleware.js";
import {
  attemptLimit,
  emailSendLimit,
} from "#middlewares/rateLimit.middleware.js";
import { authController } from "./auth.controller.js";

export const authRoutes = express.Router();

authRoutes
  .post("/signup", validateDto(signupDto), authController.signup)
  .post(
    "/signin",
    attemptLimit("signin"),
    validateDto(signinDto),
    authController.signin,
  )
  .post("/refresh", authController.refresh)
  .post("/signout", authController.signOut)
  .post(
    "/forgot-password",
    emailSendLimit("forgot-password"),
    validateDto(forgotPasswordDto),
    authController.forgotPassword,
  )
  .patch(
    "/reset-password",
    attemptLimit("reset-password"),
    validateDto(resetPasswordDto),
    authController.resetPassword,
  );
