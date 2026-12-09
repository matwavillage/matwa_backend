import UserModel from "../model/user.model.js";
import FamilyMemberModel from "../model/familyMember.model.js";
import EventModel from "../model/event.model.js";
import { sendSuccessResponse, sendErrorResponse } from "../utils/Response.utils.js";

export class HomeController {
  static async getHomeDashboard(req, res) {
    try {
      const now = new Date();
      now.setHours(0, 0, 0, 0);

      const [approvedUsers, activeFamilyMembers, upcomingEvents] = await Promise.all([
        UserModel.find({
          isDeleted: false,
          isActive: true,
          approvalStatus: "approved",
        })
          .select("isAbroad")
          .lean(),
        FamilyMemberModel.find({ isDeleted: false })
          .populate("userId", "approvalStatus isDeleted")
          .lean(),
        EventModel.find({ isDeleted: false, eventDate: { $gte: now } })
          .sort({ eventDate: 1 })
          .limit(1)
          .lean(),
      ]);

      const validFamilyMembers = activeFamilyMembers.filter(
        (fm) => fm.userId && !fm.userId.isDeleted && fm.userId.approvalStatus === "approved"
      );

      const totalFamilies = approvedUsers.length;
      const totalMembers = totalFamilies + validFamilyMembers.length;
      const abroadCount =
        approvedUsers.filter((u) => u.isAbroad).length +
        validFamilyMembers.filter((fm) => fm.isAbroad).length;

      const rawNextEvent = upcomingEvents[0] || null;
      const nextEvent = rawNextEvent
        ? {
            _id: rawNextEvent._id,
            title: rawNextEvent.title,
            eventDate: rawNextEvent.eventDate,
            eventTime: rawNextEvent.eventTime || "",
            location: rawNextEvent.location,
            description: rawNextEvent.description || "",
            attendeeCount: (rawNextEvent.attendees || []).length,
            isAttending: (rawNextEvent.attendees || []).some(
              (a) => String(a.userId) === String(req.user._id)
            ),
          }
        : null;

      return sendSuccessResponse(res, "Home dashboard fetched successfully", {
        user: {
          _id: req.user._id,
          fullName: req.user.fullName,
          role: req.user.role,
          profileImage: req.user.profileImage || "",
        },
        stats: {
          totalMembers,
          totalFamilies,
          abroadCount,
        },
        nextEvent,
      });
    } catch (error) {
      console.error("Home Dashboard Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to load home dashboard", error);
    }
  }
}
