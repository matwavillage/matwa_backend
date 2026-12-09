import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import UserModel from "../model/user.model.js";
import FamilyMemberModel from "../model/familyMember.model.js";
import { uploadFile, deleteFileFromCloudinary } from "../middleware/imageupload.js";
import {
  sendSuccessResponse,
  sendCreatedResponse,
  sendBadRequestResponse,
  sendNotFoundResponse,
  sendErrorResponse,
} from "../utils/Response.utils.js";

const formatMember = (user) => ({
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
  isActive: user.isActive,
  createdAt: user.createdAt,
});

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

export class MemberController {
  static async getMyDetails(req, res) {
    try {
      const user = await UserModel.findOne({ _id: req.user._id, isDeleted: false }).select(
        "-password -otp"
      );
      if (!user) {
        return sendNotFoundResponse(res, "User profile not found.");
      }

      const familyMembers = await FamilyMemberModel.find({
        userId: user._id,
        isDeleted: false,
      }).sort({ createdAt: 1 });

      return sendSuccessResponse(res, "Member & family info fetched successfully", {
        member: formatMember(user),
        familyMembersCount: familyMembers.length,
        familyMembers,
      });
    } catch (error) {
      console.error("Get My Details Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to fetch member details", error);
    }
  }

  static async updateMyDetails(req, res) {
    let uploaded = null;
    try {
      const user = await UserModel.findOne({ _id: req.user._id, isDeleted: false });
      if (!user) {
        return sendNotFoundResponse(res, "User not found.");
      }

      const {
        fullName,
        mobileNumber,
        email,
        dateOfBirth,
        gender,
        education,
        occupation,
        city,
        country,
        isAbroad,
      } = req.body;

      if (email !== undefined) {
        const cleanEmail = String(email).toLowerCase().trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          return sendBadRequestResponse(res, "Please enter a valid email address!");
        }
        const emailExists = await UserModel.findOne({
          email: cleanEmail,
          _id: { $ne: user._id },
          isDeleted: false,
        });
        if (emailExists) {
          return res.status(409).json({
            success: false,
            message: "Email is already used by another account.",
            result: [],
          });
        }
        user.email = cleanEmail;
      }

      if (mobileNumber !== undefined) {
        const cleanMobile = String(mobileNumber).replace(/[\s-]/g, "").trim();
        if (!/^\+?\d{10,15}$/.test(cleanMobile)) {
          return sendBadRequestResponse(res, "Please enter a valid mobile number!");
        }
        const mobileExists = await UserModel.findOne({
          mobileNumber: cleanMobile,
          _id: { $ne: user._id },
          isDeleted: false,
        });
        if (mobileExists) {
          return res.status(409).json({
            success: false,
            message: "Mobile number is already used by another account.",
            result: [],
          });
        }
        user.mobileNumber = cleanMobile;
      }

      if (fullName !== undefined && String(fullName).trim()) {
        user.fullName = String(fullName).trim();
      }
      if (dateOfBirth !== undefined) {
        user.dateOfBirth = parseDateOrNull(dateOfBirth);
      }
      if (gender !== undefined) {
        if (gender && !["Male", "Female", "Other"].includes(gender)) {
          return sendBadRequestResponse(res, "Gender must be Male, Female, or Other.");
        }
        user.gender = gender || null;
      }
      if (education !== undefined) user.education = String(education).trim();
      if (occupation !== undefined) user.occupation = String(occupation).trim();
      if (city !== undefined) user.city = String(city).trim();
      if (country !== undefined) user.country = String(country).trim() || "India";
      if (isAbroad !== undefined) user.isAbroad = parseBoolean(isAbroad, user.isAbroad);

      if (req.file) {
        uploaded = await uploadFile(req.file, "matwa/profiles");
        if (user.profileImagePublicId) {
          await deleteFileFromCloudinary(user.profileImagePublicId);
        }
        user.profileImage = uploaded.url;
        user.profileImagePublicId = uploaded.publicId;
      }

      await user.save();

      return sendSuccessResponse(res, "Your details updated successfully", {
        member: formatMember(user),
      });
    } catch (error) {
      if (uploaded?.publicId) {
        await deleteFileFromCloudinary(uploaded.publicId);
      }
      console.error("Update My Details Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to update details", error);
    }
  }

  static async getAllMembers(req, res) {
    try {
      const search = (req.query.search || "").trim().toLowerCase();
      const type = (req.query.type || "all").toLowerCase().trim();

      const [users, familyMembers] = await Promise.all([
        UserModel.find({
          isDeleted: false,
          isActive: true,
          approvalStatus: "approved",
        })
          .select("-password -otp")
          .sort({ fullName: 1 })
          .lean(),
        FamilyMemberModel.find({ isDeleted: false })
          .populate("userId", "fullName city country isAbroad approvalStatus isDeleted")
          .sort({ name: 1 })
          .lean(),
      ]);

      const activeFamilyMembers = familyMembers.filter(
        (fm) => fm.userId && !fm.userId.isDeleted && fm.userId.approvalStatus === "approved"
      );

      let combined = [];

      if (type === "all" || type === "users") {
        combined.push(
          ...users.map((u) => ({
            _id: u._id,
            id: u._id,
            source: "user",
            familyHeadId: u._id,
            name: u.fullName,
            relation: "Head",
            education: u.education || "",
            occupation: u.occupation || "",
            mobileNumber: u.mobileNumber || "",
            email: u.email || "",
            city: u.city || "",
            country: u.country || "India",
            isAbroad: Boolean(u.isAbroad),
            profileImage: u.profileImage || "",
            role: u.role,
          }))
        );
      }

      if (type === "all" || type === "family") {
        combined.push(
          ...activeFamilyMembers.map((fm) => ({
            _id: fm._id,
            id: fm._id,
            source: "family_member",
            familyHeadId: fm.userId?._id || fm.userId,
            familyHeadName: fm.userId?.fullName || "",
            name: fm.name,
            relation: fm.relation,
            education: fm.education || "",
            occupation: fm.occupation || "",
            mobileNumber: fm.mobileNumber || "",
            city: fm.city || fm.userId?.city || "",
            country: fm.country || fm.userId?.country || "India",
            isAbroad: Boolean(fm.isAbroad),
            profileImage: fm.profileImage || "",
          }))
        );
      }

      const totalMembers = combined.length;
      const totalFamilies = users.length;

      if (search) {
        combined = combined.filter(
          (item) =>
            item.name?.toLowerCase().includes(search) ||
            item.education?.toLowerCase().includes(search) ||
            item.occupation?.toLowerCase().includes(search) ||
            item.city?.toLowerCase().includes(search) ||
            item.mobileNumber?.toLowerCase().includes(search)
        );
      }

      return sendSuccessResponse(res, "Members fetched successfully", {
        totalMembers,
        filteredCount: combined.length,
        totalFamilies,
        members: combined,
      });
    } catch (error) {
      console.error("Get All Members Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to fetch member list", error);
    }
  }

  static async getMemberById(req, res) {
    try {
      const { id } = req.params;
      if (!mongoose.Types.ObjectId.isValid(id)) {
        return sendBadRequestResponse(res, "Invalid member ID.");
      }

      const user = await UserModel.findOne({ _id: id, isDeleted: false }).select("-password -otp");
      if (!user) {
        return sendNotFoundResponse(res, "Member not found.");
      }

      const familyMembers = await FamilyMemberModel.find({
        userId: user._id,
        isDeleted: false,
      }).sort({ createdAt: 1 });

      return sendSuccessResponse(res, "Member details fetched successfully", {
        member: formatMember(user),
        familyMembersCount: familyMembers.length,
        familyMembers,
      });
    } catch (error) {
      return sendErrorResponse(res, 500, "Failed to fetch member details", error);
    }
  }

  static async adminAddMember(req, res) {
    let uploaded = null;
    try {
      const fullName = (req.body.fullName || req.body.name || "").trim();
      const mobileNumber = (req.body.mobileNumber || req.body.mobile || "").trim();
      const email = (req.body.email || "").toLowerCase().trim();
      const password = req.body.password;
      const role = ["admin", "member"].includes(String(req.body.role || "").toLowerCase())
        ? String(req.body.role).toLowerCase()
        : "member";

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

      const existing = await UserModel.findOne({
        $or: [{ email }, { mobileNumber: cleanMobile }],
      });
      if (existing && !existing.isDeleted) {
        return res.status(409).json({
          success: false,
          message: "Email or mobile number is already registered.",
          result: [],
        });
      }

      if (req.file) {
        uploaded = await uploadFile(req.file, "matwa/profiles");
      }

      const hashedPassword = await bcrypt.hash(String(password), 10);

      const newUser = await UserModel.create({
        fullName,
        mobileNumber: cleanMobile,
        email,
        password: hashedPassword,
        dateOfBirth: parseDateOrNull(req.body.dateOfBirth),
        gender: ["Male", "Female", "Other"].includes(req.body.gender) ? req.body.gender : null,
        education: (req.body.education || "").trim(),
        occupation: (req.body.occupation || "").trim(),
        city: (req.body.city || "").trim(),
        country: (req.body.country || "India").trim(),
        isAbroad: parseBoolean(req.body.isAbroad, false),
        role,
        approvalStatus: "approved",
        approvedBy: req.user._id,
        approvedAt: new Date(),
        profileImage: uploaded?.url || "",
        profileImagePublicId: uploaded?.publicId || "",
      });

      return sendCreatedResponse(res, "Member added successfully by admin", {
        member: formatMember(newUser),
      });
    } catch (error) {
      if (uploaded?.publicId) {
        await deleteFileFromCloudinary(uploaded.publicId);
      }
      console.error("Admin Add Member Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to add member", error);
    }
  }

  static async adminUpdateMember(req, res) {
    let uploaded = null;
    try {
      const { id } = req.params;
      if (!mongoose.Types.ObjectId.isValid(id)) {
        return sendBadRequestResponse(res, "Invalid member ID.");
      }

      const user = await UserModel.findOne({ _id: id, isDeleted: false });
      if (!user) {
        return sendNotFoundResponse(res, "Member not found.");
      }

      const {
        fullName,
        mobileNumber,
        email,
        dateOfBirth,
        gender,
        education,
        occupation,
        city,
        country,
        isAbroad,
        role,
        approvalStatus,
        isActive,
        password,
      } = req.body;

      if (email !== undefined) {
        const cleanEmail = String(email).toLowerCase().trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          return sendBadRequestResponse(res, "Please enter a valid email address!");
        }
        const emailExists = await UserModel.findOne({
          email: cleanEmail,
          _id: { $ne: user._id },
          isDeleted: false,
        });
        if (emailExists) {
          return res.status(409).json({
            success: false,
            message: "Email is already used by another account.",
            result: [],
          });
        }
        user.email = cleanEmail;
      }

      if (mobileNumber !== undefined) {
        const cleanMobile = String(mobileNumber).replace(/[\s-]/g, "").trim();
        if (!/^\+?\d{10,15}$/.test(cleanMobile)) {
          return sendBadRequestResponse(res, "Please enter a valid mobile number!");
        }
        const mobileExists = await UserModel.findOne({
          mobileNumber: cleanMobile,
          _id: { $ne: user._id },
          isDeleted: false,
        });
        if (mobileExists) {
          return res.status(409).json({
            success: false,
            message: "Mobile number is already used by another account.",
            result: [],
          });
        }
        user.mobileNumber = cleanMobile;
      }

      if (fullName !== undefined && String(fullName).trim()) user.fullName = String(fullName).trim();
      if (dateOfBirth !== undefined) user.dateOfBirth = parseDateOrNull(dateOfBirth);
      if (gender !== undefined) {
        if (gender && !["Male", "Female", "Other"].includes(gender)) {
          return sendBadRequestResponse(res, "Gender must be Male, Female, or Other.");
        }
        user.gender = gender || null;
      }
      if (education !== undefined) user.education = String(education).trim();
      if (occupation !== undefined) user.occupation = String(occupation).trim();
      if (city !== undefined) user.city = String(city).trim();
      if (country !== undefined) user.country = String(country).trim() || "India";
      if (isAbroad !== undefined) user.isAbroad = parseBoolean(isAbroad, user.isAbroad);
      if (role !== undefined && ["member", "admin"].includes(String(role).toLowerCase())) {
        user.role = String(role).toLowerCase();
      }
      if (
        approvalStatus !== undefined &&
        ["pending", "approved", "rejected"].includes(String(approvalStatus).toLowerCase())
      ) {
        user.approvalStatus = String(approvalStatus).toLowerCase();
        user.approvedBy = req.user._id;
        user.approvedAt = new Date();
      }
      if (isActive !== undefined) {
        user.isActive = parseBoolean(isActive, user.isActive);
      }
      if (password && String(password).length >= 6) {
        user.password = await bcrypt.hash(String(password), 10);
        user.tokenVersion = (user.tokenVersion || 0) + 1;
      }

      if (req.file) {
        uploaded = await uploadFile(req.file, "matwa/profiles");
        if (user.profileImagePublicId) {
          await deleteFileFromCloudinary(user.profileImagePublicId);
        }
        user.profileImage = uploaded.url;
        user.profileImagePublicId = uploaded.publicId;
      }

      await user.save();

      return sendSuccessResponse(res, "Member updated successfully by admin", {
        member: formatMember(user),
      });
    } catch (error) {
      if (uploaded?.publicId) {
        await deleteFileFromCloudinary(uploaded.publicId);
      }
      console.error("Admin Update Member Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to update member", error);
    }
  }

  static async adminDeleteMember(req, res) {
    try {
      const { id } = req.params;
      if (!mongoose.Types.ObjectId.isValid(id)) {
        return sendBadRequestResponse(res, "Invalid member ID.");
      }

      if (String(id) === String(req.user._id)) {
        return sendBadRequestResponse(res, "Admin cannot delete their own active account.");
      }

      const user = await UserModel.findOne({ _id: id, isDeleted: false });
      if (!user) {
        return sendNotFoundResponse(res, "Member not found.");
      }

      if (user.profileImagePublicId) {
        await deleteFileFromCloudinary(user.profileImagePublicId);
      }

      user.isDeleted = true;
      user.isActive = false;
      user.tokenVersion = (user.tokenVersion || 0) + 1;
      await user.save();

      await FamilyMemberModel.updateMany(
        { userId: user._id, isDeleted: false },
        { $set: { isDeleted: true } }
      );

      return sendSuccessResponse(res, "Member deleted successfully by admin.");
    } catch (error) {
      console.error("Admin Delete Member Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to delete member", error);
    }
  }
}
