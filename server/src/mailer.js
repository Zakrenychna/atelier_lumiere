import nodemailer from "nodemailer";
let transporter;
function getTransport() {
  if (!process.env.SMTP_HOST || !process.env.MAIL_FROM) return null;
  if (!transporter)
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
        : undefined,
    });
  return transporter;
}
export async function sendMail({ to, subject, text }) {
  const service = getTransport();
  if (!service) throw new Error("Email service is not configured");
  return service.sendMail({ from: process.env.MAIL_FROM, to, subject, text });
}
