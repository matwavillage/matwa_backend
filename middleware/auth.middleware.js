import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import UserModel from "../model/user.model.js";
import {
  sendErrorResponse,
  sendUnauthorizedResponse,
  sendNotFoundResponse,
  sendForbiddenResponse,
} from "../utils/Response.utils.js";

dotenv.config();

export const UserAuth = async (req, res, next) => {
  try {
    if (!process.env.JWT_SECRET) {
      console.error("JWT_SECRET is not configured in environment variables.");
      return sendErrorResponse(res, 500, "Server configuration error");
    }

    const token =
      req.header("Authorization")?.replace("Bearer ", "") ||
      req.query.token;

    if (!token) {
      return sendUnauthorizedResponse(res, "Access denied. No token provided.", "NO_TOKEN");
    }

    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const userId = decoded.id || decoded._id;

      const user = await UserModel.findById(userId).select("-password -otp");
      if (!user) {
        return sendNotFoundResponse(res, "User profile not found");
      }

      if (user.isDeleted) {
        return sendUnauthorizedResponse(res, "This account has been deleted.", "ACCOUNT_DELETED");
      }

      if (!user.isActive) {
        return sendForbiddenResponse(res, "This account has been deactivated.", "ACCOUNT_INACTIVE");
      }

      if (user.role === "member" && user.approvalStatus !== "approved") {
        return sendForbiddenResponse(
          res,
          user.approvalStatus === "rejected"
            ? "Your account registration was rejected by samaj admin."
            : "Your account is pending approval by a samaj admin.",
          "APPROVAL_REQUIRED"
        );
      }

      const userTokenVersion = user.tokenVersion || 0;
      if (
        decoded.tokenVersion !== undefined &&
        decoded.tokenVersion !== userTokenVersion
      ) {
        return sendUnauthorizedResponse(
          res,
          "Session expired or logged out. Please log in again.",
          "SESSION_EXPIRED"
        );
      }

      if (
        user.lastLogoutAt &&
        decoded.iat &&
        decoded.iat * 1000 < new Date(user.lastLogoutAt).getTime() - 10000
      ) {
        return sendUnauthorizedResponse(
          res,
          "Session expired. You have logged out, please log in again.",
          "SESSION_EXPIRED"
        );
      }

      const incomingFcm =
        req.header("x-fcm-token") ||
        req.header("fcmtoken") ||
        req.query?.fcmToken ||
        req.body?.fcmToken;

      if (
        incomingFcm &&
        typeof incomingFcm === "string" &&
        incomingFcm.trim() &&
        user.fcmToken !== incomingFcm.trim()
      ) {
        UserModel.findByIdAndUpdate(userId, { fcmToken: incomingFcm.trim() }).catch(() => {});
        user.fcmToken = incomingFcm.trim();
      }

      req.user = user;
      next();
    } catch (err) {
      console.error("Token verification failed:", err.message);
      if (err.name === "TokenExpiredError") {
        return sendUnauthorizedResponse(res, "Access denied. Token has expired.", "TOKEN_EXPIRED");
      }
      return sendUnauthorizedResponse(res, "Access denied. Invalid or expired token.", "INVALID_TOKEN");
    }
  } catch (error) {
    return sendErrorResponse(res, 500, error.message);
  }
};

export const adminAuth = (req, res, next) => {
  if (!req.user || req.user.role !== "admin") {
    return sendForbiddenResponse(res, "Access Denied. Admins only.", "ADMIN_ONLY");
  }
  next();
};

export const memberAuth = (req, res, next) => {
  if (!req.user || req.user.role !== "member") {
    return sendForbiddenResponse(res, "Access Denied. Members only.", "MEMBER_ONLY");
  }
  next();
};

export const optionalUserAuth = async (req, res, next) => {
  try {
    const token =
      req.header("Authorization")?.replace("Bearer ", "") ||
      req.query.token;

    if (!token || !process.env.JWT_SECRET) {
      return next();
    }

    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const userId = decoded.id || decoded._id;
      const user = await UserModel.findById(userId).select("-password -otp");
      if (user && !user.isDeleted && user.isActive) {
        req.user = user;
      }
    } catch (_) {}

    return next();
  } catch (error) {
    return next();
  }
};
