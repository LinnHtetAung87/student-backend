// Kept for the existing /api/setting/change-password route; the logic lives
// in authController so /api/auth/change-password shares the same code.
import { changePassword } from './authController.js';

export { changePassword };
