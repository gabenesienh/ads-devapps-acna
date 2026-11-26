import bcrypt from 'bcryptjs';
import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { db } from '@/db/index';
import { usuariosTable } from '@/db/schema';
import { avisar, dadosSessao, exigirLogin, rota } from '@/lib/auth';
import { emailConfigurado, enviarEmail, urlBase } from '@/lib/email';
import { criarLimitador, criarToken, tokenValido, usarToken } from '@/lib/seguranca';
import { ONLINE_MS } from '@/lib/helpers';

let express = require('express');
let router = express.Router();

const UMA_HORA = 60 * 60 * 1000;

// Proteções contra abuso
const limiteLogin = criarLimitador(10, 15 * 60 * 1000);   // 10 tentativas a cada 15 min por IP
const limiteEmail = criarLimitador(3, 15 * 60 * 1000);    // 3 e-mails a cada 15 min por IP

// Renderiza a página com os dois formulários (entrar e cadastrar)
function telaAuth(res, dados = {}) {
  res.render('auth', {
    titulo: 'Entrar ou cadastrar',
    erroLogin: null,
    erroCadastro: null,
    login: '',
    cadastro: { nome: '', email: '' },
    ...dados,
  });
}

// Salva o usuário na sessão e volta para a página em que ele estava
function logar(req, res, usuario, destinoPadrao = '/') {
  const destino = req.session.voltarPara || destinoPadrao;
  const avisos = req.session.avisos;
  req.session.regenerate((erro) => {
    if (erro) return res.redirect('/login');
    req.session.usuario = dadosSessao(usuario);
    req.session.avisos = avisos;
    req.session.save(() => res.redirect(destino));
  });
}

// Busca usuário pelo e-mail (sem diferenciar maiúsculas)
async function buscarPorEmail(email: string) {
  const [u] = await db.select().from(usuariosTable)
    .where(and(isNull(usuariosTable.deletadoEm), sql`lower(${usuariosTable.email}) = lower(${email})`))
    .limit(1);
  return u || null;
}

// Gera o link de verificação e manda por e-mail.
// Sem SMTP configurado, mostra o link na tela (modo de teste).
async function enviarVerificacao(req, res, usuario) {
  const token = await criarToken(usuario.usuarioId, 'verificacao', 24 * UMA_HORA);
  const link = `${urlBase(req)}/verificar-email?token=${token}`;
  const enviado = await enviarEmail({
    para: usuario.email,
    assunto: `Confirme seu e-mail - ${res.locals.appNome}`,
    appNome: res.locals.appNome,
    titulo: `Bem-vindo(a), ${usuario.nome}!`,
    paragrafo: 'Falta só um passo para você poder postar, conversar no chat e mandar mensagens privadas. Clique no botão abaixo para confirmar seu e-mail. O link vale por 24 horas.',
    botao: { texto: 'Confirmar meu e-mail', url: link },
  });
  if (enviado) {
    avisar(req, 'info', `Enviamos um link de confirmação para ${usuario.email}. Confira também a caixa de spam.`);
  } else {
    avisar(req, 'info', '[Modo de teste: e-mail não configurado] O link também aparece no terminal do servidor.', {
      url: link, texto: 'Clique aqui para confirmar seu e-mail',
    });
  }
}

router.get('/login', (req, res) => telaAuth(res));
router.get('/cadastro', (req, res) => telaAuth(res));

/* POST login com e-mail ou nome de usuário. */
router.post('/login', rota(async function(req, res) {
  const login = String(req.body.login || '').trim();
  const senha = String(req.body.senha || '');

  if (!limiteLogin(req.ip)) {
    return telaAuth(res.status(429), { erroLogin: 'Muitas tentativas. Espere alguns minutos e tente de novo.', login });
  }

  const [usuario] = await db
    .select()
    .from(usuariosTable)
    .where(and(
      isNull(usuariosTable.deletadoEm),
      or(
        sql`lower(${usuariosTable.email}) = lower(${login})`,
        sql`lower(${usuariosTable.nome}) = lower(${login})`,
      ),
    ))
    .limit(1);

  if (!usuario || !(await bcrypt.compare(senha, usuario.senha))) {
    return telaAuth(res.status(401), { erroLogin: 'Usuário ou senha incorretos.', login });
  }
  if (usuario.status === 'banido') {
    return telaAuth(res.status(403), { erroLogin: 'Esta conta foi banida.', login });
  }

  logar(req, res, usuario);
}));

/* POST cadastro de novo usuário. */
router.post('/cadastro', rota(async function(req, res) {
  const nome = String(req.body.nome || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const senha = String(req.body.senha || '');
  const confirmacao = String(req.body.confirmacao || '');
  const cadastro = { nome, email };

  let erro = null;
  if (!/^[A-Za-z0-9_.-]{3,80}$/.test(nome)) {
    erro = 'O nome de usuário deve ter de 3 a 80 caracteres (letras, números, ponto, _ ou -).';
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 256) {
    erro = 'Informe um e-mail válido.';
  } else if (senha.length < 6) {
    erro = 'A senha deve ter pelo menos 6 caracteres.';
  } else if (senha !== confirmacao) {
    erro = 'As senhas não conferem.';
  }

  if (!erro) {
    const [existente] = await db
      .select({ nome: usuariosTable.nome, email: usuariosTable.email })
      .from(usuariosTable)
      .where(or(
        sql`lower(${usuariosTable.nome}) = lower(${nome})`,
        sql`lower(${usuariosTable.email}) = lower(${email})`,
      ))
      .limit(1);
    if (existente) {
      erro = existente.email.toLowerCase() === email
        ? 'Este e-mail já está cadastrado.'
        : 'Este nome de usuário já está em uso.';
    }
  }

  if (erro) return telaAuth(res.status(400), { erroCadastro: erro, cadastro });

  const hash = await bcrypt.hash(senha, 10);
  const [novo] = await db.insert(usuariosTable)
    .values({ nome, email, senha: hash, ultimoAcessoEm: new Date() })
    .returning();

  try {
    await enviarVerificacao(req, res, novo);
  } catch (e) {
    console.error('Falha ao enviar e-mail de verificação:', e);
    avisar(req, 'erro', 'Conta criada, mas não conseguimos enviar o e-mail de confirmação. Tente reenviar pelo aviso no topo.');
  }
  logar(req, res, novo, '/conta');
}));

/* POST sair. */
router.post('/logout', rota(async function(req, res) {
  const u = req.session.usuario;
  if (u) {
    // Some da lista de "online" na hora
    await db.update(usuariosTable)
      .set({ ultimoAcessoEm: new Date(Date.now() - ONLINE_MS - 1000) })
      .where(eq(usuariosTable.usuarioId, u.usuarioId));
  }
  req.session.destroy(() => res.redirect('/'));
}));

/* GET /verificar-email?token=... : link que chega por e-mail. */
router.get('/verificar-email', rota(async function(req, res) {
  const usuarioId = await usarToken(String(req.query.token || ''), 'verificacao');
  if (!usuarioId) {
    avisar(req, 'erro', 'Link de confirmação inválido ou vencido. Peça um novo pelo aviso no topo da página.');
    return res.redirect('/');
  }
  await db.update(usuariosTable)
    .set({ emailVerificadoEm: new Date() })
    .where(eq(usuariosTable.usuarioId, usuarioId));

  if (req.session.usuario?.usuarioId === usuarioId) {
    req.session.usuario.verificado = true;
  }
  avisar(req, 'ok', 'E-mail confirmado! Agora você pode postar, usar o chat e mandar mensagens privadas.');
  res.redirect('/');
}));

/* POST reenviar o e-mail de confirmação. */
router.post('/verificar-email/reenviar', exigirLogin, rota(async function(req, res) {
  if (!limiteEmail(req.ip)) {
    avisar(req, 'erro', 'Você pediu muitos e-mails. Espere alguns minutos.');
    return res.redirect('/conta');
  }
  const [u] = await db.select().from(usuariosTable)
    .where(eq(usuariosTable.usuarioId, req.session.usuario.usuarioId));
  if (u.emailVerificadoEm) {
    req.session.usuario.verificado = true;
    avisar(req, 'ok', 'Seu e-mail já está confirmado.');
  } else {
    await enviarVerificacao(req, res, u);
  }
  res.redirect('/conta');
}));

/* GET/POST esqueci minha senha. */
router.get('/esqueci-senha', (req, res) => {
  res.render('esqueci-senha', { titulo: 'Esqueci minha senha', enviado: false, email: '', erro: null });
});

router.post('/esqueci-senha', rota(async function(req, res) {
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!limiteEmail(req.ip)) {
    return res.status(429).render('esqueci-senha', {
      titulo: 'Esqueci minha senha', enviado: false, email, erro: 'Muitos pedidos. Espere alguns minutos.',
    });
  }

  const u = await buscarPorEmail(email);
  let linkTeste = null;
  if (u && u.status !== 'banido') {
    const token = await criarToken(u.usuarioId, 'senha', UMA_HORA);
    const link = `${urlBase(req)}/redefinir-senha?token=${token}`;
    const enviado = await enviarEmail({
      para: u.email,
      assunto: `Redefinir senha - ${res.locals.appNome}`,
      appNome: res.locals.appNome,
      titulo: `Olá, ${u.nome}!`,
      paragrafo: 'Recebemos um pedido para redefinir a sua senha. Se foi você, clique no botão abaixo (o link vale por 1 hora). Se não foi, pode ignorar este e-mail.',
      botao: { texto: 'Criar nova senha', url: link },
    });
    if (!enviado && !emailConfigurado) linkTeste = link;
  }

  // A resposta é a mesma exista ou não a conta (para não revelar quem está cadastrado)
  res.render('esqueci-senha', { titulo: 'Esqueci minha senha', enviado: true, email, erro: null, linkTeste });
}));

/* GET/POST redefinir a senha usando o link do e-mail. */
router.get('/redefinir-senha', rota(async function(req, res) {
  const token = String(req.query.token || '');
  res.render('redefinir-senha', { titulo: 'Nova senha', token, valido: await tokenValido(token, 'senha'), erro: null });
}));

router.post('/redefinir-senha', rota(async function(req, res) {
  const token = String(req.body.token || '');
  const senha = String(req.body.senha || '');
  const confirmacao = String(req.body.confirmacao || '');

  let erro = null;
  if (senha.length < 6) erro = 'A senha deve ter pelo menos 6 caracteres.';
  else if (senha !== confirmacao) erro = 'As senhas não conferem.';
  if (erro) {
    return res.status(400).render('redefinir-senha', { titulo: 'Nova senha', token, valido: true, erro });
  }

  const usuarioId = await usarToken(token, 'senha');
  if (!usuarioId) {
    return res.status(400).render('redefinir-senha', { titulo: 'Nova senha', token, valido: false, erro: null });
  }

  // Quem recebeu o link no e-mail também comprovou que o e-mail é dele
  await db.update(usuariosTable)
    .set({
      senha: await bcrypt.hash(senha, 10),
      emailVerificadoEm: sql`coalesce(${usuariosTable.emailVerificadoEm}, now())`,
    })
    .where(eq(usuariosTable.usuarioId, usuarioId));

  avisar(req, 'ok', 'Senha alterada! Entre com a nova senha.');
  req.session.usuario = null;
  res.redirect('/login');
}));

module.exports = router;
