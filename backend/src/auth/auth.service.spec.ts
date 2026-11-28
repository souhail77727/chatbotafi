import { UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { hashPassword, verifyPassword } from './password';

describe('password hashing', () => {
  it('verifies the right password only', () => {
    const stored = hashPassword('correct horse battery');
    expect(verifyPassword('correct horse battery', stored)).toBe(true);
    expect(verifyPassword('wrong password!', stored)).toBe(false);
  });
});

describe('AuthService tokens', () => {
  const user = {
    id: 1,
    email: 'a@afi.test',
    name: 'A',
    role: 'ADMIN',
    active: true,
    passwordHash: hashPassword('0123456789'),
  };
  const db: any = { user: { findUnique: jest.fn().mockResolvedValue(user) } };
  const config: any = { get: () => 'x'.repeat(64) };
  const service = new AuthService(db, config);

  it('logs in and verifies the issued token', async () => {
    const { token } = await service.login('A@afi.test', '0123456789');
    await expect(service.verifyToken(token)).resolves.toMatchObject({
      id: 1,
      role: 'ADMIN',
    });
  });

  it('rejects a tampered token', async () => {
    const { token } = await service.login('a@afi.test', '0123456789');
    const [payload, sig] = token.split('.');
    const forged = Buffer.from(
      JSON.stringify({ sub: 1, role: 'ADMIN', exp: 9999999999 }),
    ).toString('base64url');
    await expect(
      service.verifyToken(`${forged}.${sig}`),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(payload).not.toEqual(forged);
  });

  it('rejects a wrong password', async () => {
    await expect(
      service.login('a@afi.test', 'bad-password'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
