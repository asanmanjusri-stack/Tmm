import nodemailer from 'nodemailer';

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
}

export function getSmtpConfig(): SmtpConfig | null {
  const host = (process.env.SMTP_HOST || '').trim();
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  const rawPort = Number(process.env.SMTP_PORT || 465);
  const port = Number.isFinite(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 465;

  if (!host || !user || !pass) {
    return null;
  }

  const secureEnv = (process.env.SMTP_SECURE || '').trim().toLowerCase();
  const secure =
    secureEnv === 'true' || secureEnv === '1'
      ? true
      : secureEnv === 'false' || secureEnv === '0'
        ? false
        : port === 465;

  const from = (process.env.SMTP_FROM || '').trim() || `EVIDENCE GUARD <${user}>`;

  return { host, port, secure, user, pass, from };
}

export function isEmailServiceConfigured(): boolean {
  return getSmtpConfig() !== null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendPasswordResetEmail(input: {
  to: string;
  recipientName: string;
  resetUrl: string;
  expiresMinutes: number;
  accountRole: 'investigator' | 'admin';
}): Promise<void> {
  const config = getSmtpConfig();
  if (!config) {
    const err = new Error('EMAIL_SERVICE_NOT_CONFIGURED');
    throw err;
  }

  const parsedUrl = new URL(input.resetUrl);
  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    throw new Error('Invalid password reset link protocol');
  }

  const safeName = escapeHtml(input.recipientName || 'Investigator');
  const safeUrl = escapeHtml(parsedUrl.toString());
  const roleLabel = input.accountRole === 'admin' ? 'Administrator' : 'Investigator';
  const expiresMins = Math.max(5, Math.round(input.expiresMinutes));

  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: {
      user: config.user,
      pass: config.pass,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    ...(config.host === '127.0.0.1' || config.host === 'localhost'
      ? { tls: { rejectUnauthorized: false } }
      : {}),
  });

  const subject = 'EVIDENCE GUARD — Reset Your Password';

  const text = [
    `Hello ${input.recipientName || 'Investigator'},`,
    '',
    `A password reset was requested for your EVIDENCE GUARD (${roleLabel}) account.`,
    '',
    'Open the secure single-use link below to set a new password:',
    parsedUrl.toString(),
    '',
    `This link expires in ${expiresMins} minutes and can only be used once.`,
    'If you did not request this password reset, you can safely ignore this email—your existing password remains unchanged.',
    '',
    '— EVIDENCE GUARD | Team TMM',
    'Zaroorat Se Zidd Tak.',
  ].join('\n');

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${subject}</title>
  </head>
  <body style="margin:0;padding:24px;background-color:#080B09;font-family:Arial,Helvetica,sans-serif;color:#E6EDE8;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background-color:#0F1411;border:1px solid #1E2821;border-radius:10px;overflow:hidden;">
      <tr>
        <td style="padding:24px 28px;border-bottom:2px solid #22E574;background-color:#0B0F0C;">
          <div style="font-size:18px;font-weight:700;letter-spacing:0.4px;color:#F4FAF6;">EVIDENCE GUARD</div>
          <div style="margin-top:4px;font-size:12px;color:#22E574;">Digital Evidence Authenticity Verification Framework · Team TMM</div>
        </td>
      </tr>
      <tr>
        <td style="padding:28px;">
          <h1 style="margin:0 0 12px 0;font-size:20px;font-weight:700;color:#F4FAF6;">Reset Your ${roleLabel} Password</h1>
          <p style="margin:0 0 16px 0;font-size:14px;line-height:1.6;color:#C7D6CC;">
            Hello ${safeName}, we received a request to reset the password for your EVIDENCE GUARD account.
          </p>
          <p style="margin:0 0 24px 0;font-size:14px;line-height:1.6;color:#C7D6CC;">
            Use the secure, single-use button below to choose a new password. This link expires in <strong>${expiresMins} minutes</strong>.
          </p>
          <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 24px 0;">
            <tr>
              <td style="border-radius:6px;background-color:#22E574;">
                <a href="${safeUrl}" style="display:inline-block;padding:12px 24px;font-size:14px;font-weight:700;color:#050A07;text-decoration:none;border-radius:6px;">
                  Reset Password
                </a>
              </td>
            </tr>
          </table>
          <p style="margin:0 0 8px 0;font-size:12px;color:#8A9B90;">
            If the button does not open, copy and paste this link into your browser:
          </p>
          <p style="margin:0 0 22px 0;font-size:12px;line-height:1.5;word-break:break-all;font-family:monospace;color:#22E574;background-color:#080B09;border:1px solid #1E2821;border-radius:6px;padding:10px 12px;">
            <a href="${safeUrl}" style="color:#22E574;text-decoration:none;">${safeUrl}</a>
          </p>
          <p style="margin:0;font-size:12px;line-height:1.6;color:#8A9B90;">
            If you did not request a password reset, you can safely ignore this message. Your account password and existing sessions will remain unchanged.
          </p>
        </td>
      </tr>
      <tr>
        <td style="padding:16px 28px;border-top:1px solid #1E2821;background-color:#0B0F0C;font-size:11px;color:#5B6B60;">
          EVIDENCE GUARD · Team TMM · Zaroorat Se Zidd Tak.
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const info = await transporter.sendMail({
    from: config.from,
    to: input.to,
    subject,
    text,
    html,
  });

  if (!info.accepted || info.accepted.length === 0) {
    throw new Error('SMTP server did not accept the recipient address.');
  }
}
