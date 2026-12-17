import express from "express";

import {
  attemptLimit,
  emailSendLimit,
} from "#middlewares/rateLimit.middleware.js";
import { validateDto } from "#middlewares/validation.middleware.js";
import { otpSendDto, otpVerifyDto } from "./otp.dto.js";
import { otpController } from "./otp.controller.js";

export const otpRoutes = express.Router();

otpRoutes
  .post(
    "/send",
    emailSendLimit("otp-send"),
    validateDto(otpSendDto),
    otpController.send,
  )
  .post(
    "/verify",
    attemptLimit("otp-verify"),
    validateDto(otpVerifyDto),
    otpController.verify,
  );
