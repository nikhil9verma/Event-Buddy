import { v2 as cloudinary } from 'cloudinary';
import { serviceUnavailable, badRequest } from '../utils/errors.js';

export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Image uploads to Cloudinary, under eventhub/<folder>. */
export function createStorageService(config, log = console) {
  const { cloudName, apiKey, apiSecret } = config.cloudinary;
  const configured = Boolean(cloudName && apiKey && apiSecret);
  if (configured) {
    cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });
  }

  return {
    configured,

    /** Uploads an image buffer and returns its permanent https URL. */
    async upload(file, folder) {
      if (!configured) throw serviceUnavailable('Image uploads are not configured on this server');
      if (!file || !ALLOWED_IMAGE_TYPES.includes(file.mimetype)) {
        throw badRequest('Only JPG, PNG and WEBP images are allowed');
      }
      const result = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          { folder: `eventhub/${folder}`, resource_type: 'image' },
          (err, res) => (err ? reject(err) : resolve(res)),
        );
        stream.end(file.buffer);
      }).catch((err) => {
        log.error('Cloudinary upload failed', err);
        throw badRequest('Failed to upload image');
      });
      return result.secure_url;
    },

    /** Best-effort delete of an image previously returned by upload(). Never throws. */
    async remove(url) {
      if (!configured || !url) return;
      try {
        // https://res.cloudinary.com/<cloud>/image/upload/v123/eventhub/<folder>/<id>.<ext>
        const parts = new URL(url).pathname.split('/');
        const file = parts.at(-1);
        const publicId = `${parts.at(-3)}/${parts.at(-2)}/${file.replace(/\.[^.]+$/, '')}`;
        await cloudinary.uploader.destroy(publicId);
      } catch (err) {
        log.warn(`Could not delete old image: ${err.message}`);
      }
    },
  };
}
