import nodemailer from 'nodemailer';

type Env = Record<string, string | undefined>;

export function createMailer(env: Env) {
  const host = env.SMTP_HOST;
  const transport = host
    ? nodemailer.createTransport({
        host,
        port: Number(env.SMTP_PORT || 587),
        secure: Number(env.SMTP_PORT) === 465,
        auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
      })
    : null;
  return {
    async sendOtp(email: string, otp: string): Promise<void> {
      if (!transport) {
        console.log(`[mailer] SMTP not configured. OTP for ${email}: ${otp}`);
        return;
      }
      await transport.sendMail({
        from: env.MAIL_FROM || env.SMTP_USER,
        to: email,
        subject: 'รหัสยืนยันการสมัคร TaskFlow',
        text: `รหัสยืนยันของคุณคือ ${otp}\nรหัสนี้หมดอายุใน 10 นาที`,
      });
    },
  };
}
