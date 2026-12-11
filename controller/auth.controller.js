import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import UserModel from "../model/user.model.js";
import { sendOtpEmail } from "../utils/Email.config.js";
import {
  sendFirebasePhoneOtp,
  verifyFirebasePhoneToken,
  verifyFirebaseSessionOtp,
  normalizePhoneForCompare,
} from "../utils/firebase.config.js";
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
  profileImage: user.profileImage || "",
  isMobileVerified: Boolean(user.isMobileVerified),
  isEmailVerified: Boolean(user.isEmailVerified),
  isActive: user.isActive,
  createdAt: user.createdAt,
});

const findUserByIdentifier = async (identifier, selectFields = "") => {
  const raw = String(identifier || "").trim();
  if (!raw) return null;

  const isEmail = raw.includes("@");
  const cleanMobile = raw.replace(/[\s-]/g, "");
  const query = isEmail
    ? { email: raw.toLowerCase(), isDeleted: false }
    : {
      $or: [{ mobileNumber: raw }, { mobileNumber: cleanMobile }],
      isDeleted: false,
    };

  const q = UserModel.findOne(query);
  return selectFields ? q.select(selectFields) : q;
};

export class AuthController {
  static saltRounds = 10;

  static getJwtSecret() {
    return process.env.JWT_SECRET || "matwa_super_secret_key_change_in_production";
  }

  static generateOtpCode() {
    return Math.floor(10000 + Math.random() * 90000).toString();
  }

  static signUserToken(user) {
    return jwt.sign(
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
  }

  static async register(req, res) {
    try {
      const fullName = (req.body.fullName || req.body.name || "").trim();
      const mobileNumber = (req.body.mobileNumber || req.body.mobile || req.body.phone || "").trim();
      const email = (req.body.email || "").toLowerCase().trim();
      const password = req.body.password;
      const firebaseIdToken = (req.body.firebaseIdToken || "").trim();
      const recaptchaToken = (req.body.recaptchaToken || "").trim();

      if (!fullName || !mobileNumber || !email || !password) {
        return sendBadRequestResponse(
          res,
          "Full name, mobile number, email, and password are required!"
        );
      }

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return sendBadRequestResponse(res, "Please enter a valid email address!");
      }

      const cleanMobile = mobileNumber.replace(/[\s-]/g, "");
      if (!/^\+?\d{10,15}$/.test(cleanMobile)) {
        return sendBadRequestResponse(res, "Please enter a valid mobile number!");
      }

      if (String(password).length < 6) {
        return sendBadRequestResponse(res, "Password must be at least 6 characters long!");
      }

      const existingVerified = await UserModel.findOne({
        $or: [{ email }, { mobileNumber: cleanMobile }],
        isDeleted: false,
        isMobileVerified: true,
      });

      if (existingVerified) {
        const conflictField =
          existingVerified.email === email ? "Email" : "Mobile number";
        return res.status(409).json({
          success: false,
          message: `${conflictField} is already registered. Please login.`,
          result: [],
        });
      }

      const hashedPassword = await bcrypt.hash(String(password), AuthController.saltRounds);

      if (firebaseIdToken) {
        const verifiedPhone = await verifyFirebasePhoneToken(firebaseIdToken);
        if (
          normalizePhoneForCompare(verifiedPhone.phoneNumber) !==
          normalizePhoneForCompare(cleanMobile)
        ) {
          return sendBadRequestResponse(
            res,
            "Firebase verified phone number does not match the provided mobile number."
          );
        }

        let user = await UserModel.findOne({
          $or: [{ email }, { mobileNumber: cleanMobile }],
          isDeleted: false,
          isMobileVerified: false,
        });

        if (user) {
          user.fullName = fullName;
          user.mobileNumber = cleanMobile;
          user.email = email;
          user.password = hashedPassword;
          user.isMobileVerified = true;
          user.firebaseUid = verifiedPhone.uid;
          user.otp = {
            code: null,
            expiresAt: null,
            isVerified: true,
            type: null,
            channel: null,
            sessionInfo: null,
          };
          await user.save();
        } else {
          user = await UserModel.create({
            fullName,
            mobileNumber: cleanMobile,
            email,
            password: hashedPassword,
            role: "member",
            isMobileVerified: true,
            firebaseUid: verifiedPhone.uid,
          });
        }

        const token = AuthController.signUserToken(user);
        return sendCreatedResponse(
          res,
          "Account registered and verified via Firebase successfully!",
          {
            user: formatUserResponse(user),
            token,
          }
        );
      }

      const otpCode = AuthController.generateOtpCode();
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
      const firebaseOtpResult = await sendFirebasePhoneOtp({
        to: cleanMobile,
        recaptchaToken,
      });

      let user = await UserModel.findOne({
        $or: [{ email }, { mobileNumber: cleanMobile }],
        isDeleted: false,
        isMobileVerified: false,
      }).select("+otp");

      const otpPayload = {
        code: firebaseOtpResult.sent ? null : otpCode,
        expiresAt,
        isVerified: false,
        type: "register",
        channel: "mobile",
        sessionInfo: firebaseOtpResult.sessionInfo || null,
      };

      if (user) {
        user.fullName = fullName;
        user.mobileNumber = cleanMobile;
        user.email = email;
        user.password = hashedPassword;
        user.otp = otpPayload;
        await user.save();
      } else {
        user = await UserModel.create({
          fullName,
          mobileNumber: cleanMobile,
          email,
          password: hashedPassword,
          role: "member",
          isMobileVerified: false,
          otp: otpPayload,
        });
      }

      return sendCreatedResponse(
        res,
        firebaseOtpResult.sent
          ? `Firebase OTP sent to mobile number ${cleanMobile}. Please verify OTP to complete registration.`
          : `Registration initiated. Verify mobile number ${cleanMobile} using Firebase Phone Auth.`,
        {
          mobileNumber: cleanMobile,
          email,
          provider: firebaseOtpResult.provider,
          expiresInMinutes: 10,
          ...(!firebaseOtpResult.sent ? { devOtp: otpCode } : {}),
        }
      );
    } catch (error) {
      console.error("Register Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to register account", error);
    }
  }

  static async verifyRegisterOtp(req, res) {
    try {
      const mobileInput = (
        req.body.mobileNumber ||
        req.body.mobile ||
        req.body.identifier ||
        ""
      ).trim();
      const firebaseIdToken = (req.body.firebaseIdToken || "").trim();
      const otp = (req.body.otp || "").toString().trim();

      if (!mobileInput || (!firebaseIdToken && !otp)) {
        return sendBadRequestResponse(
          res,
          "Mobile number and firebaseIdToken (or OTP) are required!"
        );
      }

      const cleanMobile = mobileInput.replace(/[\s-]/g, "");
      const user = await UserModel.findOne({
        $or: [{ mobileNumber: mobileInput }, { mobileNumber: cleanMobile }],
        isDeleted: false,
      }).select("+otp");

      if (!user) {
        return sendNotFoundResponse(res, "No account found with this mobile number.");
      }

      if (firebaseIdToken) {
        const verifiedPhone = await verifyFirebasePhoneToken(firebaseIdToken);
        if (
          normalizePhoneForCompare(verifiedPhone.phoneNumber) !==
          normalizePhoneForCompare(user.mobileNumber)
        ) {
          return sendBadRequestResponse(
            res,
            "Firebase phone number does not match this account's mobile number."
          );
        }
        user.firebaseUid = verifiedPhone.uid;
      } else if (user.otp?.sessionInfo) {
        const verifiedSession = await verifyFirebaseSessionOtp({
          sessionInfo: user.otp.sessionInfo,
          otp,
        });
        user.firebaseUid = verifiedSession.localId || user.firebaseUid;
      } else {
        if (!user.otp || !user.otp.code || user.otp.type !== "register") {
          return sendBadRequestResponse(
            res,
            "No registration OTP request found for this mobile number."
          );
        }

        if (new Date(user.otp.expiresAt) <= new Date()) {
          return sendBadRequestResponse(res, "OTP has expired. Please request a new OTP.");
        }

        if (user.otp.code !== otp) {
          return sendBadRequestResponse(res, "Invalid OTP code.");
        }
      }

      user.isMobileVerified = true;
      user.otp = {
        code: null,
        expiresAt: null,
        isVerified: true,
        type: null,
        channel: null,
        sessionInfo: null,
      };
      await user.save();

      const token = AuthController.signUserToken(user);

      return sendSuccessResponse(res, "Mobile verified and account registered successfully!", {
        user: formatUserResponse(user),
        token,
      });
    } catch (error) {
      console.error("Verify Register OTP Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to verify registration OTP", error);
    }
  }

  static async resendRegisterOtp(req, res) {
    try {
      const mobileInput = (
        req.body.mobileNumber ||
        req.body.mobile ||
        req.body.identifier ||
        ""
      ).trim();
      const recaptchaToken = (req.body.recaptchaToken || "").trim();

      if (!mobileInput) {
        return sendBadRequestResponse(res, "Mobile number is required!");
      }

      const cleanMobile = mobileInput.replace(/[\s-]/g, "");
      const user = await UserModel.findOne({
        $or: [{ mobileNumber: mobileInput }, { mobileNumber: cleanMobile }],
        isDeleted: false,
      }).select("+otp");

      if (!user) {
        return sendNotFoundResponse(res, "No account found with this mobile number.");
      }

      if (user.isMobileVerified) {
        return sendBadRequestResponse(res, "Mobile number is already verified. Please login.");
      }

      const otpCode = AuthController.generateOtpCode();
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
      const firebaseOtpResult = await sendFirebasePhoneOtp({
        to: user.mobileNumber,
        recaptchaToken,
      });

      user.otp = {
        code: firebaseOtpResult.sent ? null : otpCode,
        expiresAt,
        isVerified: false,
        type: "register",
        channel: "mobile",
        sessionInfo: firebaseOtpResult.sessionInfo || null,
      };
      await user.save({ validateModifiedOnly: true });

      return sendSuccessResponse(
        res,
        firebaseOtpResult.sent
          ? `Firebase OTP resent to mobile number ${user.mobileNumber}.`
          : `Ready to verify mobile number ${user.mobileNumber} via Firebase Phone Auth.`,
        {
          mobileNumber: user.mobileNumber,
          provider: firebaseOtpResult.provider,
          expiresInMinutes: 10,
          ...(!firebaseOtpResult.sent ? { devOtp: otpCode } : {}),
        }
      );
    } catch (error) {
      console.error("Resend Register OTP Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to resend registration OTP", error);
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

      if (user.role === "member" && !user.isMobileVerified) {
        return sendForbiddenResponse(
          res,
          "Please verify your mobile number OTP before logging in.",
          "MOBILE_NOT_VERIFIED"
        );
      }

      const inputFcmToken = req.body?.fcmToken || req.body?.fcm_token;
      if (inputFcmToken && typeof inputFcmToken === "string" && inputFcmToken.trim()) {
        user.fcmToken = inputFcmToken.trim();
        await user.save();
      }

      const token = AuthController.signUserToken(user);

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
        req.body.mobile ||
        ""
      ).trim();
      const recaptchaToken = (req.body.recaptchaToken || "").trim();

      if (!identifier) {
        return sendBadRequestResponse(res, "Email or mobile number is required!");
      }

      const isEmailInput = identifier.includes("@");
      const user = await findUserByIdentifier(identifier, "+otp");

      if (!user) {
        return sendNotFoundResponse(
          res,
          isEmailInput
            ? "No user found with this email."
            : "No user found with this mobile number."
        );
      }

      const otpCode = AuthController.generateOtpCode();
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
      const channel = isEmailInput ? "email" : "mobile";

      if (channel === "email") {
        user.otp = {
          code: otpCode,
          expiresAt,
          isVerified: false,
          type: "forgot_password",
          channel: "email",
          sessionInfo: null,
        };
        await user.save({ validateModifiedOnly: true });

        await sendOtpEmail({
          to: user.email,
          otp: otpCode,
          type: "forgot_password",
          name: user.fullName,
        });

        return sendSuccessResponse(
          res,
          `Password reset OTP sent via Nodemailer to ${user.email}.`,
          {
            channel: "email",
            provider: "nodemailer",
            email: user.email,
            expiresInMinutes: 10,
          }
        );
      }

      const firebaseOtpResult = await sendFirebasePhoneOtp({
        to: user.mobileNumber,
        recaptchaToken,
      });

      user.otp = {
        code: firebaseOtpResult.sent ? null : otpCode,
        expiresAt,
        isVerified: false,
        type: "forgot_password",
        channel: "mobile",
        sessionInfo: firebaseOtpResult.sessionInfo || null,
      };
      await user.save({ validateModifiedOnly: true });

      return sendSuccessResponse(
        res,
        firebaseOtpResult.sent
          ? `Firebase OTP sent to mobile number ${user.mobileNumber}.`
          : `Verify mobile number ${user.mobileNumber} using Firebase Phone Auth.`,
        {
          channel: "mobile",
          provider: firebaseOtpResult.provider,
          mobileNumber: user.mobileNumber,
          expiresInMinutes: 10,
          ...(!firebaseOtpResult.sent ? { devOtp: otpCode } : {}),
        }
      );
    } catch (error) {
      console.error("Forgot Password Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to process forgot password request", error);
    }
  }

  static async verifyForgotOtp(req, res) {
    try {
      const identifier = (
        req.body.identifier ||
        req.body.email ||
        req.body.mobileNumber ||
        req.body.mobile ||
        ""
      ).trim();
      const firebaseIdToken = (req.body.firebaseIdToken || "").trim();
      const otp = (req.body.otp || "").toString().trim();

      if (!identifier || (!firebaseIdToken && !otp)) {
        return sendBadRequestResponse(
          res,
          "Email or mobile number and OTP (or firebaseIdToken) are required!"
        );
      }

      const user = await findUserByIdentifier(identifier, "+otp");
      if (!user) {
        return sendNotFoundResponse(res, "User not found.");
      }

      if (firebaseIdToken) {
        const verifiedPhone = await verifyFirebasePhoneToken(firebaseIdToken);
        if (
          normalizePhoneForCompare(verifiedPhone.phoneNumber) !==
          normalizePhoneForCompare(user.mobileNumber)
        ) {
          return sendBadRequestResponse(
            res,
            "Firebase phone number does not match this account's mobile number."
          );
        }

        user.firebaseUid = verifiedPhone.uid;
        user.otp = {
          code: null,
          expiresAt: null,
          isVerified: true,
          type: "forgot_password",
          channel: "mobile",
          sessionInfo: null,
        };
        await user.save({ validateModifiedOnly: true });

        return sendSuccessResponse(
          res,
          "Firebase mobile OTP verified successfully. You can now reset your password.",
          {
            channel: "mobile",
            email: user.email,
            mobileNumber: user.mobileNumber,
            isVerified: true,
          }
        );
      }

      if (user.otp?.sessionInfo && user.otp?.type === "forgot_password") {
        await verifyFirebaseSessionOtp({
          sessionInfo: user.otp.sessionInfo,
          otp,
        });
        user.otp.code = null;
        user.otp.expiresAt = null;
        user.otp.sessionInfo = null;
        user.otp.isVerified = true;
        await user.save({ validateModifiedOnly: true });

        return sendSuccessResponse(
          res,
          "Firebase mobile OTP verified successfully. You can now reset your password.",
          {
            channel: "mobile",
            email: user.email,
            mobileNumber: user.mobileNumber,
            isVerified: true,
          }
        );
      }

      if (!user.otp || !user.otp.code || user.otp.type !== "forgot_password") {
        return sendBadRequestResponse(
          res,
          "No OTP request found for this account. Please request a new code."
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

      return sendSuccessResponse(
        res,
        "OTP verified successfully. You can now reset your password.",
        {
          channel: user.otp.channel,
          email: user.email,
          mobileNumber: user.mobileNumber,
          isVerified: true,
        }
      );
    } catch (error) {
      console.error("Verify OTP Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to verify OTP", error);
    }
  }

  static async resetPassword(req, res) {
    try {
      const identifier = (
        req.body.identifier ||
        req.body.email ||
        req.body.mobileNumber ||
        req.body.mobile ||
        ""
      ).trim();
      const newPassword = req.body.newPassword || req.body.password;
      const firebaseIdToken = (req.body.firebaseIdToken || "").trim();

      if (!identifier || !newPassword) {
        return sendBadRequestResponse(
          res,
          "Email or mobile number and new password are required!"
        );
      }

      if (String(newPassword).length < 6) {
        return sendBadRequestResponse(res, "Password must be at least 6 characters long!");
      }

      const user = await findUserByIdentifier(identifier, "+otp +password");
      if (!user) {
        return sendNotFoundResponse(res, "User not found.");
      }

      if (firebaseIdToken) {
        const verifiedPhone = await verifyFirebasePhoneToken(firebaseIdToken);
        if (
          normalizePhoneForCompare(verifiedPhone.phoneNumber) !==
          normalizePhoneForCompare(user.mobileNumber)
        ) {
          return sendBadRequestResponse(
            res,
            "Firebase phone number does not match this account's mobile number."
          );
        }
        user.firebaseUid = verifiedPhone.uid;
      } else if (!user.otp?.isVerified || user.otp?.type !== "forgot_password") {
        return sendBadRequestResponse(res, "Please verify OTP before resetting your password.");
      }

      user.password = await bcrypt.hash(String(newPassword), AuthController.saltRounds);
      user.otp = {
        code: null,
        expiresAt: null,
        isVerified: false,
        type: null,
        channel: null,
        sessionInfo: null,
      };
      user.tokenVersion = (user.tokenVersion || 0) + 1;
      await user.save();

      return sendSuccessResponse(
        res,
        "Password reset successfully! Please log in with your new password."
      );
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
}
