// Cloudflare Turnstile: proteção anti-robô (alternativa gratuita e sem "clique nos semáforos" ao reCAPTCHA).
// Usado no cadastro e no "Esqueci minha senha" para barrar contas falsas e spam.
//
// Configure no .env:
//   TURNSTILE_SITE_KEY   (chave pública, vai na página)
//   TURNSTILE_SECRET_KEY (chave secreta, fica só no servidor)
// Sem essas variáveis a verificação fica desligada e o site funciona normalmente.
// Chaves de teste da Cloudflare (sempre aprovam): site 1x00000000000000000000AA / secreta 1x0000000000000000000000000000000AA

const URL_VERIFICACAO = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export const turnstileSiteKey = process.env.TURNSTILE_SITE_KEY || '';
const chaveSecreta = process.env.TURNSTILE_SECRET_KEY || '';
export const turnstileAtivo = !!(turnstileSiteKey && chaveSecreta);

// Pergunta para a API da Cloudflare se o token enviado pelo formulário é válido.
// Se a API não responder (ou demorar mais de 5 s), recusa: é mais seguro.
export async function verificarTurnstile(token: string, ip?: string): Promise<boolean> {
  if (!turnstileAtivo) return true;
  if (!token || token.length > 2048) return false;

  const corpo = new URLSearchParams({ secret: chaveSecreta, response: token });
  if (ip) corpo.set('remoteip', ip);

  try {
    const resposta = await fetch(URL_VERIFICACAO, {
      method: 'POST',
      body: corpo,
      signal: AbortSignal.timeout(5000),
    });
    const dados: any = await resposta.json();
    if (!dados.success) console.warn('Turnstile recusou o token:', dados['error-codes']);
    return dados.success === true;
  } catch (erro) {
    console.error('Não foi possível falar com a API do Turnstile:', erro?.message || erro);
    return false;
  }
}

// Middleware: bloqueia o POST se o desafio anti-robô não foi resolvido.
// `aoFalhar` decide o que mostrar (normalmente a mesma página com uma mensagem de erro).
export function exigirTurnstile(aoFalhar: (req, res, erro: string) => void) {
  return async function(req, res, next) {
    try {
      const ok = await verificarTurnstile(String(req.body['cf-turnstile-response'] || ''), req.ip);
      if (ok) return next();
      aoFalhar(req, res.status(400), 'Confirme que você não é um robô e tente de novo.');
    } catch (erro) {
      next(erro);
    }
  };
}
