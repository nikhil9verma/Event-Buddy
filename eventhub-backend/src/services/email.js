import nodemailer from 'nodemailer';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Sends email through Gmail SMTP (MAIL_USERNAME / MAIL_PASSWORD).
 * Without those settings it only logs, so local development works without email.
 * OTP codes are never logged in production.
 */
export function createEmailService(config, log = console) {
  const configured = Boolean(config.mail.username && config.mail.password);
  const transport = configured
    ? nodemailer.createTransport({
        host: 'smtp.gmail.com',
        port: 587,
        secure: false,
        requireTLS: true,
        auth: { user: config.mail.username, pass: config.mail.password },
      })
    : null;
  const isProduction = config.nodeEnv === 'production';

  async function send(to, subject, html, devLogLine) {
    if (!transport) {
      log.warn(`[email disabled] To: ${to} | ${subject}${!isProduction && devLogLine ? ` | ${devLogLine}` : ''}`);
      return;
    }
    await transport.sendMail({ from: config.mail.from, to, subject, html });
    log.info(`Email sent to ${to}: ${subject}`);
  }

  return {
    configured,

    sendRegistrationOtp(to, code) {
      return send(
        to,
        'Verify your Event Buddy account',
        `<h2>Welcome to Event Buddy!</h2>
         <p>Your verification code is: <b style="font-size:20px;color:#d4af37;">${code}</b></p>
         <p>This code will expire in 15 minutes.</p>`,
        `OTP ${code}`,
      );
    },

    sendPasswordResetOtp(to, code) {
      return send(
        to,
        'Password reset request',
        `<h2>Password reset</h2>
         <p>Your code to reset your password is: <b style="font-size:20px;color:#d4af37;">${code}</b></p>
         <p>This code will expire in 10 minutes. If you did not request this, please ignore this email.</p>`,
        `OTP ${code}`,
      );
    },

    sendEmailChangeOtp(to, code) {
      return send(
        to,
        'Confirm your new email address',
        `<h2>Confirm your new email</h2>
         <p>Your verification code is: <b style="font-size:20px;color:#d4af37;">${code}</b></p>
         <p>This code will expire in 15 minutes.</p>`,
        `OTP ${code}`,
      );
    },

    sendEventCreated(host, event) {
      return send(
        host.email,
        `Event created: ${event.title}`,
        `<h2>Congratulations ${escapeHtml(host.name)}!</h2>
         <p>Your event <b>${escapeHtml(event.title)}</b> has been successfully published.</p>`,
      );
    },
  };
}
