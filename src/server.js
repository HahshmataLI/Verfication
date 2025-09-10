import express from "express";
import dotenv from "dotenv";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import connectDB from "./config/db.js";
import referenceRoutes from "./routes/referenceRoutes.js";
import scanRoutes from "./routes/scanRoutes.js";

dotenv.config();
const app = express();
const PORT = process.env.PORT || 5000;

// middleware
app.use(cors());
app.use(helmet());
app.use(express.json());
app.use(morgan("dev"));
app.use(express.static("public"));
// connect DB
connectDB();

// routes
app.get("/health", (req, res) => res.json({ ok: true }));
app.use("/api/v1/reference", referenceRoutes);
app.use("/api/v1/scan", scanRoutes);

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
