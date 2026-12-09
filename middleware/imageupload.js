import multer from "multer";
import sharp from "sharp";
import path from "node:path";
import {
  cloudinary,
  uploadBufferToCloudinary,
  deleteFromCloudinary,
  extractPublicIdFromUrl,
} from "../utils/cloudinary.config.js";

export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
});

export const uploadFile = async (file, folder = "matwa/uploads") => {
  if (!file) throw new Error("No file provided");

  const ext = path.extname(file.originalname).toLowerCase();
  let buffer = file.buffer;

  if (file.mimetype?.startsWith("image/")) {
    const shouldConvert = ext === ".jfif" || file.mimetype === "application/octet-stream";
    if (shouldConvert) {
      buffer = await sharp(file.buffer).jpeg({ quality: 90 }).toBuffer();
    }
  }

  const baseName = path
    .basename(file.originalname, ext)
    .replace(/\s+/g, "_")
    .replace(/[^\w-]/g, "");

  const result = await uploadBufferToCloudinary(buffer, {
    folder,
    public_id: `${Date.now()}_${baseName || "file"}`,
    resource_type: "auto",
  });

  return {
    url: result.secure_url,
    publicId: result.public_id,
    format: result.format,
    bytes: result.bytes,
  };
};

export const uploadPDF = async (file, folder = "matwa/documents") => {
  if (!file) throw new Error("No file provided");

  const ext = path.extname(file.originalname).toLowerCase();
  if (ext !== ".pdf") {
    throw new Error("Only PDF files are allowed");
  }

  const baseName = path
    .basename(file.originalname, ext)
    .replace(/\s+/g, "_")
    .replace(/[^\w-]/g, "");

  const result = await uploadBufferToCloudinary(file.buffer, {
    folder,
    public_id: `${Date.now()}_${baseName || "document"}`,
    resource_type: "raw",
  });

  return {
    url: result.secure_url,
    publicId: result.public_id,
    format: result.format || "pdf",
    bytes: result.bytes,
  };
};

export const deleteFileFromCloudinary = async (fileUrlOrPublicId, resourceType = "image") => {
  return deleteFromCloudinary(fileUrlOrPublicId, resourceType);
};

export const listCloudinaryResources = async (prefix = "matwa", maxResults = 100) => {
  const data = await cloudinary.api.resources({
    type: "upload",
    prefix,
    max_results: maxResults,
  });

  return (data.resources || []).map((item) => ({
    publicId: item.public_id,
    url: item.secure_url,
    format: item.format,
    bytes: item.bytes,
    createdAt: item.created_at,
  }));
};

export const deleteManyFromCloudinary = async (urlsOrPublicIds = [], resourceType = "image") => {
  const publicIds = urlsOrPublicIds
    .map((item) => extractPublicIdFromUrl(item))
    .filter(Boolean);

  if (!publicIds.length) return { deleted: {} };

  return cloudinary.api.delete_resources(publicIds, {
    resource_type: resourceType,
  });
};
