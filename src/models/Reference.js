import mongoose from "mongoose";
// src/models/Reference.js

const fieldSchema = new mongoose.Schema({
  name: String,       // e.g. "Name", "DateOfBirth", "City"
  regex: String       // pattern to validate field
});

const referenceSchema = new mongoose.Schema({
  country: { type: String, required: true },
  docType: { type: String, required: true },
  fields: [fieldSchema],  // <-- now can include address fields
  forgeryIndicators: [String],
  barcodeFormat: { type: String }
});

referenceSchema.index({ country: 1, docType: 1 }, { unique: true });

export default mongoose.model("Reference", referenceSchema);
