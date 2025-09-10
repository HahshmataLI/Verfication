import express from "express";
import { scanDocument, uploadMiddleware, getScanJobs, getScanJobById } from "../controllers/scanController.js";

const router = express.Router();

router.post("/", uploadMiddleware, scanDocument);
router.get("/", getScanJobs);
router.get("/:id", getScanJobById);

export default router;
