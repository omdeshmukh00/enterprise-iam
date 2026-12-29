import { Router } from 'express';
import { AuthController } from '../controllers/auth.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';
import { apiRateLimiter, loginRateLimiter, oauthRateLimiter } from '../middleware/rateLimiter.js';
import {
  registerSchema,
  loginSchema,
  verifyEmailSchema,
  resendVerificationSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  sendOtpSchema,
  verifyOtpSchema,
  verifyTotpSchema,
  totpChallengeSchema,
  confirmTotpSignupSchema,
  confirmTotpSetupSchema,
  disableTotpSchema,
  regenerateRecoveryCodesSchema,
  googleMockAuthSchema,
} from '../validators/auth.schema.js';

const router: Router = Router();
router.use(apiRateLimiter);

router.post('/register', oauthRateLimiter, validate(registerSchema), AuthController.register);
router.post('/login', loginRateLimiter, validate(loginSchema), AuthController.login);
router.post('/logout', authenticate, AuthController.logout);
router.post('/logout-all', authenticate, AuthController.logoutAll);
router.get('/me', authenticate, AuthController.getMe);

// One-Time Passcode (OTP) Login
router.post('/otp/send', loginRateLimiter, validate(sendOtpSchema), AuthController.sendOtp);
router.post('/otp/verify', loginRateLimiter, validate(verifyOtpSchema), AuthController.verifyOtp);

// Time-Based One-Time Password (TOTP) Login, Enrollment & Recovery Codes
router.post('/totp/verify', loginRateLimiter, validate(verifyTotpSchema), AuthController.verifyTotp);
router.post('/totp/challenge', loginRateLimiter, validate(totpChallengeSchema), AuthController.verifyTotpChallenge);
router.post('/totp/confirm-signup', loginRateLimiter, validate(confirmTotpSignupSchema), AuthController.confirmSignupTotp);
router.post('/totp/setup', authenticate, AuthController.beginTotpSetup);
router.post('/totp/confirm', authenticate, validate(confirmTotpSetupSchema), AuthController.confirmTotpSetup);
router.post('/totp/disable', authenticate, validate(disableTotpSchema), AuthController.disableTotp);
router.post(
  '/totp/recovery-codes',
  authenticate,
  validate(regenerateRecoveryCodesSchema),
  AuthController.regenerateRecoveryCodes
);

// Google Upstream OAuth Provider
router.get('/google', oauthRateLimiter, AuthController.startGoogleOAuth);
router.get('/google/callback', oauthRateLimiter, AuthController.googleOAuthCallback);
router.post('/google/mock', oauthRateLimiter, validate(googleMockAuthSchema), AuthController.googleMockAuth);

router.post('/verify-email', loginRateLimiter, validate(verifyEmailSchema), AuthController.verifyEmail);
router.post('/resend-verification', oauthRateLimiter, validate(resendVerificationSchema), AuthController.resendVerification);

router.post('/forgot-password', loginRateLimiter, validate(forgotPasswordSchema), AuthController.forgotPassword);
router.post('/reset-password', loginRateLimiter, validate(resetPasswordSchema), AuthController.resetPassword);

export default router;
