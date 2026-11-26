// Lista de membros, perfil público e moderação de usuários
import { and, asc, count, desc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '@/db/index';
import { forunsTable, postagensTable, topicosTable, usuariosTable } from '@/db/schema';
import { colunasAutor, condicaoOnline } from '@/lib/consultas';
import { avisar, ehModerador, exigirLogin, rota } from '@/lib/auth';
import { paginar } from '@/lib/helpers';

let express = require('express');
let createError = require('http-errors');
let router = express.Router();

const totalMensagens = sql<number>`(
  select count(*) from "postagens" p
  where p."usuarioId" = ${usuariosTable.usuarioId} and p."deletadoEm" is null
)`.mapWith(Number);

async function buscarPorNome(nome: string) {
  const [u] = await db.select({
    ...colunasAutor,
    cargo: usuariosTable.cargo,
    status: usuariosTable.status,
    criadoEm: usuariosTable.criadoEm,
    recado: usuariosTable.recado,
    humor: usuariosTable.humor,
    bio: usuariosTable.bio,
    assinatura: usuariosTable.assinatura,
    mensagens: totalMensagens,
  })
    .from(usuariosTable)
    .where(and(isNull(usuariosTable.deletadoEm), sql`lower(${usuariosTable.nome}) = lower(${nome})`))
    .limit(1);
  return u || null;
}

/* GET lista de membros (?online=1 mostra só quem está online). */
router.get('/', rota(async function(req, res) {
  const soOnline = req.query.online === '1';
  const filtro = soOnline ? condicaoOnline() : isNull(usuariosTable.deletadoEm);

  const [{ total }] = await db.select({ total: count() }).from(usuariosTable).where(filtro);
  const pag = paginar(req.query.pagina, Number(total), 30);

  const membros = await db
    .select({
      ...colunasAutor,
      cargo: usuariosTable.cargo,
      status: usuariosTable.status,
      criadoEm: usuariosTable.criadoEm,
      recado: usuariosTable.recado,
      humor: usuariosTable.humor,
      mensagens: totalMensagens,
    })
    .from(usuariosTable)
    .where(filtro)
    // Quem está online aparece primeiro
    .orderBy(sql`${usuariosTable.ultimoAcessoEm} desc nulls last`, asc(usuariosTable.nome))
    .limit(pag.porPagina)
    .offset(pag.offset);

  res.render('membros', {
    titulo: 'Membros',
    menu: 'membros',
    membros,
    pag,
    soOnline,
    url: soOnline ? '/users?online=1&' : '/users?',
  });
}));

/* GET /users/:nome : perfil público. */
router.get('/:nome', rota(async function(req, res, next) {
  const perfil = await buscarPorNome(req.params.nome);
  if (!perfil) return next(createError(404, 'Membro não encontrado'));

  const [topicos, ultimasPostagens] = await Promise.all([
    db.select({ total: count() }).from(topicosTable)
      .where(and(eq(topicosTable.usuarioId, perfil.usuarioId), isNull(topicosTable.deletadoEm))),
    db.select({
      postagemId: postagensTable.postagemId,
      conteudo: postagensTable.conteudo,
      criadoEm: postagensTable.criadoEm,
      topicoId: topicosTable.topicoId,
      titulo: topicosTable.titulo,
      forumNome: forunsTable.nome,
    })
      .from(postagensTable)
      .innerJoin(topicosTable, eq(topicosTable.topicoId, postagensTable.topicoId))
      .innerJoin(forunsTable, eq(forunsTable.forumId, topicosTable.forumId))
      .where(and(
        eq(postagensTable.usuarioId, perfil.usuarioId),
        isNull(postagensTable.deletadoEm),
        isNull(topicosTable.deletadoEm),
      ))
      .orderBy(desc(postagensTable.criadoEm))
      .limit(5),
  ]);

  res.render('perfil', {
    titulo: perfil.nome,
    menu: 'membros',
    perfil,
    totalTopicos: Number(topicos[0]?.total ?? 0),
    ultimasPostagens,
    souEu: req.session.usuario?.usuarioId === perfil.usuarioId,
  });
}));

/* POST /users/:nome/banir : banir ou desbanir (moderadores). */
router.post('/:nome/banir', exigirLogin, rota(async function(req, res, next) {
  const eu = req.session.usuario;
  if (!ehModerador(eu)) return next(createError(403, 'Apenas moderadores.'));
  const perfil = await buscarPorNome(req.params.nome);
  if (!perfil) return next(createError(404, 'Membro não encontrado'));
  if (perfil.usuarioId === eu.usuarioId || perfil.cargo === 'admin' || (perfil.cargo === 'moderador' && eu.cargo !== 'admin')) {
    return next(createError(403, 'Você não pode banir este membro.'));
  }

  const novoStatus = perfil.status === 'banido' ? 'ativo' : 'banido';
  await db.update(usuariosTable).set({ status: novoStatus }).where(eq(usuariosTable.usuarioId, perfil.usuarioId));
  avisar(req, 'ok', novoStatus === 'banido' ? `${perfil.nome} foi banido.` : `${perfil.nome} foi desbanido.`);
  res.redirect(`/users/${encodeURIComponent(perfil.nome)}`);
}));

/* POST /users/:nome/cargo : promover/rebaixar moderador (só administradores). */
router.post('/:nome/cargo', exigirLogin, rota(async function(req, res, next) {
  if (req.session.usuario.cargo !== 'admin') return next(createError(403, 'Apenas administradores.'));
  const perfil = await buscarPorNome(req.params.nome);
  if (!perfil) return next(createError(404, 'Membro não encontrado'));
  if (perfil.cargo === 'admin') return next(createError(403, 'Não é possível alterar um administrador.'));

  const novoCargo = perfil.cargo === 'moderador' ? 'membro' : 'moderador';
  await db.update(usuariosTable).set({ cargo: novoCargo }).where(eq(usuariosTable.usuarioId, perfil.usuarioId));
  avisar(req, 'ok', `${perfil.nome} agora é ${novoCargo}.`);
  res.redirect(`/users/${encodeURIComponent(perfil.nome)}`);
}));

module.exports = router;
