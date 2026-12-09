import mongoose from "mongoose";
import EventModel from "../model/event.model.js";
import { uploadFile, deleteFileFromCloudinary } from "../middleware/imageupload.js";
import {
  sendSuccessResponse,
  sendCreatedResponse,
  sendBadRequestResponse,
  sendNotFoundResponse,
  sendErrorResponse,
} from "../utils/Response.utils.js";

const formatEvent = (event, currentUserId = null) => {
  const attendees = event.attendees || [];
  const isAttending = currentUserId
    ? attendees.some((a) => String(a.userId?._id || a.userId) === String(currentUserId))
    : false;

  return {
    _id: event._id,
    id: event._id,
    title: event.title,
    eventDate: event.eventDate,
    eventTime: event.eventTime || "",
    location: event.location,
    description: event.description || "",
    image: event.image || "",
    attendeeCount: attendees.length,
    isAttending,
    createdBy: event.createdBy,
    createdAt: event.createdAt,
  };
};

export class EventController {
  static async createEvent(req, res) {
    let uploaded = null;
    try {
      const title = (req.body.title || req.body.eventTitle || "").trim();
      const rawDate = req.body.eventDate || req.body.date;
      const eventTime = (req.body.eventTime || req.body.time || "").trim();
      const location = (req.body.location || req.body.eventLocation || "").trim();
      const description = (req.body.description || "").trim();

      if (!title || !rawDate || !location) {
        return sendBadRequestResponse(
          res,
          "Event title, event date, and event location are required!"
        );
      }

      const parsedDate = new Date(rawDate);
      if (Number.isNaN(parsedDate.getTime())) {
        return sendBadRequestResponse(res, "Please provide a valid event date!");
      }

      if (req.file) {
        uploaded = await uploadFile(req.file, "matwa/events");
      }

      const event = await EventModel.create({
        title,
        eventDate: parsedDate,
        eventTime,
        location,
        description,
        image: uploaded?.url || "",
        imagePublicId: uploaded?.publicId || "",
        createdBy: req.user._id,
      });

      return sendCreatedResponse(res, "Snehmilan event created successfully", {
        event: formatEvent(event, req.user._id),
      });
    } catch (error) {
      if (uploaded?.publicId) {
        await deleteFileFromCloudinary(uploaded.publicId);
      }
      console.error("Create Event Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to create event", error);
    }
  }

  static async getAllEvents(req, res) {
    try {
      const events = await EventModel.find({ isDeleted: false })
        .sort({ eventDate: 1 })
        .lean();

      return sendSuccessResponse(res, "Events fetched successfully", {
        count: events.length,
        events: events.map((ev) => formatEvent(ev, req.user._id)),
      });
    } catch (error) {
      return sendErrorResponse(res, 500, "Failed to fetch events", error);
    }
  }

  static async getEventById(req, res) {
    try {
      const { id } = req.params;
      if (!mongoose.Types.ObjectId.isValid(id)) {
        return sendBadRequestResponse(res, "Invalid event ID.");
      }

      const event = await EventModel.findOne({ _id: id, isDeleted: false }).populate(
        "attendees.userId",
        "fullName mobileNumber profileImage"
      );

      if (!event) {
        return sendNotFoundResponse(res, "Event not found.");
      }

      return sendSuccessResponse(res, "Event fetched successfully", {
        event: formatEvent(event, req.user._id),
        attendees: event.attendees,
      });
    } catch (error) {
      return sendErrorResponse(res, 500, "Failed to fetch event details", error);
    }
  }

  static async updateEvent(req, res) {
    let uploaded = null;
    try {
      const { id } = req.params;
      if (!mongoose.Types.ObjectId.isValid(id)) {
        return sendBadRequestResponse(res, "Invalid event ID.");
      }

      const event = await EventModel.findOne({ _id: id, isDeleted: false });
      if (!event) {
        return sendNotFoundResponse(res, "Event not found.");
      }

      const title = req.body.title ?? req.body.eventTitle;
      const rawDate = req.body.eventDate ?? req.body.date;
      const eventTime = req.body.eventTime ?? req.body.time;
      const location = req.body.location ?? req.body.eventLocation;
      const description = req.body.description;

      if (title !== undefined && String(title).trim()) event.title = String(title).trim();
      if (rawDate !== undefined) {
        const parsed = new Date(rawDate);
        if (Number.isNaN(parsed.getTime())) {
          return sendBadRequestResponse(res, "Please provide a valid event date!");
        }
        event.eventDate = parsed;
      }
      if (eventTime !== undefined) event.eventTime = String(eventTime).trim();
      if (location !== undefined && String(location).trim()) {
        event.location = String(location).trim();
      }
      if (description !== undefined) event.description = String(description).trim();

      if (req.file) {
        uploaded = await uploadFile(req.file, "matwa/events");
        if (event.imagePublicId) {
          await deleteFileFromCloudinary(event.imagePublicId);
        }
        event.image = uploaded.url;
        event.imagePublicId = uploaded.publicId;
      }

      await event.save();

      return sendSuccessResponse(res, "Event updated successfully", {
        event: formatEvent(event, req.user._id),
      });
    } catch (error) {
      if (uploaded?.publicId) {
        await deleteFileFromCloudinary(uploaded.publicId);
      }
      console.error("Update Event Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to update event", error);
    }
  }

  static async deleteEvent(req, res) {
    try {
      const { id } = req.params;
      if (!mongoose.Types.ObjectId.isValid(id)) {
        return sendBadRequestResponse(res, "Invalid event ID.");
      }

      const event = await EventModel.findOne({ _id: id, isDeleted: false });
      if (!event) {
        return sendNotFoundResponse(res, "Event not found.");
      }

      if (event.imagePublicId) {
        await deleteFileFromCloudinary(event.imagePublicId);
      }

      event.isDeleted = true;
      await event.save();

      return sendSuccessResponse(res, "Event deleted successfully.");
    } catch (error) {
      console.error("Delete Event Error:", error.message);
      return sendErrorResponse(res, 500, "Failed to delete event", error);
    }
  }

  static async toggleAttendEvent(req, res) {
    try {
      const { id } = req.params;
      if (!mongoose.Types.ObjectId.isValid(id)) {
        return sendBadRequestResponse(res, "Invalid event ID.");
      }

      const event = await EventModel.findOne({ _id: id, isDeleted: false });
      if (!event) {
        return sendNotFoundResponse(res, "Event not found.");
      }

      const idx = event.attendees.findIndex(
        (a) => String(a.userId) === String(req.user._id)
      );

      let isAttending = false;
      if (idx === -1) {
        event.attendees.push({ userId: req.user._id, attendedAt: new Date() });
        isAttending = true;
      } else {
        event.attendees.splice(idx, 1);
        isAttending = false;
      }

      await event.save();

      return sendSuccessResponse(
        res,
        isAttending ? "Marked as attending event" : "Removed attendance from event",
        {
          eventId: event._id,
          isAttending,
          attendeeCount: event.attendees.length,
        }
      );
    } catch (error) {
      return sendErrorResponse(res, 500, "Failed to update event attendance", error);
    }
  }
}
