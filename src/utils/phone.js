import { ApiError } from './ApiError.js';

/** "073800 27102", "+91 73800-27102" and "7380027102" all become 917380027102. Empty clears the number. */
export const normalizeWhatsapp = (value) => {
  const text = String(value ?? '').trim();
  if (!text) return '';
  const digits = text.replace(/\D/g, '').replace(/^0+/, '');
  const full = digits.length === 10 ? `91${digits}` : digits;
  if (!/^\d{11,15}$/.test(full) || /[a-z]/i.test(text)) throw new ApiError(400, 'Please enter a valid WhatsApp number, for example +91 73800 27102');
  return full;
};
