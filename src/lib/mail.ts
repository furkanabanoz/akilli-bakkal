
import "server-only";
import { Resend } from "resend";

const resendApiKey = process.env.RESEND_API_KEY;
const resend = resendApiKey ? new Resend(resendApiKey) : null;

function getResend() {
  if (!resend) {
    throw new Error("RESEND_API_KEY must be configured to send email.");
  }
  return resend;
}

function getEmailFrom() {
  const configured = process.env.EMAIL_FROM;
  if (process.env.NODE_ENV === "production" && !configured) {
    throw new Error("EMAIL_FROM must be configured in production.");
  }
  return configured ?? "Akıllı Bakkal <onboarding@resend.dev>";
}

export async function sendPasswordResetEmail(
  email: string,
  resetUrl: string,
) {
  const { error } = await getResend().emails.send({
    from: getEmailFrom(),
    to: email,
    subject: "Akıllı Bakkal - Şifre Sıfırlama",
    html: `
      <div style="font-family:Arial,sans-serif;max-width:500px;margin:auto;padding:30px">
        <h2>Akıllı Bakkal</h2>
        <p>Şifrenizi yenilemek için aşağıdaki butona tıklayın.</p>
        <a href="${resetUrl}"
          style="display:inline-block;background:#047857;color:white;padding:14px 22px;text-decoration:none;border-radius:8px">
          Şifremi Yenile
        </a>
        <p>Bu bağlantı 15 dakika geçerlidir ve tek kullanımlıktır.</p>
        <p>Bu isteği siz yapmadıysanız dikkate almayın.</p>
      </div>
    `,
  });

  if (error) {
    throw new Error("E-posta gönderilemedi.");
  }
}

export async function sendEmailVerificationEmail(
  email: string,
  verificationUrl: string,
) {
  const { error } = await getResend().emails.send({
    from: getEmailFrom(),
    to: email,
    subject: "Akıllı Bakkal - E-posta Doğrulama",
    html: `
      <div style="font-family:Arial,sans-serif;max-width:500px;margin:auto;padding:30px">
        <h2>Akıllı Bakkal</h2>
        <p>Mağaza hesabınızı etkinleştirmek için e-posta adresinizi doğrulayın. Açılan sayfada kayıt sırasında seçtiğiniz parolayı girmeniz gerekir.</p>
        <a href="${verificationUrl}"
          style="display:inline-block;background:#047857;color:white;padding:14px 22px;text-decoration:none;border-radius:8px">
          E-posta adresimi doğrula
        </a>
        <p>Bu bağlantı 24 saat geçerlidir ve tek kullanımlıktır.</p>
        <p>Bu hesabı siz oluşturmadıysanız dikkate almayın.</p>
      </div>
    `,
  });

  if (error) {
    throw new Error("Doğrulama e-postası gönderilemedi.");
  }
}
