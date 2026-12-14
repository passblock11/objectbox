// Emergency admin tools, run on the server:  docker compose exec backend node dist/cli.js reset-2fa <user>
import { get, run, type UserRow } from './db.js';
import { hashPassword } from './crypto.js';

const [cmd, name, pw] = process.argv.slice(2);
const u = name ? get<UserRow>('SELECT * FROM users WHERE username=?', name.toLowerCase()) : undefined;
if (!cmd || !u) { console.error('usage: cli <reset-2fa|reset-password> <username> [newPassword]'); process.exit(1); }
if (cmd === 'reset-2fa') { run('UPDATE users SET totp_enabled=0, totp_secret=NULL WHERE id=?', u.id); console.log('2FA disabled for', u.username); }
else if (cmd === 'reset-password') {
  if (!pw || pw.length < 12) { console.error('password must be ≥12 chars'); process.exit(1); }
  run('UPDATE users SET pass_hash=?, failed_logins=0, locked_until=0 WHERE id=?', await hashPassword(pw), u.id);
  run('DELETE FROM sessions WHERE user_id=?', u.id);
  console.log('password reset for', u.username);
} else { console.error('unknown command'); process.exit(1); }
