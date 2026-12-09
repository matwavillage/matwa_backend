import express from "express";
import mongoose from "mongoose";
import { AuthController } from "../controller/auth.controller.js";
import { HomeController } from "../controller/home.controller.js";
import { MemberController } from "../controller/member.controller.js";
import { FamilyController } from "../controller/family.controller.js";
import { EventController } from "../controller/event.controller.js";
import { UserAuth, adminAuth } from "../middleware/auth.middleware.js";
import {
  upload,
  uploadFile,
  deleteFileFromCloudinary,
  listCloudinaryResources,
  deleteManyFromCloudinary,
} from "../middleware/imageupload.js";
import {
  sendSuccessResponse,
  sendBadRequestResponse,
  sendErrorResponse,
} from "../utils/Response.utils.js";

const indexRouter = express.Router();

indexRouter.get("/", async (req, res) => {
  try {
    const connectionState = mongoose.connection.readyState;
    console.log(connectionState)
    if (connectionState === 1) {
      return sendSuccessResponse(res, "API is running and database is connected! ", {
        state: "connected",
      });
    }
    return sendErrorResponse(res, 500, "Database not connected", {
      message: "Database connection is not activec",
    });
  } catch (error) {
    return sendErrorResponse(res, 500, "API status error", error);
  }
});

indexRouter.post("/auth/register", upload.single("profileImage"), AuthController.register);
indexRouter.post("/auth/login", AuthController.login);
indexRouter.post("/auth/forgot-password", AuthController.forgotPassword);
indexRouter.post("/auth/verify-otp", AuthController.verifyForgotOtp);
indexRouter.post("/auth/reset-password", AuthController.resetPassword);
indexRouter.post("/auth/change-password", UserAuth, AuthController.changePassword);
indexRouter.get("/auth/me", UserAuth, AuthController.getMe);
indexRouter.patch("/auth/profile-image", UserAuth, upload.single("image"), AuthController.updateProfileImage);
indexRouter.post("/auth/logout", UserAuth, AuthController.logout);

indexRouter.get("/home", UserAuth, HomeController.getHomeDashboard);

indexRouter.get("/admin/pending-members", UserAuth, adminAuth, AuthController.getPendingMembers);
indexRouter.patch("/admin/member-approval/:id", UserAuth, adminAuth, AuthController.approveOrRejectMember);

indexRouter.get("/members/me", UserAuth, MemberController.getMyDetails);
indexRouter.patch("/members/me", UserAuth, upload.single("profileImage"), MemberController.updateMyDetails);
indexRouter.get("/members", UserAuth, MemberController.getAllMembers);
indexRouter.get("/members/:id", UserAuth, MemberController.getMemberById);
indexRouter.post("/members", UserAuth, adminAuth, upload.single("profileImage"), MemberController.adminAddMember);
indexRouter.patch("/members/:id", UserAuth, adminAuth, upload.single("profileImage"), MemberController.adminUpdateMember);
indexRouter.delete("/members/:id", UserAuth, adminAuth, MemberController.adminDeleteMember);

indexRouter.get("/family/my", UserAuth, FamilyController.getMyFamilyMembers);
indexRouter.post("/family", UserAuth, upload.single("profileImage"), FamilyController.addFamilyMember);
indexRouter.get("/family", UserAuth, FamilyController.getAllFamilyMembers);
indexRouter.get("/family/:id", UserAuth, FamilyController.getFamilyMemberById);
indexRouter.patch("/family/:id", UserAuth, upload.single("profileImage"), FamilyController.updateFamilyMember);
indexRouter.delete("/family/:id", UserAuth, FamilyController.deleteFamilyMember);

indexRouter.get("/events", UserAuth, EventController.getAllEvents);
indexRouter.get("/events/:id", UserAuth, EventController.getEventById);
indexRouter.post("/events", UserAuth, adminAuth, upload.single("image"), EventController.createEvent);
indexRouter.patch("/events/:id", UserAuth, adminAuth, upload.single("image"), EventController.updateEvent);
indexRouter.delete("/events/:id", UserAuth, adminAuth, EventController.deleteEvent);
indexRouter.post("/events/:id/attend", UserAuth, EventController.toggleAttendEvent);

indexRouter.post("/upload/image", UserAuth, upload.single("image"), async (req, res) => {
  try {
    if (!req.file) {
      return sendBadRequestResponse(res, "Image file is required");
    }
    const folder = req.body.folder || "matwa/uploads";
    const uploaded = await uploadFile(req.file, folder);
    return sendSuccessResponse(res, "Image uploaded to Cloudinary successfully", uploaded);
  } catch (error) {
    return sendErrorResponse(res, 500, "Failed to upload image", error);
  }
});

indexRouter.get("/upload/list", UserAuth, adminAuth, async (req, res) => {
  try {
    const prefix = req.query.prefix || "matwa";
    const resources = await listCloudinaryResources(prefix);
    return sendSuccessResponse(res, "Cloudinary images fetched successfully", resources);
  } catch (error) {
    return sendErrorResponse(res, 500, "Failed to list Cloudinary images", error);
  }
});

indexRouter.delete("/upload/delete", UserAuth, async (req, res) => {
  try {
    const { imageUrl, publicId } = req.body;
    const target = publicId || imageUrl;
    if (!target) {
      return sendBadRequestResponse(res, "imageUrl or publicId is required");
    }
    const deleted = await deleteFileFromCloudinary(target);
    return sendSuccessResponse(res, "Image delete processed", { deleted });
  } catch (error) {
    return sendErrorResponse(res, 500, "Failed to delete image", error);
  }
});

indexRouter.delete("/upload/deleteMany", UserAuth, adminAuth, async (req, res) => {
  try {
    const { images } = req.body;
    if (!Array.isArray(images) || !images.length) {
      return sendBadRequestResponse(res, "images array is required");
    }
    const result = await deleteManyFromCloudinary(images);
    return sendSuccessResponse(res, "Deleted multiple images from Cloudinary", result);
  } catch (error) {
    return sendErrorResponse(res, 500, "Failed to delete multiple images", error);
  }
});

export default indexRouter;
