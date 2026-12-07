/**
 * External Integrations Facade (`server/integrations/index.ts`)
 * Consolidates Firebase Admin, Resend Email Mailer, and Payment Gateway readiness checks.
 */
export {
  getFirebaseAdminStatus,
  verifyFirebaseIdToken,
  type VerifiedFirebaseUser,
} from '../services/firebaseAdmin';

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
