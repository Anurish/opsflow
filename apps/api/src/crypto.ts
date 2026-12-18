import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

export const secret = () => randomBytes(32).toString('base64url');
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');

function derive(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashPassword(password: string) {
  const salt = secret();
  return salt + ':' + (await derive(password, salt)).toString('hex');
}

export async function matchesPassword(password: string, stored: string | null) {
  const [salt, hash] = (stored ?? 'unavailable:' + '0'.repeat(128)).split(':');
  const same = timingSafeEqual(await derive(password, salt), Buffer.from(hash, 'hex'));
  return Boolean(stored) && same;
}
