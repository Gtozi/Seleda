/**
 * Payment secret encryption utility
 * Encrypts/decrypts payment gateway secrets for secure storage in admin_payment_gateways.secret_ref
 * Uses AUTH_SECRET as the master encryption key
 */

import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const SALT_LENGTH = 64;
const TAG_LENGTH = 16;
const TAG_POSITION = SALT_LENGTH + IV_LENGTH;
const ENCRYPTED_POSITION = TAG_POSITION + TAG_LENGTH;

function getEncryptionKey(): Buffer {
  const key = process.env.AUTH_SECRET || 'default-secret-key-change-in-production';
  return crypto.createHash('sha256').update(key).digest();
}

export function encryptPaymentSecret(text: string): string {
  const iv = crypto.randomBytes(IV_LENGTH);
  const salt = crypto.randomBytes(SALT_LENGTH);
  const key = getEncryptionKey();

  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return Buffer.concat([salt, iv, tag, encrypted]).toString('base64');
}

export function decryptPaymentSecret(encryptedText: string): string {
  const buffer = Buffer.from(encryptedText, 'base64');
  const salt = buffer.subarray(0, SALT_LENGTH);
  const iv = buffer.subarray(SALT_LENGTH, TAG_POSITION);
  const tag = buffer.subarray(TAG_POSITION, ENCRYPTED_POSITION);
  const encrypted = buffer.subarray(ENCRYPTED_POSITION);

  const key = getEncryptionKey();

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);

  return decipher.update(encrypted) + decipher.final('utf8');
}

export function isEncrypted(text: string): boolean {
  try {
    const buffer = Buffer.from(text, 'base64');
    // If it's a valid encrypted format, it should be larger than SALT + IV + TAG + some data
    return buffer.length > SALT_LENGTH + IV_LENGTH + TAG_LENGTH;
  } catch {
    return false;
  }
}

export function resolvePaymentSecret(secretRef: string): string {
  if (!secretRef) return '';

  // If it's an environment variable name, resolve from env
  if (process.env[secretRef]) {
    return process.env[secretRef]!;
  }

  // If it looks like an encrypted value, decrypt it
  if (isEncrypted(secretRef)) {
    try {
      return decryptPaymentSecret(secretRef);
    } catch {
      // Decryption failed, treat as plain text
      return secretRef;
    }
  }

  // Plain text secret
  return secretRef;
}
