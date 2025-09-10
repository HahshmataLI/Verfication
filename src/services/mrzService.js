// // src/services/mrzService.js
// // Robust MRZ extractor + simple parser for ICAO passport MRZ (2-line, 44-char)

// export const parseMRZ = (rawText) => {
//   if (!rawText || typeof rawText !== "string") return null;

//   // Split lines, normalize and keep candidates that contain '<' and alnum
//   const lines = rawText
//     .split(/\r?\n/)
//     .map((l) => l.trim())
//     .filter(Boolean);

//   // Clean each line: keep only A-Z, 0-9 and '<'
//   const cleaned = lines
//     .map((l) => l.replace(/[^A-Za-z0-9<]/g, "").toUpperCase())
//     .filter((l) => l.length >= 20 && l.includes("<"));

//  // After cleaning & picking candidates
// if (cleaned.length < 1) return null;

// // If 2+ lines, take last two; if only 1, treat as line2
// let line1 = cleaned.length >= 2 ? cleaned[cleaned.length - 2] : "";
// let line2 = cleaned[cleaned.length - 1];

// const padTo44 = (s) => s.padEnd(44, "<").slice(0, 44);
// line1 = line1 ? padTo44(line1) : "";
// line2 = padTo44(line2);

// // If line1 missing or too broken, skip parsing name but still parse line2
//   // Helper: expand YY to full year for DOB (DOB usually in past)
//   const toFullYearDOB = (yyStr) => {
//     const yy = parseInt(yyStr, 10);
//     const currentYY = new Date().getFullYear() % 100;
//     return (yy > currentYY ? 1900 + yy : 2000 + yy);
//   };

//   // Helper: expand YY for expiry (treat as 2000+YY)
//   const toFullYearExpiry = (yyStr) => {
//     const yy = parseInt(yyStr, 10);
//     return 2000 + yy;
//   };

//   try {
//     // Parse line1 (example: P<CANMARTIN<<SARAH<<<<<<<<<<<<)
//     const documentType = line1.substring(0, 1);
//     const issuingState = line1.substring(2, 5).replace(/</g, "");
//     // name part after index 5; surname and given names separated by '<<'
//     const namePart = line1.substring(5);
//     const nameParts = namePart.split("<<");
//     const surname = (nameParts[0] || "").replace(/</g, "").trim();
//     const given = (nameParts.slice(1).join(" ") || "").replace(/</g, " ").trim();

//     // Parse line2
//     const documentNumberRaw = line2.substring(0, 9);
//     const documentNumber = documentNumberRaw.replace(/</g, "").trim();
//     const nationality = line2.substring(10, 13).replace(/</g, "");
//     const dobRaw = line2.substring(13, 19); // YYMMDD
//     const sex = line2.substring(20, 21).replace(/</g, "");
//     const expiryRaw = line2.substring(21, 27); // YYMMDD

//     // convert dates to ISO where possible
//     const dobYY = dobRaw.substring(0, 2);
//     const dobMM = dobRaw.substring(2, 4);
//     const dobDD = dobRaw.substring(4, 6);
//     const expiryYY = expiryRaw.substring(0, 2);
//     const expiryMM = expiryRaw.substring(2, 4);
//     const expiryDD = expiryRaw.substring(4, 6);

//     const dobFullYear = toFullYearDOB(dobYY);
//     const expiryFullYear = toFullYearExpiry(expiryYY);

//     const dobISO = `${dobFullYear.toString().padStart(4, "0")}-${dobMM}-${dobDD}`;
//     const expiryISO = `${expiryFullYear.toString().padStart(4, "0")}-${expiryMM}-${expiryDD}`;

//   return {
//   documentType: line1 ? line1.substring(0, 1) : "P",
//   issuingState: line1 ? line1.substring(2, 5).replace(/</g, "") : "",
//   surname: line1 ? (nameParts[0] || "").replace(/</g, "").trim() : "",
//   givenNames: line1 ? (nameParts.slice(1).join(" ") || "").replace(/</g, " ").trim() : "",
//   documentNumber,
//   nationality,
//   dob: dobISO,
//   sex,
//   expiry: expiryISO,
//   raw: { line1, line2 }
// };
//   } catch (err) {
//     // If something unexpected happens, return null
//     // Caller can log the error if needed
//     return null;
//   }
// };
// src/services/mrzParser.js

/**
 * Simple MRZ Parser for Passports (TD3 format)
 * Works for 2-line, 44-char MRZ
 * Example lines:
 * P<CANMARTIN<<SARAH<<<<<<<<<<<<<<<<<<<<<<<<<<<
 * P001756ZA5CAN9505047F3303034<<<<<<<<<<<<<<06
 */

export function parseMRZ(mrz) {
  if (!mrz || typeof mrz !== "string") return null;

  // Split MRZ into lines
  const lines = mrz.trim().split("\n").map(l => l.trim());
  if (lines.length < 2) return null;

  const line1 = lines[0];
  const line2 = lines[1];

  try {
    // --- Line 1 ---
    const docType = line1.slice(0, 1);          // P
    const issuingCountry = line1.slice(2, 5);   // CAN
    const names = line1.slice(5).split("<<");
    const surname = names[0].replace(/</g, "").trim();
    const givenNames = names[1] ? names[1].replace(/</g, " ").trim() : "";

    // --- Line 2 ---
    const passportNumber = line2.slice(0, 9).replace(/</g, "");
    const nationality = line2.slice(10, 13).replace(/</g, "");
    const dobRaw = line2.slice(13, 19); // YYMMDD
    const sex = line2.slice(20, 21);
    const expiryRaw = line2.slice(21, 27); // YYMMDD

    // Format dates (simple YYYY-MM-DD, assume >= 2000 for YY < 50)
    const formatDate = (raw) => {
      const yy = parseInt(raw.slice(0, 2), 10);
      const year = yy < 50 ? 2000 + yy : 1900 + yy;
      const month = raw.slice(2, 4);
      const day = raw.slice(4, 6);
      return `${year}-${month}-${day}`;
    };

    const dateOfBirth = formatDate(dobRaw);
    const expiryDate = formatDate(expiryRaw);

    return {
      docType,
      issuingCountry,
      surname,
      givenNames,
      passportNumber,
      nationality,
      dateOfBirth,
      sex,
      expiryDate,
      raw: mrz
    };
  } catch (err) {
    console.warn("MRZ parse failed:", err.message);
    return null;
  }
}
