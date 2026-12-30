import {
  AuthRepository,
  authRepository,
} from '../repositories/authRepository.ts';
import { BaseService } from './BaseService.ts';
import {
  hashAuthToken,
  generateSecureTokenCode,
} from './auth/shared.ts';
import {
  login,
  registerRestaurant,
  getMe,
  getUserVenues,
  switchVenue,
  logout,
} from './auth/sessionAndRegistration.ts';
import {
  changePassword,
  forgotPassword,
  validateResetToken,
  resetPassword,
  sendVerificationEmail,
  verifyEmail,
} from './auth/passwordAndVerification.ts';
import {
  validateStaffInviteToken,
  activateStaffAccount,
  validateOwnerActivationToken,
  activateOwnerAccount,
} from './auth/accountActivations.ts';
import {
  getSuperAdminActivationStatus,
  validateSuperAdminActivationToken,
  bootstrapFirstSuperAdmin,
  activateSuperAdminByToken,
  setPin,
  pinLogin,
  ensureFirstSuperAdminAtDeploy,
} from './auth/superAdminAndPin.ts';

export { hashAuthToken, generateSecureTokenCode };

export class AuthService extends BaseService<AuthRepository> {
  constructor(repo = authRepository) {
    super(repo);
  }

  login = login;
  registerRestaurant = registerRestaurant;
  getMe = getMe;
  getUserVenues = getUserVenues;
  switchVenue = switchVenue;
  logout = logout;

  changePassword = changePassword;
  forgotPassword = forgotPassword;
  validateResetToken = validateResetToken;
  resetPassword = resetPassword;
  sendVerificationEmail = sendVerificationEmail;
  verifyEmail = verifyEmail;

  validateStaffInviteToken = validateStaffInviteToken;
  activateStaffAccount = activateStaffAccount;
  validateOwnerActivationToken = validateOwnerActivationToken;
  activateOwnerAccount = activateOwnerAccount;

  getSuperAdminActivationStatus = getSuperAdminActivationStatus;
  validateSuperAdminActivationToken = validateSuperAdminActivationToken;
  bootstrapFirstSuperAdmin = bootstrapFirstSuperAdmin;
  activateSuperAdminByToken = activateSuperAdminByToken;
  setPin = setPin;
  pinLogin = pinLogin;
  ensureFirstSuperAdminAtDeploy = ensureFirstSuperAdminAtDeploy;
}

export const authService = new AuthService();
