const nodemailer = require('nodemailer');

let transporter = null;
let configured = false;

function getTransporter() {
  if (transporter) return transporter;

  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;

  if (SMTP_HOST && SMTP_PORT && SMTP_USER && SMTP_PASS) {
    transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: Number(SMTP_PORT),
      secure: Number(SMTP_PORT) === 465,
      auth: { user: SMTP_USER, pass: SMTP_PASS },
    });
    configured = true;
  }
  return transporter;
}

/**
 * Sends an email if SMTP is configured via .env.
 * If not configured, logs the "would-be" email to the console instead of
 * throwing, so the app remains fully functional in dev/demo without real
 * mail credentials (any free-tier SMTP such as Gmail App Password,
 * Mailtrap, or Ethereal works here).
 */
async function sendEmail({ to, subject, text, html }) {
  const t = getTransporter();

  if (!t) {
    console.log('--- [EMAIL NOT SENT: SMTP not configured in .env] ---');
    console.log(`To: ${to}\nSubject: ${subject}\n${text}`);
    console.log('-------------------------------------------------------');
    return { simulated: true };
  }

  try {
    const info = await t.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to,
      subject,
      text,
      html,
    });
    return { simulated: false, messageId: info.messageId };
  } catch (err) {
    console.error('Failed to send email:', err.message);
    return { simulated: true, error: err.message };
  }
}

module.exports = { sendEmail };
