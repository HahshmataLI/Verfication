import Reference from "../models/Reference.js";

// Create
export const createReference = async (req, res) => {
  try {
    const reference = await Reference.create(req.body);
    res.status(201).json(reference);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
};

// Read all
export const getReferences = async (req, res) => {
  try {
    const refs = await Reference.find().sort({ country: 1, docType: 1 });
    res.json(refs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Read one
export const getReferenceById = async (req, res) => {
  try {
    const ref = await Reference.findById(req.params.id);
    if (!ref) return res.status(404).json({ error: "Reference not found" });
    res.json(ref);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Update
export const updateReference = async (req, res) => {
  try {
    const updated = await Reference.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true
    });
    if (!updated) return res.status(404).json({ error: "Reference not found" });
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
};

// Delete
export const deleteReference = async (req, res) => {
  try {
    const removed = await Reference.findByIdAndDelete(req.params.id);
    if (!removed) return res.status(404).json({ error: "Reference not found" });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
