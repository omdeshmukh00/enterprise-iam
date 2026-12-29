import { Router } from 'express';
import { SuperAdminController } from '../controllers/superadmin.controller.js';
import { authenticateSuperAdmin } from '../middleware/superAdminAuth.js';
import { validate } from '../middleware/validate.js';
import { apiRateLimiter, loginRateLimiter } from '../middleware/rateLimiter.js';
import {
  superAdminLoginSchema,
  superAdminOtpSendSchema,
  superAdminOtpVerifySchema,
  superAdminTotpVerifySchema,
  superAdminTotpChallengeSchema,
  superAdminTotpConfirmSchema,
  superAdminTotpDisableSchema,
  superAdminForgotPasswordSchema,
  superAdminResetPasswordSchema,
  sendOwnSuperAdminEmailOtpSchema,
  changeOwnSuperAdminEmailSchema,
  sendOwnSuperAdminPasswordOtpSchema,
  changeOwnSuperAdminPasswordSchema,
} from '../validators/admin.schema.js';

const router: Router = Router();
router.use(apiRateLimiter);

router.post('/login', loginRateLimiter, validate(superAdminLoginSchema), SuperAdminController.login);
router.post('/otp/send', loginRateLimiter, validate(superAdminOtpSendSchema), SuperAdminController.sendOtp);
router.post('/otp/verify', loginRateLimiter, validate(superAdminOtpVerifySchema), SuperAdminController.verifyOtp);
router.post('/totp/verify', loginRateLimiter, validate(superAdminTotpVerifySchema), SuperAdminController.verifyTotp);
router.post(
  '/totp/challenge',
  loginRateLimiter,
  validate(superAdminTotpChallengeSchema),
  SuperAdminController.verifyTotpChallenge
);
router.post('/forgot-password', loginRateLimiter, validate(superAdminForgotPasswordSchema), SuperAdminController.forgotPassword);
router.post('/reset-password', loginRateLimiter, validate(superAdminResetPasswordSchema), SuperAdminController.resetPassword);

router.post('/totp/setup', authenticateSuperAdmin, SuperAdminController.beginTotpSetup);
router.post(
  '/totp/confirm',
  authenticateSuperAdmin,
  validate(superAdminTotpConfirmSchema),
  SuperAdminController.confirmTotpSetup
);
router.post(
  '/totp/disable',
  authenticateSuperAdmin,
  validate(superAdminTotpDisableSchema),
  SuperAdminController.disableTotp
);
router.post(
  '/email/otp',
  authenticateSuperAdmin,
  validate(sendOwnSuperAdminEmailOtpSchema),
  SuperAdminController.sendOwnEmailOtp
);
router.patch(
  '/email',
  authenticateSuperAdmin,
  validate(changeOwnSuperAdminEmailSchema),
  SuperAdminController.changeOwnEmail
);
router.post(
  '/password/otp',
  authenticateSuperAdmin,
  validate(sendOwnSuperAdminPasswordOtpSchema),
  SuperAdminController.sendOwnPasswordOtp
);
router.patch(
  '/password',
  authenticateSuperAdmin,
  validate(changeOwnSuperAdminPasswordSchema),
  SuperAdminController.changeOwnPassword
);
router.post('/logout', authenticateSuperAdmin, SuperAdminController.logout);
router.get('/me', authenticateSuperAdmin, SuperAdminController.getMe);

export default router;
