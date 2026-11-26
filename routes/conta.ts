// Minha conta: perfil, status personalizado, presença e troca de senha
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { db } from '@/db/index';
import { usuariosTable } from '@/db/schema';
import { avisar, dadosSessao, exigirLogin, rota, voltar } from '@/lib/auth';
import { emailConfigurado } from '@/lib/email';
import { AVATARES, CORES, HUMORES, PRESENCAS } from '@/lib/helpers';

let express = require('express');
let router = express.Router();

router.use(exigirLogin);

async function usuarioAtual(req) {
  const [u] = await db.select().from(usuariosTable)
    .where(eq(usuariosTable.usuarioId, req.session.usuario.usuarioId));
  return u;
}

// Texto opcional: corta espaços, limita tamanho e vira null se vazio
function textoOpcional(valor, max: number) {
  const t = String(valor ?? '').trim().slice(0, max);
  return t.length ? t : null;
}

/* GET /conta: página de configurações. */
router.get('/', rota(async function(req, res) {
  const u = await usuarioAtual(req);
  res.render('conta', {
    titulo: 'Minha conta',
    menu: 'conta',
    eu: u,
    AVATARES, HUMORES, CORES,
    emailConfigurado,
    erroSenha: null,
  });
}));

/* POST /conta/perfil: avatar, cor, recado, humor, bio e assinatura. */
router.post('/perfil', rota(async function(req, res) {
  const avatar = AVATARES.includes(req.body.avatar) ? req.body.avatar : null;
  const humor = HUMORES.includes(req.body.humor) ? req.body.humor : null;
  const cor = CORES.includes(req.body.cor) ? req.body.cor : null;
  const presenca = PRESENCAS.includes(req.body.presenca) ? req.body.presenca : 'disponivel';

  const [u] = await db.update(usuariosTable)
    .set({
      avatar,
      humor,
      cor,
      presenca,
      recado: textoOpcional(req.body.recado, 120),
      bio: textoOpcional(req.body.bio, 500),
      assinatura: textoOpcional(req.body.assinatura, 300),
    })
    .where(eq(usuariosTable.usuarioId, req.session.usuario.usuarioId))
    .returning();

  req.session.usuario = dadosSessao(u);
  avisar(req, 'ok', 'Perfil atualizado!');
  res.redirect('/conta');
}));

/* POST /conta/presenca: troca rápida pelo menu do cabeçalho. */
router.post('/presenca', rota(async function(req, res) {
  const presenca = PRESENCAS.includes(req.body.presenca) ? req.body.presenca : 'disponivel';
  const [u] = await db.update(usuariosTable)
    .set({ presenca, ultimoAcessoEm: new Date() })
    .where(eq(usuariosTable.usuarioId, req.session.usuario.usuarioId))
    .returning();
  req.session.usuario = dadosSessao(u);
  if (req.accepts(['html', 'json']) === 'json') return res.json({ ok: true, presenca });
  res.redirect(voltar(req));
}));

/* POST /conta/senha: trocar a senha (precisa da senha atual). */
router.post('/senha', rota(async function(req, res) {
  const atual = String(req.body.atual || '');
  const nova = String(req.body.nova || '');
  const confirmacao = String(req.body.confirmacao || '');
  const u = await usuarioAtual(req);

  let erro = null;
  if (!(await bcrypt.compare(atual, u.senha))) erro = 'A senha atual está incorreta.';
  else if (nova.length < 6) erro = 'A nova senha deve ter pelo menos 6 caracteres.';
  else if (nova !== confirmacao) erro = 'As senhas novas não conferem.';
  else if (nova === atual) erro = 'A nova senha precisa ser diferente da atual.';

  if (erro) {
    return res.status(400).render('conta', {
      titulo: 'Minha conta', menu: 'conta', eu: u, AVATARES, HUMORES, CORES, emailConfigurado, erroSenha: erro,
    });
  }

  await db.update(usuariosTable)
    .set({ senha: await bcrypt.hash(nova, 10) })
    .where(eq(usuariosTable.usuarioId, u.usuarioId));

  avisar(req, 'ok', 'Senha alterada com sucesso!');
  res.redirect('/conta');
}));

module.exports = router;
