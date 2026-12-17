import Joi from "joi";

const emailValidation = Joi.string().email().trim().lowercase().messages({
  "string.base": "Email should be a type of text.",
  "string.email": "Please provide a valid email address.",
  "string.empty": "Email should not be empty.",
  "any.required": "Email is required.",
});

const otpSendDto = Joi.object({
  email: emailValidation.required(),
});

const otpVerifyDto = Joi.object({
  email: emailValidation.required(),
  otp: Joi.string()
    .pattern(/^\d{6}$/)
    .required()
    .messages({
      "string.base": "OTP should be a type of text.",
      "string.empty": "OTP should not be empty.",
      "string.pattern.base": "OTP must be exactly 6 digits.",
      "any.required": "OTP is required.",
    }),
});

export { otpSendDto, otpVerifyDto };
