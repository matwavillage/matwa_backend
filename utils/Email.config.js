import nodemailer from "nodemailer";
import dotenv from "dotenv";

dotenv.config();

const getMailConfig = () => ({
  emailUser: (process.env.EMAIL_USER || "").trim(),
  emailPass: (process.env.EMAIL_PASS || "").replace(/\s+/g, "").trim(),
  appName: process.env.APP_NAME || "Dhameliya Parivar",
});

const createTransporter = () => {
  const { emailUser, emailPass } = getMailConfig();
  return nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: emailUser,
      pass: emailPass,
    },
  });
};

const getOtpEmailTemplate = ({ otp, type = "forgot_password", name = "" }) => {
  const { appName } = getMailConfig();
  const isRegister = type === "register";
  const title = isRegister ? "Verify your email address" : "Reset your password";
  const greeting = name ? `Hello ${name},` : "Hello,";
  const actionText = isRegister
    ? "Thank you for creating an account with us! To complete your registration and verify your email, please use the verification code below:"
    : "We received a request to reset the password for your account. Please use the verification code below to proceed:";

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${title}</title>
  </head>
  <body style="margin: 0; padding: 0; background-color: #f3f4f6; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f3f4f6; padding: 40px 10px;">
      <tr>
        <td align="center">
          <table border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 520px; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 20px rgba(0, 0, 0, 0.06);">
            <tr>
              <td style="background: linear-gradient(135deg, #1f4e5b 0%, #0d2830 100%); padding: 32px 24px; text-align: center;">
                <h1 style="color: #ffffff; margin: 0; font-size: 24px; font-weight: 700; letter-spacing: 0.5px;">${appName}</h1>
              </td>
            </tr>
            <tr>
              <td style="padding: 32px 28px;">
                <h2 style="color: #1e293b; margin: 0 0 16px; font-size: 20px; font-weight: 700;">${title}</h2>
                <p style="color: #475569; font-size: 15px; line-height: 1.6; margin: 0 0 12px;">${greeting}</p>
                <p style="color: #475569; font-size: 15px; line-height: 1.6; margin: 0 0 24px;">
                  ${actionText}
                </p>
                <div style="background-color: #f8fafc; border: 2px dashed #1f4e5b; border-radius: 12px; padding: 20px; text-align: center; margin: 24px 0;">
                  <span style="font-size: 13px; font-weight: 600; color: #64748b; text-transform: uppercase; letter-spacing: 1px; display: block; margin-bottom: 8px;">Your Verification Code</span>
                  <span style="font-family: 'Courier New', Courier, monospace; font-size: 34px; font-weight: 800; color: #1f4e5b; letter-spacing: 10px; display: inline-block;">${otp}</span>
                </div>
                <p style="color: #64748b; font-size: 13px; line-height: 1.5; margin: 16px 0 0;">
                  <strong>Note:</strong> This verification code is valid for <strong>10 minutes</strong>. Do not share this code with anyone.
                </p>
                <p style="color: #94a3b8; font-size: 13px; line-height: 1.5; margin: 12px 0 0;">
                  If you didn't request this code, you can safely ignore this email.
                </p>
              </td>
            </tr>
            <tr>
              <td style="background-color: #f8fafc; padding: 20px 24px; text-align: center; border-top: 1px solid #e2e8f0;">
                <p style="color: #94a3b8; font-size: 12px; margin: 0;">
                  &copy; ${new Date().getFullYear()} ${appName}. All rights reserved.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
  </html>
  `;
};

export const sendOtpEmail = async ({ to, otp, type = "forgot_password", name = "" }) => {
  const { emailUser, emailPass, appName } = getMailConfig();
  if (!emailUser || !emailPass) {
    throw new Error("EMAIL_USER and EMAIL_PASS must be configured in .env to send emails.");
  }

  const isRegister = type === "register";
  const subject = isRegister
    ? `${otp} is your ${appName} email verification code`
    : `${otp} is your ${appName} password reset code`;

  const html = getOtpEmailTemplate({ otp, type, name });
  const transporter = createTransporter();

  return transporter.sendMail({
    from: `"${appName}" <${emailUser}>`,
    to,
    subject,
    html,
  });
};
