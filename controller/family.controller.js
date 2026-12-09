import mongoose from "mongoose";
import FamilyMemberModel, { FAMILY_RELATIONS } from "../model/familyMember.model.js";
import UserModel from "../model/user.model.js";
import { uploadFile, deleteFileFromCloudinary } from "../middleware/imageupload.js";
import {
  sendSuccessResponse,
  sendCreatedResponse,
  sendBadRequestResponse,
  sendForbiddenResponse,
  sendNotFoundResponse,
  sendErrorResponse,
} from "../utils/Response.utils.js";

const parseDateOrNull = (val) => {
  if (!val) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
};

const parseBoolean = (val, fallback = false) => {
  if (typeof val === "boolean") return val;
  if (typeof val === "string") {
    if (val.toLowerCase() === "true") return true;
    if (val.toLowerCase() === "false") return false;
  }
  return fallback;
};

export class FamilyController {
  static async addFamilyMember(req, res) {
    let uploaded = null;
    try {
      const name = (req.body.name || "").trim();
      const relation = (req.body.relation || "").trim();
      const gender = (req.body.gender || "Male").trim();
      const mobileNumber = (req.body.mobileNumber || "").trim();

      if (!name || !relation) {
        return sendBadRequestResponse(res, "Name and relation are required!");
      }

      if (!FAMILY_RELATIONS.includes(relation)) {
        return sendBadRequestResponse(
          res,
          `Relation must be one of: ${FAMILY_RELATIONS.join(", ")}`
        );
      }

      if (!["Male", "Female", "Other"].includes(gender)) {
        return sendBadRequestResponse(res, "Gender must be Male, Female, or Other.");
      }

      let targetUserId = req.user._id;
      if (req.body.userId && String(req.body.userId) !== String(req.user._id)) {
        if (req.user.role !== "admin") {
          return sendForbiddenResponse(
            res,
            "You can only add family members to your own family."
          );
        }
        if (!mongoose.Types.ObjectId.isValid(req.body.userId)) {
          return sendBadRequestResponse(res, "Invalid userId.");
        }
        const ownerExists = await UserModel.exists({ _id: req.body.userId, isDeleted: false });
        if (!ownerExists) {
          return sendNotFoundResponse(res, "Target family owner user not found.");
        }
        targetUserId = req.body.userId;
      }

      if (req.file) {
        uploaded = await uploadFile(req.file, "matwa/family");
      }

      const familyMember = await FamilyMemberModel.create({
        userId: targetUserId,
        name,
        relation,
        dateOfBirth: parseDateOrNull(req.body.dateOfBirth),
        gender,
        education: (req.body.education || "").trim(),
        occupation: (req.body.occupation || "").trim(),
        mobileNumber: mobileNumber.replace(/[\s-]/g, ""),
        city: (req.body.city || "").trim(),
        country: (req.body.country || "India").trim(),
        isAbroad: parseBoolean(req.body.isAbroad, false),
        profileImage: uploaded?.url || "",
        profileImagePublicId: uploaded?.publicId || "",
      });

      return sendCreatedResponse(res, "Family member added successfully", {
        familyMember,
      });
    } catch (error) {
      if (uploaded?.publicId) {
        await deleteFileFromCloudinary(uploaded.publicId);
      }
      console.error("Add Family Member Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to add family member", error);
    }
  }

  static async getMyFamilyMembers(req, res) {
    try {
      const familyMembers = await FamilyMemberModel.find({
        userId: req.user._id,
        isDeleted: false,
      }).sort({ createdAt: 1 });

      return sendSuccessResponse(res, "Family members fetched successfully", {
        count: familyMembers.length,
        familyMembers,
      });
    } catch (error) {
      return sendErrorResponse(res, 500, "Failed to fetch your family members", error);
    }
  }

  static async getAllFamilyMembers(req, res) {
    try {
      const filter = { isDeleted: false };
      if (req.query.userId) {
        if (!mongoose.Types.ObjectId.isValid(req.query.userId)) {
          return sendBadRequestResponse(res, "Invalid userId filter.");
        }
        filter.userId = req.query.userId;
      }

      const familyMembers = await FamilyMemberModel.find(filter)
        .populate("userId", "fullName mobileNumber email city")
        .sort({ createdAt: -1 });

      return sendSuccessResponse(res, "Family members fetched successfully", {
        count: familyMembers.length,
        familyMembers,
      });
    } catch (error) {
      return sendErrorResponse(res, 500, "Failed to fetch family members", error);
    }
  }

  static async getFamilyMemberById(req, res) {
    try {
      const { id } = req.params;
      if (!mongoose.Types.ObjectId.isValid(id)) {
        return sendBadRequestResponse(res, "Invalid family member ID.");
      }

      const familyMember = await FamilyMemberModel.findOne({ _id: id, isDeleted: false }).populate(
        "userId",
        "fullName mobileNumber email city"
      );

      if (!familyMember) {
        return sendNotFoundResponse(res, "Family member not found.");
      }

      return sendSuccessResponse(res, "Family member fetched successfully", {
        familyMember,
      });
    } catch (error) {
      return sendErrorResponse(res, 500, "Failed to fetch family member", error);
    }
  }

  static async updateFamilyMember(req, res) {
    let uploaded = null;
    try {
      const { id } = req.params;
      if (!mongoose.Types.ObjectId.isValid(id)) {
        return sendBadRequestResponse(res, "Invalid family member ID.");
      }

      const familyMember = await FamilyMemberModel.findOne({ _id: id, isDeleted: false });
      if (!familyMember) {
        return sendNotFoundResponse(res, "Family member not found.");
      }

      const isOwner = String(familyMember.userId) === String(req.user._id);
      const isAdmin = req.user.role === "admin";

      if (!isAdmin && !isOwner) {
        return sendForbiddenResponse(
          res,
          "Access Denied. You can only update your own family members."
        );
      }

      const {
        name,
        relation,
        dateOfBirth,
        gender,
        education,
        occupation,
        mobileNumber,
        city,
        country,
        isAbroad,
      } = req.body;

      if (name !== undefined && String(name).trim()) {
        familyMember.name = String(name).trim();
      }
      if (relation !== undefined) {
        if (!FAMILY_RELATIONS.includes(relation)) {
          return sendBadRequestResponse(
            res,
            `Relation must be one of: ${FAMILY_RELATIONS.join(", ")}`
          );
        }
        familyMember.relation = relation;
      }
      if (dateOfBirth !== undefined) {
        familyMember.dateOfBirth = parseDateOrNull(dateOfBirth);
      }
      if (gender !== undefined) {
        if (!["Male", "Female", "Other"].includes(gender)) {
          return sendBadRequestResponse(res, "Gender must be Male, Female, or Other.");
        }
        familyMember.gender = gender;
      }
      if (education !== undefined) familyMember.education = String(education).trim();
      if (occupation !== undefined) familyMember.occupation = String(occupation).trim();
      if (mobileNumber !== undefined) {
        familyMember.mobileNumber = String(mobileNumber).replace(/[\s-]/g, "").trim();
      }
      if (city !== undefined) familyMember.city = String(city).trim();
      if (country !== undefined) familyMember.country = String(country).trim() || "India";
      if (isAbroad !== undefined) {
        familyMember.isAbroad = parseBoolean(isAbroad, familyMember.isAbroad);
      }

      if (req.file) {
        uploaded = await uploadFile(req.file, "matwa/family");
        if (familyMember.profileImagePublicId) {
          await deleteFileFromCloudinary(familyMember.profileImagePublicId);
        }
        familyMember.profileImage = uploaded.url;
        familyMember.profileImagePublicId = uploaded.publicId;
      }

      await familyMember.save();

      return sendSuccessResponse(res, "Family member updated successfully", {
        familyMember,
      });
    } catch (error) {
      if (uploaded?.publicId) {
        await deleteFileFromCloudinary(uploaded.publicId);
      }
      console.error("Update Family Member Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to update family member", error);
    }
  }

  static async deleteFamilyMember(req, res) {
    try {
      const { id } = req.params;
      if (!mongoose.Types.ObjectId.isValid(id)) {
        return sendBadRequestResponse(res, "Invalid family member ID.");
      }

      const familyMember = await FamilyMemberModel.findOne({ _id: id, isDeleted: false });
      if (!familyMember) {
        return sendNotFoundResponse(res, "Family member not found.");
      }

      const isOwner = String(familyMember.userId) === String(req.user._id);
      const isAdmin = req.user.role === "admin";

      if (!isAdmin && !isOwner) {
        return sendForbiddenResponse(
          res,
          "Access Denied. You can only delete your own family members."
        );
      }

      if (familyMember.profileImagePublicId) {
        await deleteFileFromCloudinary(familyMember.profileImagePublicId);
      }

      familyMember.isDeleted = true;
      await familyMember.save();

      return sendSuccessResponse(res, "Family member deleted successfully.");
    } catch (error) {
      console.error("Delete Family Member Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to delete family member", error);
    }
  }
}
