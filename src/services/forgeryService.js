export const checkForgeryIndicators = (text) => {
  // Simple stub check
  if (text.includes("FAKE")) return "fake";
  return "clean";
};
