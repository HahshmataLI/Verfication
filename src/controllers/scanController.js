// src/controllers/scanController.js
import multer from "multer";
import path from "path";
import fs from "fs";
import { runOCR } from "../services/ocrService.js";
import { checkForgeryIndicators } from "../services/forgeryService.js";
import { verifyAgainstReference } from "../services/verificationService.js";
import ScanJob from "../models/ScanJob.js";

/**
 * Helper: map common MRZ issuing country alpha-3 -> readable country
 * Extend this map as you add more countries.
 */
const alpha3ToCountry = {
  CAN: "Canada",
  USA: "Usa",
  PAK: "Pakistan"
};

/** Simple MRZ parser (TD3 passports, tolerant) */
function parseMRZ(mrz) {
  try {
    if (!mrz || typeof mrz !== "string") return null;
    const lines = mrz.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) return null;

    const l1 = lines[0];
    const l2 = lines[1];

    // Require some minimum length to be confident it's MRZ-like
    if (l1.length < 30 || l2.length < 30) return null;

    // Parse line1
    const docType = l1.substring(0, 2);
    const issuingCountry = l1.substring(2, 5).replace(/</g, "");
    const namePart = l1.substring(5);
    const nameParts = namePart.split("<<");
    const surname = (nameParts[0] || "").replace(/</g, " ").trim();
    const givenNames = (nameParts.slice(1).join(" ") || "").replace(/</g, " ").trim();

    // Parse line2
    const passportNumber = (l2.substring(0, 9) || "").replace(/</g, "").trim();
    const nationality = (l2.substring(10, 13) || "").replace(/</g, "").trim();
    const dobRaw = (l2.substring(13, 19) || "").trim(); // YYMMDD
    const sex = (l2.substring(20, 21) || "").replace(/</g, "").trim();
    const expiryRaw = (l2.substring(21, 27) || "").trim(); // YYMMDD

    // Convert YYMMDD -> ISO-ish YYYY-MM-DD where possible (best-effort)
    const toFullYear = (yyStr, forDob = true) => {
      if (!/^\d{2}$/.test(yyStr)) return null;
      const yy = parseInt(yyStr, 10);
      const currentYY = new Date().getFullYear() % 100;
      if (forDob) return yy > currentYY ? 1900 + yy : 2000 + yy;
      return 2000 + yy; // expiry usually future (assume 2000+)
    };

    const formatYYMMDD = (raw) => {
      if (!/^\d{6}$/.test(raw)) return null;
      const yy = raw.substring(0, 2);
      const mm = raw.substring(2, 4);
      const dd = raw.substring(4, 6);
      const year = toFullYear(yy, true);
      if (!year) return null;
      return `${year.toString().padStart(4, "0")}-${mm}-${dd}`;
    };

    const dob = formatYYMMDD(dobRaw);
    const expiry = formatYYMMDD(expiryRaw) || (expiryRaw ? (() => {
      // fallback: try treat as 20YYMMDD
      const yy = expiryRaw.substring(0,2);
      const mm = expiryRaw.substring(2,4);
      const dd = expiryRaw.substring(4,6);
      const year = 2000 + parseInt(yy,10);
      return `${year}-${mm}-${dd}`;
    })() : "");

    return {
      mrz: `${l1}\n${l2}`,
      docType,
      issuingCountry,
      nationality,
      surname,
      name: givenNames,
      passportNumber,
      dob: dob || dobRaw,
      expiry: expiry || expiryRaw,
      sex
    };
  } catch (err) {
    console.warn("parseMRZ failed:", err && err.message ? err.message : err);
    return null;
  }
}

/** Basic address extractors (best-effort, generic) */
function extractAddressFields(text) {
  const fields = {
    addressLine: "",
    street: "",
    city: "",
    state: "",
    zipCode: ""
  };

  if (!text || typeof text !== "string") return fields;

  // Normalize whitespace
  const t = text.replace(/\r/g, "\n");

  // 1) Try to find an "Address:" line
  const addressLineMatch = t.match(/Address[:\s]*([^\n\r]{10,200})/i);
  if (addressLineMatch) fields.addressLine = addressLineMatch[1].trim();

  // 2) Try to find common "street, city, state ZIP" patterns
  // e.g. "123 Main St, New York, NY 10001"
  const streetCityStateZip = t.match(/([0-9A-Za-z\.\- ]{5,100}),\s*([A-Za-z \-\.]{2,50}),\s*([A-Z]{2}|[A-Za-z]{2,20})\s*(\d{5}(-\d{4})?)/);
  if (streetCityStateZip) {
    fields.street = streetCityStateZip[1].trim();
    fields.city = streetCityStateZip[2].trim();
    fields.state = streetCityStateZip[3].trim();
    fields.zipCode = streetCityStateZip[4].trim();
    if (!fields.addressLine) fields.addressLine = `${fields.street}, ${fields.city}, ${fields.state} ${fields.zipCode}`;
    return fields;
  }

  // 3) US-style: detect 5-digit zip
  const zipMatch = t.match(/\b(\d{5})(?:-\d{4})?\b/);
  if (zipMatch) fields.zipCode = zipMatch[1];

  // 4) City + state patterns: "City, ST" or "City ST"
  const cityStateMatch = t.match(/([A-Za-z \-]{2,40}),\s*([A-Z]{2})\b/);
  if (cityStateMatch) {
    fields.city = fields.city || cityStateMatch[1].trim();
    fields.state = fields.state || cityStateMatch[2].trim();
  }

  // 5) If an Address line wasn't found, try to capture long line that looks like an address
  if (!fields.addressLine) {
    const longLine = t.split("\n").find(l => l && l.length > 20 && /[0-9]/.test(l));
    if (longLine) {
      fields.addressLine = longLine.trim();
      // street as first comma segment
      const parts = longLine.split(",");
      if (parts.length > 0) fields.street = parts[0].trim();
      if (parts.length > 1 && !fields.city) fields.city = parts[1].trim();
    }
  }

  return fields;
}

// -------------- Multer config --------------
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, "uploads/"),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 8 * 1024 * 1024 }, // 8 MB
  fileFilter: (req, file, cb) => {
    const allowed = /\.(jpe?g|png|tiff|bmp|pdf)$/i;
    if (allowed.test(file.originalname)) cb(null, true);
    else cb(new Error("Only images and PDFs are allowed"));
  }
});

export const uploadMiddleware = upload.single("file");

// -------------- main endpoint --------------
export const scanDocument = async (req, res) => {
  try {
    // normalize incoming country/docType a bit
    let countryRaw = (req.body.country || "").toString().trim();
    let docTypeRaw = (req.body.docType || "").toString().trim();

    if (!req.file) return res.status(400).json({ error: "File is required" });
    const filePath = req.file.path;

    // 1. OCR
    const text = await runOCR(filePath);

    // remove upload
    fs.unlink(filePath, (err) => {
      if (err) console.warn("Failed to delete upload:", err.message);
    });

    // 2. Forgery quick-check
    const forgeryResult = checkForgeryIndicators(text);
    if (forgeryResult === "fake") {
      const job = await ScanJob.create({
        country: countryRaw,
        docType: docTypeRaw,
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

    // 3. Recognition: try MRZ -> then Reference DB
    let recognition = { status: "unrecognized", fields: {} };

    // 3a. MRZ detection (more tolerant)
    try {
      const mrzMatch = (text || "").toString().match(/([A-Z0-9<]{30,90})/g);
      if (mrzMatch && mrzMatch.length >= 2) {
        // create candidate MRZ block: prefer first two lines
        const mrzBlock = mrzMatch.slice(0, 2).join("\n");
        const parsed = parseMRZ(mrzBlock);

        if (parsed) {
          // override country from MRZ if recognized alpha3
          if (parsed.issuingCountry && alpha3ToCountry[parsed.issuingCountry]) {
            countryRaw = alpha3ToCountry[parsed.issuingCountry];
          }

          recognition = {
            status: "recognized",
            fields: {
              passportNumber: parsed.passportNumber || "",
              surname: parsed.surname || "",
              name: parsed.name || "",
              dob: parsed.dob || "",
              expiry: parsed.expiry || "",
              mrz: parsed.mrz || mrzBlock
            }
          };
        }
      }
    } catch (err) {
      console.warn("MRZ check failed:", err && err.message ? err.message : err);
    }

    // 3b. Reference DB fallback if MRZ didn't yield fields
    if (!recognition.fields || Object.keys(recognition.fields).length === 0) {
      try {
        const refVerify = await verifyAgainstReference(countryRaw, docTypeRaw, text);

        // refVerify may return string or object
        if (typeof refVerify === "string") {
          recognition.status = refVerify || "under_review";
          recognition.fields = {};
        } else if (refVerify && typeof refVerify === "object") {
          // If refVerify provides fields mapping, use them; otherwise determine recognized/unrecognized
          const hasFields = refVerify.fields && Object.keys(refVerify.fields).length > 0;
          recognition.status = refVerify.status || (hasFields ? "recognized" : "under_review");
          recognition.fields = refVerify.fields || {};
        } else {
          recognition = { status: "under_review", fields: {} };
        }
      } catch (err) {
        console.warn("Reference verification failed:", err && err.message ? err.message : err);
        recognition = { status: "under_review", fields: {} };
      }
    }

    // 3c. Address extraction (best-effort) and add into recognition.fields
    const addressFields = extractAddressFields(text);
    recognition.fields = { ...recognition.fields, ...addressFields };

    // 4. Save ScanJob (ensure fields fit schema)
    const job = await ScanJob.create({
      country: countryRaw,
      docType: docTypeRaw,
      status: recognition.status === "recognized" ? "recognized" : recognition.status === "fake" ? "fake" : "under_review",
      extractedText: text,
      fields: {
        passportNumber: recognition.fields.passportNumber || recognition.fields.PassportNumber || recognition.fields.passportNumber || recognition.fields.passportNumber || recognition.fields.passportNumber || recognition.fields.passportNumber || recognition.fields.passportNumber || recognition.fields.passportNumber || recognition.fields.passportNumber || recognition.fields.passportNumber || recognition.fields.passportNumber || recognition.fields.passportNumber || recognition.fields.passportNumber || recognition.fields.passportNumber || recognition.fields.passportNumber,
        surname: recognition.fields.surname || recognition.fields.Surname || "",
        name: recognition.fields.name || recognition.fields.Name || "",
        dob: recognition.fields.dob || recognition.fields.DateOfBirth || "",
        expiry: recognition.fields.expiry || recognition.fields.ExpiryDate || "",
        mrz: recognition.fields.mrz || recognition.fields.MRZ || "",
        // address pieces - optional
        state: recognition.fields.state || "",
        city: recognition.fields.city || "",
        street: recognition.fields.street || "",
        zipCode: recognition.fields.zipCode || "",
        addressLine: recognition.fields.addressLine || ""
      }
    });

    // 5. Map to client-friendly message
    let message = "";
    switch (recognition.status) {
      case "recognized":
        message = "Id has a recognized ID format";
        break;
      case "fake":
        message = "ID has a known Fake ID format";
        break;
      case "under_review":
      case "unrecognized":
        message = "Id has a new or unrecognized ID format. (under Barcode Detective review)";
        break;
      default:
        message = "Service Disabled or No Wifi !";
    }

    // 6. Respond
    res.json({
      status: recognition.status,
      message,
      job,
      fields: {
        passportNumber: job.fields.passportNumber,
        surname: job.fields.surname,
        name: job.fields.name,
        dob: job.fields.dob,
        expiry: job.fields.expiry,
        mrz: job.fields.mrz,
        state: job.fields.state,
        city: job.fields.city,
        street: job.fields.street,
        zipCode: job.fields.zipCode,
        addressLine: job.fields.addressLine
      }
    });
  } catch (err) {
    console.error("Scan error:", err && err.message ? err.message : err);
    res.status(500).json({
      status: "error",
      message: "Service Disabled or No Wifi !",
      error: err && err.message ? err.message : String(err)
    });
  }
};

// -------------- HISTORY handlers --------------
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
