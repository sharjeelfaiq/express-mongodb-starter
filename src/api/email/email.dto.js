import Joi from "joi";

const sendVerificationEmailDto = Joi.object({
  email: Joi.string().email().trim().lowercase().required().messages({
    "string.base": "Email should be a type of text.",
    "string.email": "Please provide a valid email address.",
    "string.empty": "Email should not be empty.",
    "any.required": "Email is required.",
  }),
});

export { sendVerificationEmailDto };
