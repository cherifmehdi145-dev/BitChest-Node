const nodemailer = require("nodemailer");

function escapeHtml(value) {
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function getTransporter() {
    const requiredSettings = [
        "SMTP_HOST",
        "SMTP_PORT",
        "SMTP_USER",
        "SMTP_PASS",
        "EMAIL_FROM"
    ];

    const missingSettings = requiredSettings.filter(
        (setting) => !process.env[setting]
    );

    if (missingSettings.length > 0) {
        throw new Error(
            `Missing email configuration: ${missingSettings.join(", ")}`
        );
    }

    const port = Number(process.env.SMTP_PORT);

    if (!Number.isInteger(port) || port <= 0) {
        throw new Error("Invalid SMTP_PORT configuration.");
    }

    return nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: port === 465,
        requireTLS: port === 587,
        auth: {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS
        },
        tls: {
            minVersion: "TLSv1.2"
        }
    });
}

const transporter = getTransporter();

const emailFromName = process.env.EMAIL_FROM_NAME || "BitChest";

function getSender() {
    return {
        name: emailFromName,
        address: process.env.EMAIL_FROM
    };
}

async function sendVerificationEmail({
    to,
    firstName,
    verificationCode
}) {
    const safeFirstName = escapeHtml(firstName || "there");

    const text = `
Hello ${firstName || "there"},

Welcome to BitChest!

Your email verification code is:

${verificationCode}

Enter this code in BitChest to verify your email address.

If you did not create a BitChest account, you can ignore this email.
`;

    const html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.6;">
            <h2>Welcome to BitChest!</h2>
            <p>Hello ${safeFirstName},</p>
            <p>Please use the following code to verify your email address:</p>
            <p style="font-size: 28px; font-weight: bold; letter-spacing: 5px;">
                ${escapeHtml(verificationCode)}
            </p>
            <p>Enter this code in BitChest to verify your account.</p>
            <p>If you did not create a BitChest account, you can ignore this email.</p>
        </div>
    `;

    return transporter.sendMail({
        from: getSender(),
        to,
        subject: "Verify your BitChest email address",
        text,
        html
    });
}

async function sendPasswordResetEmail({
    to,
    firstName,
    resetUrl
}) {
    const safeFirstName = escapeHtml(firstName || "there");
    const safeResetUrl = escapeHtml(resetUrl);

    const text = `
Hello ${firstName || "there"},

We received a request to reset your BitChest password.

Use the following link to reset your password:

${resetUrl}

If you did not request a password reset, you can ignore this email.
`;

    const html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.6;">
            <h2>Reset your BitChest password</h2>
            <p>Hello ${safeFirstName},</p>
            <p>We received a request to reset your BitChest password.</p>
            <p>
                <a href="${safeResetUrl}"
                   style="display: inline-block; padding: 12px 20px;
                          background: #38618c; color: white;
                          text-decoration: none; border-radius: 5px;">
                    Reset password
                </a>
            </p>
            <p>If you did not request a password reset, you can ignore this email.</p>
        </div>
    `;

    return transporter.sendMail({
        from: getSender(),
        to,
        subject: "Reset your BitChest password",
        text,
        html
    });
}

async function sendSecurityNotificationEmail({
    to,
    firstName,
    subject,
    message
}) {
    const safeFirstName = escapeHtml(firstName || "there");
    const safeSubject = escapeHtml(subject);
    const safeMessage = escapeHtml(message);

    const text = `
Hello ${firstName || "there"},

${subject}

${message}

If you did not perform this action, please contact BitChest support.
`;

    const html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.6;">
            <h2>BitChest account security</h2>
            <p>Hello ${safeFirstName},</p>
            <h3>${safeSubject}</h3>
            <p>${safeMessage}</p>
            <p>If you did not perform this action, please contact BitChest support.</p>
        </div>
    `;

    return transporter.sendMail({
        from: getSender(),
        to,
        subject: `BitChest security: ${subject}`,
        text,
        html
    });
}

module.exports = {
    sendVerificationEmail,
    sendPasswordResetEmail,
    sendSecurityNotificationEmail
};