
/**
 * Verifies OCR text against MRZ (if applicable) and Reference DB (regex rules).
 * Returns a structured object with status + fields.
 */
// src/services/verificationService.js
import Reference from "../models/Reference.js";

/**
 * Verifies OCR text against Reference DB (regex rules).
 * Returns a structured object with status + fields.
 */
export const verifyAgainstReference = async (country, docType, text) => {
  const ref = await Reference.findOne({ country, docType });
  if (!ref) {
    return {
      status: "under_review", // "new/unrecognized ID format"
      fields: {}
    };
  }

  let fieldsResult = {};
  let allValid = true;

  for (let field of ref.fields) {
    try {
      const regex = new RegExp(field.regex, "i");
      const isValid = regex.test(text);
      fieldsResult[field.name] = isValid;
      if (!isValid) allValid = false;
    } catch (err) {
      console.warn(`Invalid regex for field "${field.name}":`, err.message);
      fieldsResult[field.name] = false;
      allValid = false;
    }
  }

  // Decide status
  let status;
  if (allValid) {
    status = "recognized";
  } else {
    status = "fake"; // some fields didn’t match → potential forgery
  }

  return { status, fields: fieldsResult };
};

