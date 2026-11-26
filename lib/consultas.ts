// Consultas ao banco reaproveitadas por várias rotas
import { and, asc, count, desc, eq, gt, isNull, ne, sql, type SQL } from 'drizzle-orm';
import { db } from '@/db/index';
import { contadoresTable, forunsTable, postagensTable, topicosTable, usuariosTable } from '@/db/schema';
import { ONLINE_MS } from '@/lib/helpers';

// Colunas do usuário usadas para desenhar avatar + bolinha de status
export const colunasAutor = {
  usuarioId: usuariosTable.usuarioId,
  nome: usuariosTable.nome,
  avatar: usuariosTable.avatar,
  cor: usuariosTable.cor,
  presenca: usuariosTable.presenca,
  ultimoAcessoEm: usuariosTable.ultimoAcessoEm,
};

// Converte JSON vindo do banco (o driver às vezes entrega como texto)
const json = (v) => (typeof v === 'string' ? JSON.parse(v) : v);

// Número de respostas do tópico (todas as mensagens menos a primeira)
const respostas = sql<number>`(
  select count(*) from "postagens" p
  where p."topicoId" = ${topicosTable.topicoId} and p."deletadoEm" is null
) - 1`.mapWith(Number);

// Quem mandou a última mensagem do tópico (um objeto com dados do avatar)
const ultimoAutor = sql<any>`(
  select json_build_object(
    'usuarioId', u."usuarioId", 'nome', u."nome", 'avatar', u."avatar", 'cor', u."cor",
    'presenca', u."presenca", 'ultimoAcessoEm', u."ultimoAcessoEm"
  )
  from "postagens" p
  join "usuarios" u on u."usuarioId" = p."usuarioId"
  where p."topicoId" = ${topicosTable.topicoId} and p."deletadoEm" is null
  order by p."criadoEm" desc, p."postagemId" desc limit 1
)`.mapWith(json);

// Condição base: tópicos não apagados, em fóruns não apagados
function filtroBase(filtro?: SQL) {
  return and(isNull(topicosTable.deletadoEm), isNull(forunsTable.deletadoEm), filtro);
}

// Lista tópicos com autor, fórum, nº de respostas e última mensagem
export async function listarTopicos(
  filtro: SQL | undefined,
  opcoes: { limite: number; offset?: number; fixosPrimeiro?: boolean },
) {
  const ordem = opcoes.fixosPrimeiro
    ? [desc(topicosTable.fixo), desc(topicosTable.atualizadoEm)]
    : [desc(topicosTable.atualizadoEm)];

  return db
    .select({
      topicoId: topicosTable.topicoId,
      titulo: topicosTable.titulo,
      fixo: topicosTable.fixo,
      fechado: topicosTable.fechado,
      visitas: topicosTable.visitas,
      criadoEm: topicosTable.criadoEm,
      atualizadoEm: topicosTable.atualizadoEm,
      forumId: forunsTable.forumId,
      forumNome: forunsTable.nome,
      autor: colunasAutor,
      respostas,
      ultimoAutor,
    })
    .from(topicosTable)
    .innerJoin(forunsTable, eq(forunsTable.forumId, topicosTable.forumId))
    .innerJoin(usuariosTable, eq(usuariosTable.usuarioId, topicosTable.usuarioId))
    .where(filtroBase(filtro))
    .orderBy(...ordem)
    .limit(opcoes.limite)
    .offset(opcoes.offset ?? 0);
}

// Conta quantos tópicos atendem ao filtro (para a paginação)
export async function contarTopicos(filtro?: SQL) {
  const [linha] = await db
    .select({ total: count() })
    .from(topicosTable)
    .innerJoin(forunsTable, eq(forunsTable.forumId, topicosTable.forumId))
    .where(filtroBase(filtro));
  return Number(linha?.total ?? 0);
}

// Lista de fóruns para o <select> de "novo tópico"
export async function listarForunsSimples() {
  return db
    .select({ forumId: forunsTable.forumId, nome: forunsTable.nome })
    .from(forunsTable)
    .where(isNull(forunsTable.deletadoEm))
    .orderBy(forunsTable.categoriaId, forunsTable.ordem);
}

// Condição "está online": mexeu no site nos últimos minutos e não está invisível
export function condicaoOnline() {
  return and(
    isNull(usuariosTable.deletadoEm),
    ne(usuariosTable.presenca, 'invisivel'),
    gt(usuariosTable.ultimoAcessoEm, new Date(Date.now() - ONLINE_MS)),
  );
}

// Membros online agora (para a barra lateral e o cabeçalho)
export async function membrosOnline(limite = 50) {
  return db
    .select(colunasAutor)
    .from(usuariosTable)
    .where(condicaoOnline())
    .orderBy(asc(usuariosTable.nome))
    .limit(limite);
}

// Totais exibidos na barra lateral
export async function estatisticas() {
  const [[topicos], [postagens], [usuarios], [online], [novo]] = await Promise.all([
    db.select({ total: count() }).from(topicosTable).where(isNull(topicosTable.deletadoEm)),
    db.select({ total: count() }).from(postagensTable).where(isNull(postagensTable.deletadoEm)),
    db.select({ total: count() }).from(usuariosTable).where(isNull(usuariosTable.deletadoEm)),
    db.select({ total: count() }).from(usuariosTable).where(condicaoOnline()),
    db.select({ usuarioId: usuariosTable.usuarioId, nome: usuariosTable.nome })
      .from(usuariosTable)
      .where(isNull(usuariosTable.deletadoEm))
      .orderBy(desc(usuariosTable.usuarioId))
      .limit(1),
  ]);
  return {
    topicos: Number(topicos?.total ?? 0),
    postagens: Number(postagens?.total ?? 0),
    usuarios: Number(usuarios?.total ?? 0),
    online: Number(online?.total ?? 0),
    novoMembro: novo ?? null,
  };
}

// Soma 1 no contador e devolve o novo valor (contador de visitas retrô)
export async function incrementarContador(chave: string): Promise<number> {
  const [linha] = await db.insert(contadoresTable)
    .values({ chave, valor: 1 })
    .onConflictDoUpdate({ target: contadoresTable.chave, set: { valor: sql`${contadoresTable.valor} + 1` } })
    .returning({ valor: contadoresTable.valor });
  return linha?.valor ?? 0;
}
