/**
 * Sends the password reset email using whichever mail service is configured:
 *  - Resend:  RESEND_API_KEY + MAIL_FROM
 *  - SMTP:    SMTP_HOST + SMTP_PORT + SMTP_USER + SMTP_PASS + MAIL_FROM
 * If neither is configured, throws so the caller can log it; the API still
 * returns the generic response and never exposes the reset token.
 */
export const isMailConfigured = () =>
    Boolean(process.env.RESEND_API_KEY || (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS));

export const sendPasswordResetEmail = async ({ to, resetUrl }) => {
    const from = process.env.MAIL_FROM || 'Student Management System <onboarding@resend.dev>';
    const subject = 'Reset your password';
    const text = `We received a request to reset your password.\n\nOpen this link within 60 minutes to choose a new password:\n${resetUrl}\n\nIf you did not request this, you can ignore this email.`;
    const html = `<p>We received a request to reset your password.</p><p><a href="${resetUrl}">Click here to choose a new password</a> (link valid for 60 minutes).</p><p>If you did not request this, you can ignore this email.</p>`;

    if (process.env.RESEND_API_KEY) {
        const response = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ from, to: [to], subject, text, html }),
        });
        if (!response.ok) {
            throw new Error(`Resend API error: ${response.status}`);
        }
        return;
    }

    if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
        const nodemailer = (await import('nodemailer')).default;
        const transporter = nodemailer.createTransport({
            host: process.env.SMTP_HOST,
            port: Number(process.env.SMTP_PORT || 587),
            secure: Number(process.env.SMTP_PORT || 587) === 465,
            auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
        });
        await transporter.sendMail({ from, to, subject, text, html });
        return;
    }

    throw new Error('No mail service configured (set RESEND_API_KEY or SMTP_HOST/SMTP_USER/SMTP_PASS, plus MAIL_FROM)');
};
