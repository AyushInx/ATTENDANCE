/**
 * Global configuration constants.
 * The backend API URL is centralized here and defaults to the deployed production Vercel backend.
 */

export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL || 'https://server-one-xi-21.vercel.app';
