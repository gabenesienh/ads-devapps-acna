// Mensagens privadas (chat 1 para 1)
import { and, asc, desc, eq, gt, isNull, or, sql } from 'drizzle-orm';
import { db } from '@/db/index';
import { mensagensTable, usuariosTable } from '@/db/schema';
import { colunasAutor } from '@/lib/consultas';
import { exigirLogin, exigirVerificado, rota } from '@/lib/auth';
import { criarLimitador } from '@/lib/seguranca';
import { avatar, estado, formatarData, formatarHora, nomeEstado, renderizarConteudo, resumo } from '@/lib/helpers';

let express = require('express');
let createError = require('http-errors');
let router = express.Router();

const limiteEnvio = criarLimitador(20, 60 * 1000); // 20 mensagens por minuto por usuário
const MAX_CARACTERES = 2000;

router.use(exigirLogin);

async function buscarOutro(nome: string) {
  const [u] = await db.select({ ...colunasAutor, status: usuariosTable.status, recado: usuariosTable.recado, humor: usuariosTable.humor })
    .from(usuariosTable)
    .where(and(isNull(usuariosTable.deletadoEm), sql`lower(${usuariosTable.nome}) = lower(${nome})`))
    .limit(1);
  return u || null;
}

// Condição: mensagens trocadas entre os dois usuários
function entre(a: number, b: number) {
  return or(
    and(eq(mensagensTable.remetenteId, a), eq(mensagensTable.destinatarioId, b)),
    and(eq(mensagensTable.remetenteId, b), eq(mensagensTable.destinatarioId, a)),
  );
}

// Formato enviado para o navegador nas atualizações automáticas
function paraJson(m, euId: number, autores: Map<number, any>) {
  const autor = autores.get(m.remetenteId);
  return {
    id: m.mensagemId,
    html: renderizarConteudo(m.conteudo),
    hora: formatarHora(m.criadoEm),
    data: formatarData(m.criadoEm),
    minha: m.remetenteId === euId,
    autorNome: autor?.nome || '?',
    avatarHtml: avatar(autor, 'av-sm', false),
  };
}

// Marca como lidas as mensagens que o outro me mandou
async function marcarLidas(euId: number, outroId: number): Promise<number> {
  const lidas = await db.update(mensagensTable)
    .set({ lidaEm: new Date() })
    .where(and(
      eq(mensagensTable.remetenteId, outroId),
      eq(mensagensTable.destinatarioId, euId),
      isNull(mensagensTable.lidaEm),
    ))
    .returning({ mensagemId: mensagensTable.mensagemId });
  return lidas.length;
}

/* GET /mensagens : lista de conversas. */
router.get('/', rota(async function(req, res) {
  const eu = req.session.usuario.usuarioId;
  const linhas: any[] = await db.execute(sql`
    with minhas as (
      select m.*,
        case when m."remetenteId" = ${eu} then m."destinatarioId" else m."remetenteId" end as "outroId"
      from "mensagens" m
      where m."remetenteId" = ${eu} or m."destinatarioId" = ${eu}
    ), ultimas as (
      select distinct on ("outroId") * from minhas order by "outroId", "mensagemId" desc
    )
    select ul."outroId", ul."mensagemId", ul."conteudo", ul."criadoEm", ul."remetenteId",
      u."nome", u."avatar", u."cor", u."presenca", u."ultimoAcessoEm",
      (select count(*)::int from "mensagens" x
        where x."remetenteId" = ul."outroId" and x."destinatarioId" = ${eu} and x."lidaEm" is null) as "naoLidas"
    from ultimas ul
    join "usuarios" u on u."usuarioId" = ul."outroId"
    order by ul."mensagemId" desc
    limit 50
  `) as any;

  const conversas = Array.from(linhas).map((l) => ({
    outro: {
      usuarioId: l.outroId, nome: l.nome, avatar: l.avatar, cor: l.cor,
      presenca: l.presenca, ultimoAcessoEm: l.ultimoAcessoEm,
    },
    previa: resumo(l.conteudo, 70),
    minha: l.remetenteId === eu,
    criadoEm: l.criadoEm,
    naoLidas: Number(l.naoLidas) || 0,
  }));

  res.render('mensagens', { titulo: 'Mensagens', menu: 'mensagens', conversas, erro: null });
}));

/* GET /mensagens/ir?nome=fulano : formulário "nova conversa". */
router.get('/ir', function(req, res) {
  const nome = String(req.query.nome || '').trim();
  res.redirect(nome ? `/mensagens/${encodeURIComponent(nome)}` : '/mensagens');
});

/* GET /mensagens/:nome : conversa com um usuário. */
router.get('/:nome', rota(async function(req, res, next) {
  const eu = req.session.usuario;
  const outro = await buscarOutro(req.params.nome);
  if (!outro) return next(createError(404, 'Membro não encontrado'));
  if (outro.usuarioId === eu.usuarioId) return res.redirect('/mensagens');

  // Últimas 50 mensagens (busca em ordem decrescente e inverte)
  const ultimas = await db.select()
    .from(mensagensTable)
    .where(entre(eu.usuarioId, outro.usuarioId))
    .orderBy(desc(mensagensTable.mensagemId))
    .limit(50);
  ultimas.reverse();

  const lidas = await marcarLidas(eu.usuarioId, outro.usuarioId);
  res.locals.naoLidas = Math.max(0, (res.locals.naoLidas || 0) - lidas);

  res.render('conversa', {
    titulo: `Conversa com ${outro.nome}`,
    menu: 'mensagens',
    outro,
    mensagens: ultimas,
    ultimoId: ultimas.length ? ultimas[ultimas.length - 1].mensagemId : 0,
  });
}));

/* POST /mensagens/:nome : enviar mensagem. */
router.post('/:nome', exigirVerificado, rota(async function(req, res, next) {
  const eu = req.session.usuario;
  const querJson = req.accepts(['html', 'json']) === 'json';
  const outro = await buscarOutro(req.params.nome);
  if (!outro || outro.usuarioId === eu.usuarioId) return next(createError(404, 'Membro não encontrado'));

  const conteudo = String(req.body.conteudo || '').trim();
  let erro = null;
  if (!conteudo) erro = 'Escreva alguma coisa.';
  else if (conteudo.length > MAX_CARACTERES) erro = `Máximo de ${MAX_CARACTERES} caracteres.`;
  else if (outro.status === 'banido') erro = 'Este membro está banido e não pode receber mensagens.';
  else if (!limiteEnvio(`dm:${eu.usuarioId}`)) erro = 'Calma! Você está mandando mensagens rápido demais.';

  if (erro) {
    if (querJson) return res.status(400).json({ erro });
    req.session.avisos = [...(req.session.avisos || []), { tipo: 'erro', texto: erro }];
    return res.redirect(`/mensagens/${encodeURIComponent(outro.nome)}`);
  }

  const [m] = await db.insert(mensagensTable)
    .values({ remetenteId: eu.usuarioId, destinatarioId: outro.usuarioId, conteudo })
    .returning();

  if (querJson) {
    const autores = new Map([[eu.usuarioId, eu]]);
    return res.json({ mensagem: paraJson(m, eu.usuarioId, autores) });
  }
  res.redirect(`/mensagens/${encodeURIComponent(outro.nome)}#fim`);
}));

/* GET /mensagens/:nome/novas?depois=123 : mensagens novas (atualização automática). */
router.get('/:nome/novas', rota(async function(req, res) {
  res.set('Cache-Control', 'no-store');
  const eu = req.session.usuario;
  const outro = await buscarOutro(req.params.nome);
  if (!outro) return res.status(404).json({ erro: 'Membro não encontrado' });

  const depois = Math.max(0, parseInt(String(req.query.depois), 10) || 0);
  const novas = await db.select()
    .from(mensagensTable)
    .where(and(entre(eu.usuarioId, outro.usuarioId), gt(mensagensTable.mensagemId, depois)))
    .orderBy(asc(mensagensTable.mensagemId))
    .limit(100);

  if (novas.some((m) => m.remetenteId === outro.usuarioId)) {
    await marcarLidas(eu.usuarioId, outro.usuarioId);
  }

  const autores = new Map<number, any>([[eu.usuarioId, eu], [outro.usuarioId, outro]]);
  const e = estado(outro);
  res.json({
    mensagens: novas.map((m) => paraJson(m, eu.usuarioId, autores)),
    status: { estado: e, texto: nomeEstado(e) },
  });
}));

module.exports = router;
