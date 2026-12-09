import express from "express";
import api from "./routes/api.js";
import cors from "cors";
import { sendResponse } from "./utils/sendResponse.js";

import connectDB from "./config/Connectdb.js";

connectDB();
const app = express();
const port = process.env.PORT || 3003;

app.use(express.json());
app.use(cors());
app.use((err, req, res, next) => {
  console.error(err); // log it
  return sendResponse(res, 500, {
    message: 'Something went wrong.',
    error_message: err.message
  }, false);
});

app.get('/', (req, res) => {
    res.send('Hello World!c');
});

app.use("/api", api);

app.listen(port, () => {
    console.log(`Example app listening at http://localhost:${port}`);
});
