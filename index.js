// import express from "express";
// import { createServer } from "http";
// import helmet from "helmet";
// import cors from "cors";
// import logger from "morgan";
// import dotenv from "dotenv";
// import mongoose from "mongoose";
// import dns from "node:dns/promises";
// import { connectDB } from "./DB/connectdb.js";
// import IndexRoute from "./routes/index.routes.js";
// import { sendErrorResponse } from "./utils/Response.utils.js";

// dotenv.config();
// dns.setServers(["1.1.1.1", "8.8.8.8"]);

// const app = express();
// const httpServer = createServer(app);

// app.use(
//   helmet({
//     contentSecurityPolicy: false,
//   })
// );
// app.use(
//   cors({
//     origin: "*",
//     methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
//     allowedHeaders: ["Content-Type", "Authorization", "Accept", "Origin", "X-Requested-With"],
//     credentials: true,
//   })
// );
// app.options("/{*path}", cors());
// app.use(express.json());
// app.use(express.urlencoded({ extended: true }));
// app.use(logger("dev"));
// app.use("/public", express.static("public"));
// app.use("/assets", express.static("assets"));

// const DB_URL = process.env.MONGO_URL || process.env.DB_URL;
// connectDB(DB_URL).catch((err) => {
//   console.error("Database connection error:", err.message);
// });

// app.get("/", (req, res) => {
//   return res.send("<h1>Matwa Backend API is working!</h1>");
// });

// app.get("/health", (req, res) => {
//   const dbState = mongoose.connection.readyState;
//   const dbStatus =
//     dbState === 1
//       ? "connected"
//       : dbState === 2
//         ? "connecting"
//         : dbState === 3
//           ? "disconnecting"
//           : "disconnected";

//   return res.json({
//     server: "running",
//     database: dbStatus,
//     timestamp: new Date(),
//   });
// });

// app.use("/api", IndexRoute);

// app.use((err, req, res, next) => {
//   console.error(err);
//   return sendErrorResponse(
//     res,
//     err.statusCode || 500,
//     err.message || "Something went wrong.",
//     err
//   );
// });

// const PORT = process.env.PORT || 8000;
// httpServer.listen(PORT, () => {
//   console.log(`Matwa Backend Server is running on port : ${PORT}`);
// });

import express from "express";
import cors from "cors";
import IndexRoute from "./routes/index.routes.js";
import { connectDB } from "./DB/connectdb.js";
const DB_URL = process.env.MONGO_URL || process.env.DB_URL;
connectDB(DB_URL);
const app = express();
const port = process.env.PORT || 3003;

app.use(express.json());
app.use(cors());


app.get('/', (req, res) => {
    res.send('Hello World!');
});

app.use("/api", IndexRoute);

app.listen(port, () => {
    console.log(`Example app listening at http://localhost:${port}`);
});

export default app;