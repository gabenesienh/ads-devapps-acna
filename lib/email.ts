// Envio de e-mails com Nodemailer.
// Configure no .env: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS e EMAIL_REMETENTE.
// Sem essas variáveis o site funciona em "modo de teste": o link aparece no
// terminal e na própria tela, em vez de ser enviado.
import nodemailer from 'nodemailer';
import { escaparHtml } from '@/lib/helpers';

export const emailConfigurado = !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

const transporte = emailConfigurado
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    })
  : null;

// Endereço público do site (usado nos links dos e-mails)
export function urlBase(req): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '');
  return `${req.protocol}://${req.get('host')}`;
}

// Modelo de e-mail com cara de fórum antigo
function modelo(appNome: string, titulo: string, paragrafo: string, botao: { texto: string; url: string }) {
  return `
  <div style="background:#e1e4e9;padding:24px;font-family:Verdana,Geneva,sans-serif;font-size:13px">
    <table width="100%" style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #a5cae4;border-collapse:collapse">
      <tr><td style="background:#3b5998;color:#fff;padding:12px 16px;font-size:16px;font-weight:bold">${escaparHtml(appNome)}</td></tr>
      <tr><td style="padding:18px 16px;color:#1a1a1a">
        <h2 style="font-size:16px;margin:0 0 12px">${escaparHtml(titulo)}</h2>
        <p style="margin:0 0 18px;line-height:1.5">${paragrafo}</p>
        <p style="margin:0 0 18px"><a href="${botao.url}" style="background:#f2a516;color:#1b2a3a;padding:9px 16px;text-decoration:none;font-weight:bold;border:1px solid #c98a10">${escaparHtml(botao.texto)}</a></p>
        <p style="margin:0;color:#5f6b7a;font-size:11px">Se o botão não funcionar, copie este endereço no navegador:<br>${escaparHtml(botao.url)}</p>
      </td></tr>
      <tr><td style="background:#29447e;color:#a9bdd8;padding:8px 16px;font-size:11px">Você recebeu este e-mail porque alguém usou este endereço no ${escaparHtml(appNome)}.</td></tr>
    </table>
  </div>`;
}

// Envia o e-mail. Devolve true se foi enviado de verdade, false no modo de teste.
export async function enviarEmail(opcoes: {
  para: string;
  assunto: string;
  appNome: string;
  titulo: string;
  paragrafo: string;
  botao: { texto: string; url: string };
}): Promise<boolean> {
  const html = modelo(opcoes.appNome, opcoes.titulo, opcoes.paragrafo, opcoes.botao);
  const texto = `${opcoes.titulo}\n\n${opcoes.paragrafo.replace(/<[^>]+>/g, '')}\n\n${opcoes.botao.url}`;

  if (!transporte) {
    console.log(`\n[e-mail em modo de teste] Para: ${opcoes.para}\nAssunto: ${opcoes.assunto}\nLink: ${opcoes.botao.url}\n`);
    return false;
  }

  await transporte.sendMail({
    from: process.env.EMAIL_REMETENTE || process.env.SMTP_USER,
    to: opcoes.para,
    subject: opcoes.assunto,
    text: texto,
    html,
  });
  return true;
}
