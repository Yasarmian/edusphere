/**
 * Turns low-level PostgreSQL / Prisma connection errors into a plain-language problem and fix.
 * The text never contains host names, user names or passwords, so it is safe to return from /health.
 */
export interface DbProblem { code: string; problem: string; fix: string }

export function diagnoseDbError(err: unknown): DbProblem | null {
  const msg = `${(err as { code?: string })?.code ?? ''} ${(err as Error)?.message ?? String(err)}`;
  if (/Can't reach database server|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|connect ECONN|Connection terminated|P1001/i.test(msg)) {
    return { code: 'DATABASE_UNREACHABLE', problem: 'PostgreSQL is not running, or DATABASE_URL points to the wrong host or port.', fix: 'Start PostgreSQL (Windows: open "Services", start "postgresql-x64-16"; Linux: sudo systemctl start postgresql), then check the host and port in DATABASE_URL in .env.' };
  }
  if (/password authentication failed|authentication failed|28P01|P1000/i.test(msg)) {
    return { code: 'DATABASE_LOGIN_FAILED', problem: 'PostgreSQL rejected the user name or password in DATABASE_URL.', fix: 'Make the password in DATABASE_URL (.env) match the one used in CREATE ROLE edusphere ... PASSWORD. Special characters must be URL-encoded (@ becomes %40).' };
  }
  if (/database "[^"]*" does not exist|3D000|P1003/i.test(msg)) {
    return { code: 'DATABASE_MISSING', problem: 'The database named in DATABASE_URL does not exist.', fix: 'Create it: CREATE DATABASE edusphere OWNER edusphere; (see docs/DATABASE_SETUP.md).' };
  }
  if (/relation "[^"]*" does not exist|42P01|P2021/i.test(msg)) {
    return { code: 'DATABASE_NOT_MIGRATED', problem: 'The database exists but its tables have not been created.', fix: 'Run: pnpm db:migrate:offline  (then pnpm db:seed for demo data, or pnpm db:bootstrap for a real school).' };
  }
  return null;
}
