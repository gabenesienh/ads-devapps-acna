// Salas de chat da comunidade
import { and, asc, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { db } from '@/db/index';
import { mensagensSalaTable, salasTable, usuariosTable } from '@/db/schema';
import { colunasAutor } from '@/lib/consultas';
import { ehModerador, exigirLogin, exigirVerificado, rota, avisar } from '@/lib/auth';
import { criarLimitador } from '@/lib/seguranca';
import { avatar, formatarData, formatarHora, renderizarConteudo } from '@/lib/helpers';

let express = require('express');
let createError = require('http-errors');
let router = express.Router();

const limiteMensagem = criarLimitador(10, 10 * 1000);    // 10 mensagens a cada 10 s
const limiteCriarSala = criarLimitador(3, 60 * 60 * 1000); // 3 salas por hora
const MAX_CARACTERES = 1000;
export const ICONES_SALA = ['💬', '🎮', '🎵', '📺', '💻', '📚', '⚽', '🍕', '🎨', '🕹️', '👾', '🌙', '☕', '🎸', '🚀', '🐱'];

router.use(exigirLogin);

// Quem está com a sala aberta agora (guardado em memória, atualizado a cada consulta)
const presentes = new Map<number, Map<number, { usuario: any; em: number }>>();
const TRINTA_SEGUNDOS = 30 * 1000;

function marcarPresenca(salaId: number, usuario) {
  if (!presentes.has(salaId)) presentes.set(salaId, new Map());
  presentes.get(salaId).set(usuario.usuarioId, { usuario, em: Date.now() });
}

function listarPresentes(salaId: number) {
  const sala = presentes.get(salaId);
  if (!sala) return [];
  const limite = Date.now() - TRINTA_SEGUNDOS;
  const lista = [];
  for (const [id, p] of sala) {
    if (p.em < limite) sala.delete(id);
    else lista.push(p.usuario);
  }
  return lista.sort((a, b) => a.nome.localeCompare(b.nome));
}

async function buscarSala(salaId: number) {
  if (!Number.isInteger(salaId)) return null;
  const [s] = await db.select({
    salaId: salasTable.salaId,
    nome: salasTable.nome,
    descricao: salasTable.descricao,
    icone: salasTable.icone,
    criadorId: salasTable.criadorId,
    criadorNome: usuariosTable.nome,
    criadoEm: salasTable.criadoEm,
  })
    .from(salasTable)
    .innerJoin(usuariosTable, eq(usuariosTable.usuarioId, salasTable.criadorId))
    .where(and(eq(salasTable.salaId, salaId), isNull(salasTable.deletadoEm)));
  return s || null;
}

// Mensagens da sala com dados do autor (opcional: só as depois de um id)
function consultaMensagens(salaId: number, depois = 0) {
  return db.select({
    mensagemId: mensagensSalaTable.mensagemId,
    conteudo: mensagensSalaTable.conteudo,
    criadoEm: mensagensSalaTable.criadoEm,
    autor: { ...colunasAutor, cargo: usuariosTable.cargo },
  })
    .from(mensagensSalaTable)
    .innerJoin(usuariosTable, eq(usuariosTable.usuarioId, mensagensSalaTable.usuarioId))
    .where(and(
      eq(mensagensSalaTable.salaId, salaId),
      isNull(mensagensSalaTable.deletadoEm),
      depois > 0 ? gt(mensagensSalaTable.mensagemId, depois) : undefined,
    ));
}

function paraJson(m, eu) {
  return {
    id: m.mensagemId,
    html: renderizarConteudo(m.conteudo),
    hora: formatarHora(m.criadoEm),
    data: formatarData(m.criadoEm),
    minha: m.autor.usuarioId === eu.usuarioId,
    autorNome: m.autor.nome,
    autorCargo: m.autor.cargo,
    avatarHtml: avatar(m.autor, 'av-sm', false),
    podeApagar: m.autor.usuarioId === eu.usuarioId || ehModerador(eu),
  };
}

/* GET /chat : lista de salas + formulário para criar. */
router.get('/', rota(async function(req, res) {
  const salas = await db.select({
    salaId: salasTable.salaId,
    nome: salasTable.nome,
    descricao: salasTable.descricao,
    icone: salasTable.icone,
    ultimaAtividadeEm: salasTable.ultimaAtividadeEm,
    criadorNome: usuariosTable.nome,
    totalMensagens: sql<number>`(
      select count(*) from "mensagensSala" m
      where m."salaId" = ${salasTable.salaId} and m."deletadoEm" is null
    )`.mapWith(Number),
  })
    .from(salasTable)
    .innerJoin(usuariosTable, eq(usuariosTable.usuarioId, salasTable.criadorId))
    .where(isNull(salasTable.deletadoEm))
    .orderBy(desc(salasTable.ultimaAtividadeEm))
    .limit(100);

  res.render('chat', {
    titulo: 'Chat',
    menu: 'chat',
    salas: salas.map((s) => ({ ...s, presentes: listarPresentes(s.salaId).length })),
    ICONES_SALA,
    erro: null,
    valores: { nome: '', descricao: '', icone: '💬' },
  });
}));

/* POST /chat : criar sala. */
router.post('/', exigirVerificado, rota(async function(req, res) {
  const eu = req.session.usuario;
  const nome = String(req.body.nome || '').trim();
  const descricao = String(req.body.descricao || '').trim();
  const icone = ICONES_SALA.includes(req.body.icone) ? req.body.icone : '💬';

  let erro = null;
  if (nome.length < 3 || nome.length > 60) erro = 'O nome da sala deve ter entre 3 e 60 caracteres.';
  else if (descricao.length > 200) erro = 'A descrição pode ter no máximo 200 caracteres.';
  else if (!limiteCriarSala(`sala:${eu.usuarioId}`)) erro = 'Você já criou muitas salas na última hora.';

  if (erro) {
    avisar(req, 'erro', erro);
    return res.redirect('/chat');
  }

  const [sala] = await db.insert(salasTable)
    .values({ nome, descricao: descricao || null, icone, criadorId: eu.usuarioId })
    .returning({ salaId: salasTable.salaId });
  res.redirect(`/chat/${sala.salaId}`);
}));

/* GET /chat/:id : sala aberta. */
router.get('/:id', rota(async function(req, res, next) {
  const sala = await buscarSala(Number(req.params.id));
  if (!sala) return next(createError(404, 'Sala não encontrada'));
  const eu = req.session.usuario;
  marcarPresenca(sala.salaId, eu);

  const mensagens = await consultaMensagens(sala.salaId)
    .orderBy(desc(mensagensSalaTable.mensagemId))
    .limit(60);
  mensagens.reverse();

  res.render('sala', {
    titulo: sala.nome,
    menu: 'chat',
    sala,
    mensagens: mensagens.map((m) => paraJson(m, eu)),
    ultimoId: mensagens.length ? mensagens[mensagens.length - 1].mensagemId : 0,
    presentes: listarPresentes(sala.salaId),
    podeApagarSala: sala.criadorId === eu.usuarioId || ehModerador(eu),
  });
}));

/* POST /chat/:id : enviar mensagem na sala. */
router.post('/:id', exigirVerificado, rota(async function(req, res) {
  const eu = req.session.usuario;
  const querJson = req.accepts(['html', 'json']) === 'json';
  const sala = await buscarSala(Number(req.params.id));
  if (!sala) return res.status(404).json({ erro: 'Sala não encontrada' });

  const conteudo = String(req.body.conteudo || '').trim();
  let erro = null;
  if (!conteudo) erro = 'Escreva alguma coisa.';
  else if (conteudo.length > MAX_CARACTERES) erro = `Máximo de ${MAX_CARACTERES} caracteres.`;
  else if (!limiteMensagem(`sala:${eu.usuarioId}`)) erro = 'Calma! Você está mandando mensagens rápido demais.';

  if (erro) {
    if (querJson) return res.status(400).json({ erro });
    avisar(req, 'erro', erro);
    return res.redirect(`/chat/${sala.salaId}`);
  }

  const [m] = await db.insert(mensagensSalaTable)
    .values({ salaId: sala.salaId, usuarioId: eu.usuarioId, conteudo })
    .returning({ mensagemId: mensagensSalaTable.mensagemId, criadoEm: mensagensSalaTable.criadoEm });
  await db.update(salasTable).set({ ultimaAtividadeEm: new Date() }).where(eq(salasTable.salaId, sala.salaId));
  marcarPresenca(sala.salaId, eu);

  if (querJson) {
    return res.json({ mensagem: paraJson({ ...m, conteudo, autor: eu }, eu) });
  }
  res.redirect(`/chat/${sala.salaId}#fim`);
}));

/* GET /chat/:id/novas?depois=123 : atualização automática da sala. */
router.get('/:id/novas', rota(async function(req, res) {
  res.set('Cache-Control', 'no-store');
  const salaId = Number(req.params.id);
  const sala = await buscarSala(salaId);
  if (!sala) return res.status(404).json({ erro: 'Sala não encontrada', fechada: true });

  const eu = req.session.usuario;
  marcarPresenca(salaId, eu);
  const depois = Math.max(0, parseInt(String(req.query.depois), 10) || 0);

  const novas = await consultaMensagens(salaId, depois)
    .orderBy(asc(mensagensSalaTable.mensagemId))
    .limit(100);

  res.json({
    mensagens: novas.map((m) => paraJson(m, eu)),
    presentes: listarPresentes(salaId).map((u) => ({ nome: u.nome, avatarHtml: avatar(u, 'av-sm', false) })),
  });
}));

/* POST /chat/:id/apagar : apagar a sala (criador ou moderador). */
router.post('/:id/apagar', rota(async function(req, res, next) {
  const sala = await buscarSala(Number(req.params.id));
  if (!sala) return next(createError(404, 'Sala não encontrada'));
  const eu = req.session.usuario;
  if (sala.criadorId !== eu.usuarioId && !ehModerador(eu)) return next(createError(403, 'Você não pode apagar esta sala.'));

  await db.update(salasTable).set({ deletadoEm: new Date() }).where(eq(salasTable.salaId, sala.salaId));
  avisar(req, 'ok', `A sala "${sala.nome}" foi apagada.`);
  res.redirect('/chat');
}));

/* POST /chat/:id/mensagem/:mid/apagar : apagar uma mensagem (autor ou moderador). */
router.post('/:id/mensagem/:mid/apagar', rota(async function(req, res) {
  const eu = req.session.usuario;
  const mid = Number(req.params.mid);
  if (!Number.isInteger(mid)) return res.status(404).json({ erro: 'Mensagem não encontrada' });

  const [m] = await db.select({ usuarioId: mensagensSalaTable.usuarioId })
    .from(mensagensSalaTable)
    .where(and(eq(mensagensSalaTable.mensagemId, mid), eq(mensagensSalaTable.salaId, Number(req.params.id))));
  if (!m) return res.status(404).json({ erro: 'Mensagem não encontrada' });
  if (m.usuarioId !== eu.usuarioId && !ehModerador(eu)) return res.status(403).json({ erro: 'Sem permissão.' });

  await db.update(mensagensSalaTable).set({ deletadoEm: new Date() }).where(eq(mensagensSalaTable.mensagemId, mid));
  if (req.accepts(['html', 'json']) === 'json') return res.json({ ok: true });
  res.redirect(`/chat/${req.params.id}`);
}));

module.exports = router;
