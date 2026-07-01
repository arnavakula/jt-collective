import { config as loadEnv } from 'dotenv';
import { getPool } from './db';
import { hashPassword } from './auth';

loadEnv({ path: '.env.local' });

const TEMP_PASSWORD = 'ChangeMe123!';

const ADMIN_USERS = [
  { email: 'jt@jtcollective.com', firstName: 'JT', lastName: 'Lallak' },
  { email: 'turner@jtcollective.com', firstName: 'Turner', lastName: 'Sambrook' },
];

const LETTER_TEMPLATES = [
  {
    name: 'First Notice',
    type: 'first_notice',
    cadence_day: 0,
    subject: 'Important notice regarding unclaimed property',
    body_html:
      '<p>Dear {Recipient Name},</p><p>Lorem ipsum dolor sit amet, consectetur adipiscing elit. Placeholder first-notice body — edit in the Templates UI before sending. This concerns property reported under the name {Owner Name}.</p>',
  },
  {
    name: 'Second Notice',
    type: 'second_notice',
    cadence_day: 14,
    subject: 'Second notice regarding unclaimed property',
    body_html:
      '<p>Dear {Recipient Name},</p><p>Lorem ipsum dolor sit amet — placeholder second-notice body. This concerns property reported under the name {Owner Name}.</p>',
  },
  {
    name: 'Final Notice',
    type: 'final_notice',
    cadence_day: 28,
    subject: 'Final notice regarding unclaimed property',
    body_html:
      '<p>Dear {Recipient Name},</p><p>Lorem ipsum dolor sit amet — placeholder final-notice body. This concerns property reported under the name {Owner Name}.</p>',
  },
];

async function main() {
  const pool = getPool();
  const passwordHash = await hashPassword(TEMP_PASSWORD);

  for (const user of ADMIN_USERS) {
    const { rows } = await pool.query('SELECT id FROM users WHERE email = $1', [user.email]);
    if (rows.length > 0) {
      console.log(`[seed] user exists, skipping: ${user.email}`);
      continue;
    }
    await pool.query(
      `INSERT INTO users (email, password_hash, first_name, last_name, role, status, must_change_password)
       VALUES ($1, $2, $3, $4, 'admin', 'active', TRUE)`,
      [user.email, passwordHash, user.firstName, user.lastName]
    );
    console.log(`[seed] inserted admin: ${user.email}`);
  }

  for (const tpl of LETTER_TEMPLATES) {
    const { rows } = await pool.query('SELECT id FROM letter_templates WHERE type = $1', [tpl.type]);
    if (rows.length > 0) {
      console.log(`[seed] template exists, skipping: ${tpl.type}`);
      continue;
    }
    await pool.query(
      `INSERT INTO letter_templates (name, type, subject, body_html, cadence_day, is_active)
       VALUES ($1, $2, $3, $4, $5, TRUE)`,
      [tpl.name, tpl.type, tpl.subject, tpl.body_html, tpl.cadence_day]
    );
    console.log(`[seed] inserted template: ${tpl.type}`);
  }

  await pool.end();
  console.warn(
    `\n[seed] WARNING: admin users were created with temp password "${TEMP_PASSWORD}". ` +
      'They must change it on first login.'
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
