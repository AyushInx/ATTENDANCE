import nodemailer from 'nodemailer';

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp.gmail.com',
  port: parseInt(process.env.SMTP_PORT || '587', 10),
  secure: false,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

function buildOtpEmailHtml(name: string, otp: string): string {
  return `
    <div style="font-family: 'Nunito', sans-serif; max-width: 480px; margin: 0 auto; padding: 32px; background: #FBF8FF; border-radius: 22px;">
      <h2 style="font-family: 'Playfair Display', serif; color: #2E2540; margin-bottom: 8px;">
        hi ${name},
      </h2>
      <p style="color: #7C7191; font-size: 15px; line-height: 1.6;">
        here's your password reset code. it expires in 10 minutes.
      </p>
      <div style="background: #FFFFFF; border: 1px solid #EADFF8; border-radius: 16px; padding: 24px; text-align: center; margin: 24px 0;">
        <span style="font-family: 'Playfair Display', serif; font-size: 36px; letter-spacing: 8px; color: #8B67D6; font-weight: 600;">
          ${otp}
        </span>
      </div>
      <p style="color: #7C7191; font-size: 13px;">
        if you didn't request this, you can safely ignore this email.
      </p>
    </div>
  `;
}

/**
 * Send OTP email for password reset via Resend (if configured) or Nodemailer SMTP.
 */
export async function sendOtpEmail(
  email: string,
  name: string,
  otp: string
): Promise<void> {
  const from = process.env.EMAIL_FROM || 'Attendance App <noreply@attendance.app>';
  const subject = 'Your password reset code';
  const html = buildOtpEmailHtml(name, otp);

  try {
    if (process.env.RESEND_API_KEY) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from, to: [email], subject, html }),
      });
      if (!res.ok) {
        const body = await res.text();
        console.error('Resend OTP email failed:', res.status, body);
      }
      return;
    }

    await transporter.sendMail({ from, to: email, subject, html });
  } catch (error) {
    console.error('Failed to send OTP email:', error);
    // Don't throw - we don't want to reveal email sending failures to the client
  }
}
