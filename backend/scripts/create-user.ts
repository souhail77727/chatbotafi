/**
 * Create (or reset) an AFI user from the command line.
 *
 *   npm run user:create -- <email> "<name>" <ADMIN|AGENT>
 *
 * The password is read from the AFI_USER_PASSWORD environment variable so it
 * never appears in the shell history or in the process list.
 */
// Same precedence as the API: .env.local overrides .env. Must run before
// @prisma/client is imported, because Prisma loads .env on import.
import '../src/load-env';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/auth/password';

async function main() {

  const [email, name, roleArg] = process.argv.slice(2);
  const password = process.env.AFI_USER_PASSWORD;
  if (!email || !name || !password) {
    console.error(
      'Usage: AFI_USER_PASSWORD=... npm run user:create -- <email> "<name>" <ADMIN|AGENT>',
    );
    process.exit(1);
  }
  if (password.length < 10) {
    console.error('The password must contain at least 10 characters.');
    process.exit(1);
  }
  const role = roleArg?.toUpperCase() === 'ADMIN' ? 'ADMIN' : 'AGENT';

  const prisma = new PrismaClient();
  const user = await prisma.user.upsert({
    where: { email: email.toLowerCase() },
    update: { name, role, passwordHash: hashPassword(password), active: true },
    create: {
      email: email.toLowerCase(),
      name,
      role,
      passwordHash: hashPassword(password),
    },
  });
  console.log(`User ready: ${user.email} (${user.role})`);
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
