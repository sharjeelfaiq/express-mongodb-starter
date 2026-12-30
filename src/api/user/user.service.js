import createError from "http-errors";

import { userRepository } from "./user.repository.js";
import { notificationRepository } from "#api/notification/notification.repository.js";
import { sessionRepository } from "#api/auth/session.repository.js";
import { otpRepository } from "#api/otp/otp.repository.js";

/**
 * @param {{ avatar?: Array<{ path?: string, filename?: string }> } | undefined} files
 * @returns {string | null}
 */
const getUploadedProfilePicture = (files) => {
  const avatar = files?.avatar?.[0];
  if (!avatar) return null;

  return avatar.path ?? avatar.filename ?? null;
};

export const userService = {
  /** @returns {Promise<{ message: string, data: unknown[] }>} */
  getAll: async () => {
    const users = await userRepository.findAllUsers();
    return {
      message: "Users retrieved successfully",
      data: users,
    };
  },

  /**
   * @param {{ id: string }} params
   * @returns {Promise<{ message: string, data: unknown }>}
   */
  getById: async ({ id }) => {
    const user = await userRepository.findUserById(id);
    if (!user) throw createError(404, "User not found");
    return {
      message: "User retrieved successfully",
      data: user,
    };
  },

  /**
   * Updates only firstName, lastName and username, plus an uploaded avatar.
   * Express 5 leaves req.body undefined when the request has no body.
   * @param {string} id
   * @param {{ firstName?: string, lastName?: string, username?: string } | null | undefined} userData
   * @param {Parameters<typeof getUploadedProfilePicture>[0]} files
   * @returns {Promise<{ message: string, data: unknown }>}
   */
  updateById: async (id, userData, files) => {
    const editableFields = ["firstName", "lastName", "username"];
    // A missing body is the same as no fields: reject it unless an avatar
    // was uploaded. Object.keys would throw on undefined and become a 500.
    const body = userData ?? {};
    if (Object.keys(body).some((key) => !editableFields.includes(key))) {
      throw createError(400, "Profile contains non-editable fields");
    }

    const profilePicture = getUploadedProfilePicture(files);
    // Tests store uploads in memory, so the file may have no path or
    // filename. Presence of the file still counts as an avatar update.
    const hasAvatar = Boolean(files?.avatar?.[0]);
    const updateData = {
      ...Object.fromEntries(
        editableFields
          .filter((key) => body[key] !== undefined)
          .map((key) => [key, body[key]]),
      ),
      ...(profilePicture ? { profilePicture } : {}),
    };

    if (!hasAvatar && editableFields.every((key) => body[key] === undefined)) {
      throw createError(400, "Nothing to update");
    }

    const updatedUser = await userRepository.updateUserById(id, updateData);
    // findByIdAndUpdate returns null only when no user matched, so the
    // account was deleted (or never existed): a 404, not a failed write.
    // A write that fails throws and still reaches the error handler.
    if (!updatedUser) throw createError(404, "User not found");

    return {
      message: "User updated successfully",
      data: updatedUser,
    };
  },

  /**
   * @param {string} id
   * @returns {Promise<{ message: string, data: unknown }>}
   */
  deleteById: async (id) => {
    const user = await userRepository.deleteUserById(id);
    if (!user) throw createError(404, "User not found");

    await Promise.all([
      notificationRepository.deleteNotificationsByUserId(id),
      sessionRepository.deleteSessionsByUserId(id),
      otpRepository.deleteOtpsByUserId(id),
    ]);

    return {
      message: "User deleted successfully",
      data: user,
    };
  },
};
