import multer from 'multer';
import { ALLOWED_IMAGE_TYPES } from '../services/storage.js';
import { AppError, badRequest } from '../utils/errors.js';

const MAX_BYTES = 10 * 1024 * 1024;

const parser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_IMAGE_TYPES.includes(file.mimetype)) cb(null, true);
    else cb(badRequest('Only JPG, PNG and WEBP images are allowed'));
  },
}).single('file');

/** Accepts one image in the multipart field "file" (max 10 MB) as req.file. */
export function singleImage(req, res, next) {
  parser(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(new AppError(413, 'File size exceeds maximum allowed limit of 10MB'));
      }
      return next(badRequest(err.message));
    }
    if (err) return next(err);
    if (!req.file) return next(badRequest('An image file is required in the "file" field'));
    next();
  });
}
