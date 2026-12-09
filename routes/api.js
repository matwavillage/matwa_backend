import express from "express";
import { sendResponse } from "../utils/sendResponse.js";
import mongoose from "mongoose";
import { catchAsync } from "../utils/catchAsync.js";
import multer from "multer";


const api = express.Router();

const upload = multer();

api.get('/', catchAsync(async (req, res) => {
    const connectionState = mongoose.connection.readyState;
    // 1 means connected
    if (connectionState === 1) {
        return sendResponse(res, 200, 'Files uploaded successfully!sxcscd', true, { state: 'connected' }); 
    } else {
        return sendResponse(res, 500, 'Database not connected', false, { state: 'disconnected' });
    }
}));


export default api;

