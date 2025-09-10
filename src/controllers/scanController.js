// src/controllers/scanController.js
import multer from "multer";
import path from "path";
import fs from "fs";
import { runOCR } from "../services/ocrService.js";
import { checkForgeryIndicators } from "../services/forgeryService.js";
import { verifyAgainstReference } from "../services/verificationService.js";
import ScanJob from "../models/ScanJob.js";
  

// ---------------- MRZ Parser ----------------
function parseMRZ(mrz) {
  try {
    if (!mrz) return null;
    const l1 = mrz.split("\n")[0] || "";
    const l2 = mrz.split("\n")[1] || "";

    if (l1.length >= 30 && l2.length >= 30) {
      const docType = l1.substring(0, 2);
      const issuingCountry = l1.substring(2, 5);
      const namesRaw = l1.substring(5).replace(/</g, " ").trim();
      const [surname, ...rest] = namesRaw.split(" ");
      const givenNames = rest.join(" ");

      const passportNumber = l2.substring(0, 9).replace(/</g, "");
      const dob = l2.substring(13, 19); // YYMMDD
      const expiry = l2.substring(21, 27); // YYMMDD

      return {
        mrz,
        docType,
        issuingCountry,
        surname,
        name: givenNames,
        passportNumber,
        dob,
        expiry
      };
    }
    return null;
  } catch (err) {
    console.warn("parseMRZ failed:", err.message);
    return null;
  }
}

// ---------------- Multer ----------------
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, "uploads/"),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (req, file, cb) => {
    const allowed = /\.(jpe?g|png|tiff|bmp|pdf)$/i;
    if (allowed.test(file.originalname)) cb(null, true);
    else cb(new Error("Only images and PDFs are allowed"));
  }
});

export const uploadMiddleware = upload.single("file");

// ---------------- Main Scan ----------------
export const scanDocument = async (req, res) => {
  try {
    const { country, docType } = req.body;
    if (!req.file) return res.status(400).json({ error: "File is required" });
    const filePath = req.file.path;

    // 1: OCR
    const text = await runOCR(filePath);

    // remove uploaded file
    fs.unlink(filePath, (err) => {
      if (err) console.warn("Failed to delete upload:", err.message);
    });

    // 2: Forgery
    const forgeryResult = checkForgeryIndicators(text);
    if (forgeryResult === "fake") {
      const job = await ScanJob.create({
        country,
        docType,
        status: "fake",
        extractedText: text,
        fields: {}
      });
      return res.json({
        status: "fake",
        message: "ID has a known Fake ID format",
        job,
        fields: {}
      });
    }

    // 3: Recognition
    let recognition = { status: "unrecognized", fields: {} };

    // 3a: MRZ

// ...

// 3a: MRZ Verification (if available)
try {
  const mrzMatch = text.match(/([A-Z0-9<]{30,90})/g);
  if (mrzMatch && mrzMatch.length >= 2) {
    const mrzBlock = mrzMatch.slice(0, 2).join("\n");
    const parsed = parseMRZ(mrzBlock);

   if (parsed) {
  recognition = {
    status: "recognized",
    fields: {
      PassportNumber: parsed.passportNumber || "",
      Surname: parsed.surname || "",
      Name: parsed.name || "",
      DateOfBirth: parsed.dob || "",
      ExpiryDate: parsed.expiry || "",
      MRZ: parsed.mrz || mrzBlock
    }
  };
}

  }
} catch (err) {
  console.warn("MRZ check failed:", err.message);
}


    // 3b: Reference DB fallback
    if (!recognition.fields || Object.keys(recognition.fields).length === 0) {
      try {
        const refVerify = await verifyAgainstReference(country, docType, text);
        recognition = {
          status: refVerify.fields && Object.keys(refVerify.fields).length > 0
            ? "recognized"
            : "under_review",
          fields: refVerify.fields || {}
        };
      } catch (err) {
        console.warn("Reference verification failed:", err.message);
        recognition = { status: "under_review", fields: {} };
      }
    }

    // 4: Save ScanJob
    const job = await ScanJob.create({
      country,
      docType,
      status: recognition.status,
      extractedText: text,
      fields: recognition.fields
    });

    // 5: Map statuses → client messages
    let message = "";
    switch (recognition.status) {
      case "recognized":
        message = "Id has a recognized ID format";
        break;
      case "fake":
        message = "ID has a known Fake ID format";
        break;
      case "under_review":
        message = "Id has a new or unrecognized ID format. (under Barcode Detective review)";
        break;
      default:
        message = "Service Disabled or No Wifi !";
    }

    // 6: Respond
    res.json({
      status: recognition.status,
      message,
      job,
      fields: recognition.fields || {}
    });

  } catch (err) {
    console.error("Scan error:", err);
    res.status(500).json({
      status: "error",
      message: "Service Disabled or No Wifi !",
      error: err.message
    });
  }
};

// ---------------- History ----------------
export const getScanJobs = async (req, res) => {
  try {
    const jobs = await ScanJob.find().sort({ createdAt: -1 }).limit(200);
    res.json(jobs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const getScanJobById = async (req, res) => {
  try {
    const job = await ScanJob.findById(req.params.id);
    if (!job) return res.status(404).json({ error: "Scan job not found" });
    res.json(job);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
