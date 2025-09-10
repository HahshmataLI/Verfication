import mongoose from "mongoose";

const fieldSchema = new mongoose.Schema({
  name: String,       // e.g. "Name", "DateOfBirth"
  regex: String,      // pattern to validate field
});

const referenceSchema = new mongoose.Schema({
  country: { type: String, required: true },     // e.g. "Pakistan"
  docType: { type: String, required: true },     // e.g. "Passport"
  fields: [fieldSchema],                         // rules for OCR validation
  forgeryIndicators: [String],                   // optional: visual forgery checks
  barcodeFormat: { type: String },               // optional: known barcode structure
});

// Ensure uniqueness (one record per country + docType)
referenceSchema.index({ country: 1, docType: 1 }, { unique: true });

export default mongoose.model("Reference", referenceSchema);
