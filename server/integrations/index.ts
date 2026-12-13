/**
 * External Integrations Facade (`server/integrations/index.ts`)
 * Consolidates Cloudinary Media Storage, Resend Email Mailer, and Payment Gateway readiness checks.
 */
export {
  createCloudinarySignature,
  deleteCloudinaryImage,
  getCloudinaryStatus,
  isCloudinaryConfigured,
  uploadImageToCloudinary,
  type CloudinaryUploadResult,
} from './cloudinary';

export {
  resolveResendSender,
  sendAdminNotificationEmail,
  sendOrderConfirmationEmail,
  sendOrderStatusEmail,
  sendPasswordResetEmail,
  sendTestResendEmail,
  sendWelcomeEmail,
  type DispatchedEmailResult,
} from '../mailer';
