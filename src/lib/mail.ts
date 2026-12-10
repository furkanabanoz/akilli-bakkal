
import "server-only";
import { Resend } from "resend";

const resend = new Resend(process.env.RESEND_API_KEY);

export async function sendPasswordResetEmail(
  email: string,
  resetUrl: string,
) {
  const { error } = await resend.emails.send({
    from: "Akıllı Bakkal <onboarding@resend.dev>",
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
    console.error("E-posta gönderim hatası:", error);
    throw new Error("E-posta gönderilemedi.");
  }
}
