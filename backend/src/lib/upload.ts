import multer from "multer";

/** Photo uploads kept in memory; sharp resizes them before anything is written to disk. */
export const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith("image/")) cb(null, true);
    else cb(new Error("Please upload a photo (JPG or PNG)"));
  },
});
