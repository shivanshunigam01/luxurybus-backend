import { OAuth2Client } from 'google-auth-library';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';

const client = new OAuth2Client(env.GOOGLE_CLIENT_ID);

export const verifyGoogleIdToken = async (idToken) => {
  if (!env.GOOGLE_CLIENT_ID) throw new ApiError(503, 'Google sign-in is not set up yet');
  try {
    const ticket = await client.verifyIdToken({ idToken, audience: env.GOOGLE_CLIENT_ID });
    return ticket.getPayload();
  } catch (error) {
    logger.warn('google_token_rejected', { message: error?.message || String(error) });
    throw new ApiError(401, 'Google sign-in failed. Please try again.');
  }
};
