// src/models/ScanJob.js
import mongoose from "mongoose";

const scanJobSchema = new mongoose.Schema({
  country: String,
  docType: String,
  status: {
    type: String,
    enum: ["recognized", "unrecognized", "fake", "under_review"],
    default: "unrecognized"
  },
  extractedText: String,
  fields: {
    passportNumber: String,
    surname: String,
    name: String,
    dob: String,
    expiry: String,
    mrz: String
  },
  createdAt: { type: Date, default: Date.now }
});

export default mongoose.model("ScanJob", scanJobSchema);
