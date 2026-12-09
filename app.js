import express from "express";
import api from "./routes/api.js";
import cors from "cors";
import { sendResponse } from "./utils/sendResponse.js";
import { assetsUrl, folderName } from "./config/config.js";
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
    res.send('Hello World!');
});
app.use(`/${folderName}`, express.static(assetsUrl));
app.use("/api", api);

app.listen(port, () => {
    console.log(`Example app listening at http://localhost:${port}`);
});
