import { v2 as cloudinary } from "cloudinary";
import dotenv from "dotenv";

dotenv.config();

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
});

export const uploadBufferToCloudinary = (buffer, options = {}) => {
  return new Promise((resolve, reject) => {
    const uploadOptions = {
      folder: options.folder || "matwa/uploads",
      resource_type: options.resource_type || "auto",
      ...options,
    };

    const stream = cloudinary.uploader.upload_stream(uploadOptions, (error, result) => {
      if (error) return reject(error);
      resolve(result);
    });

    stream.end(buffer);
  });
};

export const extractPublicIdFromUrl = (fileUrl) => {
  if (!fileUrl || typeof fileUrl !== "string") return null;

  if (!fileUrl.startsWith("http://") && !fileUrl.startsWith("https://")) {
    return fileUrl;
  }

  try {
    const url = new URL(fileUrl);
    const parts = url.pathname.split("/upload/");
    if (parts.length < 2) return null;

    let publicIdPart = parts[1].replace(/^v\d+\//, "");
    const lastDot = publicIdPart.lastIndexOf(".");
    if (lastDot !== -1) {
      publicIdPart = publicIdPart.substring(0, lastDot);
    }
    return decodeURIComponent(publicIdPart);
  } catch {
    return null;
  }
};

export const deleteFromCloudinary = async (publicIdOrUrl, resourceType = "image") => {
  try {
    if (!publicIdOrUrl) return false;

    const publicId = extractPublicIdFromUrl(publicIdOrUrl);
    if (!publicId) return false;

    const result = await cloudinary.uploader.destroy(publicId, {
      resource_type: resourceType,
    });
    return result?.result === "ok" || result?.result === "not found";
  } catch (error) {
    console.error("Failed to delete file from Cloudinary:", error.message);
    return false;
  }
};

export { cloudinary };
export default cloudinary;
