import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import UserModel from "../model/user.model.js";
import { sendOtpEmail } from "../utils/Email.config.js";
import { uploadFile, deleteFileFromCloudinary } from "../middleware/imageupload.js";
import {
  sendSuccessResponse,
  sendCreatedResponse,
  sendBadRequestResponse,
  sendUnauthorizedResponse,
  sendForbiddenResponse,
  sendNotFoundResponse,
  sendErrorResponse,
} from "../utils/Response.utils.js";

dotenv.config();

const formatUserResponse = (user) => ({
  _id: user._id,
  id: user._id,
  fullName: user.fullName,
  mobileNumber: user.mobileNumber,
  email: user.email,
  dateOfBirth: user.dateOfBirth || null,
  gender: user.gender || null,
  education: user.education || "",
  occupation: user.occupation || "",
  city: user.city || "",
  country: user.country || "India",
  isAbroad: Boolean(user.isAbroad),
  role: user.role,
  approvalStatus: user.approvalStatus,
  profileImage: user.profileImage || "",
  isEmailVerified: user.isEmailVerified,
  isActive: user.isActive,
  createdAt: user.createdAt,
});

export class AuthController {
  static saltRounds = 10;

  static getJwtSecret() {
    return process.env.JWT_SECRET || "matwa_super_secret_key_change_in_production";
  }

  static async register(req, res) {
    let uploadedImage = null;
    try {
      const fullName = (req.body.fullName || req.body.name || "").trim();
      const mobileNumber = (req.body.mobileNumber || req.body.mobile || req.body.phone || "").trim();
      const email = (req.body.email || "").toLowerCase().trim();
      const password = req.body.password;

      if (!fullName || !mobileNumber || !email || !password) {
        return sendBadRequestResponse(
          res,
          "Full name, mobile number, email, and password are required!"
        );
      }

      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email)) {
        return sendBadRequestResponse(res, "Please enter a valid email address!");
      }

      const cleanMobile = mobileNumber.replace(/[\s-]/g, "");
      if (!/^\+?\d{10,15}$/.test(cleanMobile)) {
        return sendBadRequestResponse(res, "Please enter a valid mobile number!");
      }

      if (String(password).length < 6) {
        return sendBadRequestResponse(res, "Password must be at least 6 characters long!");
      }

      const existingUser = await UserModel.findOne({
        $or: [{ email }, { mobileNumber: cleanMobile }],
      });

      if (existingUser && !existingUser.isDeleted) {
        const conflictField =
          existingUser.email === email ? "Email" : "Mobile number";
        return res.status(409).json({
          success: false,
          message: `${conflictField} is already registered. Please login.`,
          result: [],
        });
      }

      if (req.file) {
        uploadedImage = await uploadFile(req.file, "matwa/profiles");
      }

      const hashedPassword = await bcrypt.hash(String(password), AuthController.saltRounds);

      const user = await UserModel.create({
        fullName,
        mobileNumber: cleanMobile,
        email,
        password: hashedPassword,
        role: "member",
        approvalStatus: "pending",
        profileImage: uploadedImage?.url || "",
        profileImagePublicId: uploadedImage?.publicId || "",
      });

      return sendCreatedResponse(
        res,
        "Account created successfully! New accounts are approved by a samaj admin.",
        {
          user: formatUserResponse(user),
        }
      );
    } catch (error) {
      if (uploadedImage?.publicId) {
        await deleteFileFromCloudinary(uploadedImage.publicId);
      }
      console.error("Register Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to register account", error);
    }
  }

  static async login(req, res) {
    try {
      const identifier = (
        req.body.identifier ||
        req.body.mobileOrEmail ||
        req.body.emailOrMobile ||
        req.body.email ||
        req.body.mobileNumber ||
        ""
      ).trim();
      const password = req.body.password;
      const requestedRoleRaw = (req.body.loginAs || req.body.role || "member")
        .toString()
        .toLowerCase()
        .trim();

      if (!identifier || !password) {
        return sendBadRequestResponse(
          res,
          "Mobile number or email and password are required!"
        );
      }

      if (!["member", "admin"].includes(requestedRoleRaw)) {
        return sendBadRequestResponse(res, "Login as must be either Member or Admin.");
      }

      const cleanIdentifier = identifier.replace(/[\s-]/g, "");
      const user = await UserModel.findOne({
        $or: [
          { email: identifier.toLowerCase() },
          { mobileNumber: identifier },
          { mobileNumber: cleanIdentifier },
        ],
      }).select("+password");

      if (!user) {
        return sendUnauthorizedResponse(
          res,
          "Invalid mobile number/email or password.",
          "INVALID_CREDENTIALS"
        );
      }

      if (user.isDeleted) {
        return sendForbiddenResponse(res, "This account has been deleted.", "ACCOUNT_DELETED");
      }

      if (!user.isActive) {
        return sendForbiddenResponse(res, "This account has been deactivated.", "ACCOUNT_INACTIVE");
      }

      const isPasswordValid = await bcrypt.compare(String(password), user.password);
      if (!isPasswordValid) {
        return sendUnauthorizedResponse(
          res,
          "Invalid mobile number/email or password.",
          "INVALID_CREDENTIALS"
        );
      }

      if (user.role !== requestedRoleRaw) {
        return sendForbiddenResponse(
          res,
          `This account does not have ${requestedRoleRaw} access.`,
          "ROLE_MISMATCH"
        );
      }

      if (user.role === "member") {
        if (user.approvalStatus === "pending") {
          return sendForbiddenResponse(
            res,
            "Your account is pending approval by a samaj admin.",
            "APPROVAL_PENDING"
          );
        }
        if (user.approvalStatus === "rejected") {
          const reasonMsg = user.rejectionReason
            ? ` Reason: ${user.rejectionReason}`
            : "";
          return sendForbiddenResponse(
            res,
            `Your account registration was rejected by samaj admin.${reasonMsg}`,
            "APPROVAL_REJECTED"
          );
        }
      }

      const inputFcmToken = req.body?.fcmToken || req.body?.fcm_token;
      if (inputFcmToken && typeof inputFcmToken === "string" && inputFcmToken.trim()) {
        user.fcmToken = inputFcmToken.trim();
        await user.save();
      }

      const token = jwt.sign(
        {
          id: user._id,
          fullName: user.fullName,
          email: user.email,
          mobileNumber: user.mobileNumber,
          role: user.role,
          tokenVersion: user.tokenVersion || 0,
        },
        AuthController.getJwtSecret(),
        { expiresIn: "30d" }
      );

      return sendSuccessResponse(res, "Login successful", {
        user: formatUserResponse(user),
        token,
      });
    } catch (error) {
      console.error("Login Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to log in", error);
    }
  }

  static async forgotPassword(req, res) {
    try {
      const identifier = (
        req.body.identifier ||
        req.body.email ||
        req.body.mobileNumber ||
        ""
      ).trim();

      if (!identifier) {
        return sendBadRequestResponse(res, "Email or mobile number is required!");
      }

      const cleanMobile = identifier.replace(/[\s-]/g, "");
      const user = await UserModel.findOne({
        $or: [
          { email: identifier.toLowerCase() },
          { mobileNumber: identifier },
          { mobileNumber: cleanMobile },
        ],
        isDeleted: false,
      }).select("+otp");

      if (!user) {
        return sendNotFoundResponse(res, "No user found with this email or mobile number.");
      }

      const otpCode = Math.floor(10000 + Math.random() * 90000).toString();
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

      user.otp = {
        code: otpCode,
        expiresAt,
        isVerified: false,
        type: "forgot_password",
      };
      await user.save({ validateModifiedOnly: true });

      if (process.env.EMAIL_USER && process.env.EMAIL_PASS && user.email) {
        try {
          await sendOtpEmail({
            to: user.email,
            otp: otpCode,
            type: "forgot_password",
            name: user.fullName,
          });
        } catch (mailError) {
          console.error("Forgot Password Mail Error:", mailError.message);
        }
      }

      return sendSuccessResponse(
        res,
        `Password reset 5-digit code sent to ${user.email}.`,
        {
          email: user.email,
          expiresInMinutes: 10,
        }
      );
    } catch (error) {
      console.error("Forgot Password Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to process forgot password request", error);
    }
  }

  static async verifyForgotOtp(req, res) {
    try {
      const email = (req.body.email || "").toLowerCase().trim();
      const otp = (req.body.otp || "").toString().trim();

      if (!email || !otp) {
        return sendBadRequestResponse(res, "Email and OTP are required!");
      }

      const user = await UserModel.findOne({ email, isDeleted: false }).select("+otp");
      if (!user || !user.otp || !user.otp.code || user.otp.type !== "forgot_password") {
        return sendBadRequestResponse(
          res,
          "No OTP request found for this email. Please request a new code."
        );
      }

      if (new Date(user.otp.expiresAt) <= new Date()) {
        return sendBadRequestResponse(res, "OTP has expired. Please request a new code.");
      }

      if (user.otp.code !== otp) {
        return sendBadRequestResponse(res, "Invalid OTP code.");
      }

      user.otp.code = null;
      user.otp.expiresAt = null;
      user.otp.isVerified = true;
      await user.save({ validateModifiedOnly: true });

      return sendSuccessResponse(res, "OTP verified successfully. You can now reset your password.", {
        email,
        isVerified: true,
      });
    } catch (error) {
      console.error("Verify OTP Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to verify OTP", error);
    }
  }

  static async resetPassword(req, res) {
    try {
      const email = (req.body.email || "").toLowerCase().trim();
      const newPassword = req.body.newPassword || req.body.password;

      if (!email || !newPassword) {
        return sendBadRequestResponse(res, "Email and new password are required!");
      }

      if (String(newPassword).length < 6) {
        return sendBadRequestResponse(res, "Password must be at least 6 characters long!");
      }

      const user = await UserModel.findOne({ email, isDeleted: false }).select("+otp +password");
      if (!user) {
        return sendNotFoundResponse(res, "User not found.");
      }

      if (!user.otp?.isVerified || user.otp?.type !== "forgot_password") {
        return sendBadRequestResponse(res, "Please verify OTP before resetting your password.");
      }

      user.password = await bcrypt.hash(String(newPassword), AuthController.saltRounds);
      user.otp = { code: null, expiresAt: null, isVerified: false, type: null };
      user.tokenVersion = (user.tokenVersion || 0) + 1;
      await user.save();

      return sendSuccessResponse(res, "Password reset successfully! Please log in with your new password.");
    } catch (error) {
      console.error("Reset Password Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to reset password", error);
    }
  }

  static async changePassword(req, res) {
    try {
      const { currentPassword, newPassword } = req.body;

      if (!currentPassword || !newPassword) {
        return sendBadRequestResponse(res, "Current password and new password are required!");
      }

      if (String(newPassword).length < 6) {
        return sendBadRequestResponse(res, "New password must be at least 6 characters long!");
      }

      const user = await UserModel.findById(req.user._id).select("+password");
      if (!user) {
        return sendNotFoundResponse(res, "User not found.");
      }

      const isMatch = await bcrypt.compare(String(currentPassword), user.password);
      if (!isMatch) {
        return sendBadRequestResponse(res, "Current password is incorrect.");
      }

      user.password = await bcrypt.hash(String(newPassword), AuthController.saltRounds);
      user.tokenVersion = (user.tokenVersion || 0) + 1;
      await user.save();

      return sendSuccessResponse(res, "Password changed successfully!");
    } catch (error) {
      console.error("Change Password Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to change password", error);
    }
  }

  static async getMe(req, res) {
    try {
      return sendSuccessResponse(res, "User profile fetched successfully", {
        user: formatUserResponse(req.user),
      });
    } catch (error) {
      return sendErrorResponse(res, 500, "Failed to fetch profile", error);
    }
  }

  static async updateProfileImage(req, res) {
    let uploaded = null;
    try {
      if (!req.file) {
        return sendBadRequestResponse(res, "Please upload an image file.");
      }

      const user = await UserModel.findById(req.user._id);
      if (!user) {
        return sendNotFoundResponse(res, "User not found.");
      }

      uploaded = await uploadFile(req.file, "matwa/profiles");

      if (user.profileImagePublicId) {
        await deleteFileFromCloudinary(user.profileImagePublicId);
      }

      user.profileImage = uploaded.url;
      user.profileImagePublicId = uploaded.publicId;
      await user.save();

      return sendSuccessResponse(res, "Profile image updated successfully", {
        profileImage: user.profileImage,
        user: formatUserResponse(user),
      });
    } catch (error) {
      if (uploaded?.publicId) {
        await deleteFileFromCloudinary(uploaded.publicId);
      }
      console.error("Update Profile Image Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to update profile image", error);
    }
  }

  static async logout(req, res) {
    try {
      await UserModel.findByIdAndUpdate(req.user._id, {
        $inc: { tokenVersion: 1 },
        lastLogoutAt: new Date(),
        fcmToken: null,
      });

      return sendSuccessResponse(res, "Logged out successfully.");
    } catch (error) {
      return sendErrorResponse(res, 500, "Failed to logout", error);
    }
  }

  static async getPendingMembers(req, res) {
    try {
      const status = (req.query.status || "pending").toLowerCase().trim();
      const filter = { role: "member", isDeleted: false };

      if (["pending", "approved", "rejected"].includes(status)) {
        filter.approvalStatus = status;
      }

      const members = await UserModel.find(filter)
        .select("-password -otp")
        .sort({ createdAt: -1 });

      return sendSuccessResponse(res, "Members fetched successfully", {
        count: members.length,
        members: members.map(formatUserResponse),
      });
    } catch (error) {
      return sendErrorResponse(res, 500, "Failed to fetch members", error);
    }
  }

  static async approveOrRejectMember(req, res) {
    try {
      const { id } = req.params;
      const status = (req.body.status || "").toLowerCase().trim();
      const rejectionReason = (req.body.rejectionReason || "").trim();

      if (!["approved", "rejected"].includes(status)) {
        return sendBadRequestResponse(res, "Status must be 'approved' or 'rejected'.");
      }

      const member = await UserModel.findOne({ _id: id, role: "member", isDeleted: false });
      if (!member) {
        return sendNotFoundResponse(res, "Member not found.");
      }

      member.approvalStatus = status;
      member.approvedBy = req.user._id;
      member.approvedAt = new Date();
      member.rejectionReason = status === "rejected" ? rejectionReason || null : null;
      await member.save();

      return sendSuccessResponse(res, `Member ${status} successfully.`, {
        user: formatUserResponse(member),
      });
    } catch (error) {
      return sendErrorResponse(res, 500, "Failed to update member approval status", error);
    }
  }
}
