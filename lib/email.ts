export type EmailProvider = 'smtp' | 'sendgrid' | 'none';

function provider(): EmailProvider {
  const p = (process.env.EMAIL_PROVIDER ?? 'none').toLowerCase();
  if (p === 'smtp' || p === 'sendgrid') return p;
  return 'none';
}

function fromAddress(): string {
  return process.env.FROM_EMAIL ?? 'noreply@jtcollective.com';
}

async function sendViaSmtp(to: string, subject: string, htmlBody: string): Promise<void> {
  const { default: nodemailer } = await import('nodemailer');
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: Number(process.env.SMTP_PORT ?? 587) === 465,
    auth:
      process.env.SMTP_USER && process.env.SMTP_PASS
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        : undefined,
  });
  await transporter.sendMail({
    from: fromAddress(),
    to,
    subject,
    html: htmlBody,
  });
}

async function sendViaSendgrid(to: string, subject: string, htmlBody: string): Promise<void> {
  const apiKey = process.env.SENDGRID_API_KEY;
  if (!apiKey) throw new Error('SENDGRID_API_KEY is not set');
  const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: to }] }],
      from: { email: fromAddress() },
      subject,
      content: [{ type: 'text/html', value: htmlBody }],
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`SendGrid error: ${res.status} ${text}`);
  }
}

export async function sendEmail(to: string, subject: string, htmlBody: string): Promise<void> {
  const p = provider();
  if (p === 'none') {
    console.log('[email:none] would send email');
    console.log(`  to:      ${to}`);
    console.log(`  subject: ${subject}`);
    console.log(`  body:    ${htmlBody.replace(/\s+/g, ' ').slice(0, 200)}…`);
    return;
  }
  if (p === 'smtp') return sendViaSmtp(to, subject, htmlBody);
  if (p === 'sendgrid') return sendViaSendgrid(to, subject, htmlBody);
}

export function inviteEmailHtml(name: string, acceptUrl: string): string {
  return `
    <div style="font-family: Helvetica, Arial, sans-serif; color: #0f172a; max-width: 520px;">
      <h2 style="margin: 0 0 12px;">Welcome to JT Collective CRM</h2>
      <p>Hi ${name},</p>
      <p>You've been invited to join the JT Collective operations platform. Click the button below to set your password and finish setting up your account.</p>
      <p style="margin: 24px 0;">
        <a href="${acceptUrl}"
           style="display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;
                  padding:10px 16px;border-radius:6px;font-weight:600;">
          Accept invitation
        </a>
      </p>
      <p style="font-size: 12px; color: #64748b;">This link expires in 48 hours.</p>
    </div>
  `;
}
