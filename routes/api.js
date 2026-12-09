import express from "express";
import { sendResponse } from "../utils/sendResponse.js";
import mongoose from "mongoose";
import { catchAsync } from "../utils/catchAsync.js";
import multer from "multer";
import uploadFileMiddleware from "../middleware/uploadFileMiddleware.js";
import { folderName } from "../config/config.js";


const api = express.Router();

const upload = multer();

api.get('/', catchAsync(async (req, res) => {
    const connectionState = mongoose.connection.readyState;
    // 1 means connected
    if (connectionState === 1) {
        return sendResponse(res, 200, 'Files uploaded successfully!', true, { state: 'connected' });
    } else {
        return sendResponse(res, 500, 'Database not connected', false, { state: 'disconnected' });
    }
}));

api.post('/images/upload', catchAsync(async (req, res) => {
    await uploadFileMiddleware(req, res);

    if (req?.files?.length === 0) {
        return sendResponse(res, 400, 'Please upload at least one file!', false);
    }
    const filenames = req.files?.map(file => file.filename);
    const formattedImages = filenames?.map(filename => `/${folderName}/${filename}`);
    return sendResponse(res, 200, 'Files uploaded successfully!', true, formattedImages);
}));


export default api;

