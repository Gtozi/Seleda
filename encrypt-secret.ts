#!/usr/bin/env node
/**
 * Encrypt a payment secret for secure storage in admin_payment_gateways.secret_ref
 * Usage: node encrypt-secret.ts <secret>
 * Or:    npx tsx encrypt-secret.ts <secret>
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

function encryptPaymentSecret(text: string): string {
  const iv = crypto.randomBytes(IV_LENGTH);
  const salt = crypto.randomBytes(SALT_LENGTH);
  const key = getEncryptionKey();

  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return Buffer.concat([salt, iv, tag, encrypted]).toString('base64');
}

const secret = process.argv[2];
if (!secret) {
  console.error('Usage: node encrypt-secret.ts <secret>');
  console.error('Example: node encrypt-secret.ts CHASECK_xxx');
  process.exit(1);
}

const encrypted = encryptPaymentSecret(secret);
console.log('Encrypted secret:', encrypted);
console.log('\nCopy this value to admin_payment_gateways.secret_ref in your database');
