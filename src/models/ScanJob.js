import mongoose from "mongoose";

const ScanJobSchema = new mongoose.Schema(
  {
    country: { type: String },
    docType: { type: String },
    status: { type: String, required: true },
    extractedText: { type: String },
    fields: {
      type: mongoose.Schema.Types.Mixed, // <-- important (can store any object)
      default: {}
    }
  },
  { timestamps: true }
);

export default mongoose.model("ScanJob", ScanJobSchema);
