import {
  boolean, index, integer, json, pgEnum, pgTable, serial, text, timestamp, varchar,
} from "drizzle-orm/pg-core";

// Atalho: todas as datas guardam o fuso horário
const data = () => timestamp({ withTimezone: true });

// Possíveis status de um usuário
export const statusEnum = pgEnum('status', ['ativo', 'banido']);

// Cargos de um usuário no fórum
export const cargoEnum = pgEnum('cargo', ['membro', 'moderador', 'admin']);

// Presença escolhida pelo usuário (estilo MSN)
export const presencaEnum = pgEnum('presenca', ['disponivel', 'ausente', 'ocupado', 'invisivel']);

// Tipos de token enviados por e-mail
export const tipoTokenEnum = pgEnum('tipoToken', ['verificacao', 'senha']);

// Cadastros de usuários que se cadastraram no site
export const usuariosTable = pgTable("usuarios", {
  usuarioId: serial().primaryKey(),
  criadoEm: data().notNull().defaultNow(),
  deletadoEm: data(),
  email: varchar({ length: 256 }).unique().notNull(),
  nome: varchar({ length: 80 }).unique().notNull(),
  senha: varchar({ length: 80 }).notNull(),
  status: statusEnum().notNull().default('ativo'),
  cargo: cargoEnum().notNull().default('membro'),
  // Verificação de e-mail (null = ainda não verificou)
  emailVerificadoEm: data(),
  // Última vez que o usuário fez alguma coisa no site (usado para "online")
  ultimoAcessoEm: data(),
  // Personalização do perfil
  presenca: presencaEnum().notNull().default('disponivel'),
  recado: varchar({ length: 120 }),      // frase de status: "ouvindo Charlie Brown Jr. 🎧"
  humor: varchar({ length: 16 }),        // emoji de humor
  avatar: varchar({ length: 16 }),       // emoji usado como avatar
  cor: varchar({ length: 7 }),           // cor do avatar (#rrggbb)
  bio: varchar({ length: 500 }),
  assinatura: varchar({ length: 300 }),  // aparece embaixo das mensagens
});

// Categorias que agrupam os fóruns na página inicial (ex.: "Geral", "Desenvolvimento")
export const categoriasTable = pgTable("categorias", {
  categoriaId: serial().primaryKey(),
  criadoEm: data().notNull().defaultNow(),
  deletadoEm: data(),
  nome: varchar({ length: 80 }).notNull(),
  descricao: varchar({ length: 255 }),
  ordem: integer().notNull().default(0),
});

// Fóruns (sub-seções) dentro de cada categoria
export const forunsTable = pgTable("foruns", {
  forumId: serial().primaryKey(),
  criadoEm: data().notNull().defaultNow(),
  deletadoEm: data(),
  categoriaId: integer().notNull().references(() => categoriasTable.categoriaId),
  nome: varchar({ length: 80 }).notNull(),
  descricao: varchar({ length: 255 }),
  icone: varchar({ length: 16 }).notNull().default('💬'),
  ordem: integer().notNull().default(0),
});

// Tópicos criados pelos usuários dentro de um fórum
export const topicosTable = pgTable("topicos", {
  topicoId: serial().primaryKey(),
  criadoEm: data().notNull().defaultNow(),
  deletadoEm: data(),
  // Data da última resposta (usada para ordenar os tópicos)
  atualizadoEm: data().notNull().defaultNow(),
  forumId: integer().notNull().references(() => forunsTable.forumId),
  usuarioId: integer().notNull().references(() => usuariosTable.usuarioId),
  titulo: varchar({ length: 150 }).notNull(),
  fixo: boolean().notNull().default(false),
  fechado: boolean().notNull().default(false),
  visitas: integer().notNull().default(0),
}, (t) => [
  index('topicos_forum_idx').on(t.forumId, t.atualizadoEm),
  index('topicos_usuario_idx').on(t.usuarioId),
]);

// Mensagens (a primeira mensagem de um tópico também fica aqui)
export const postagensTable = pgTable("postagens", {
  postagemId: serial().primaryKey(),
  criadoEm: data().notNull().defaultNow(),
  deletadoEm: data(),
  topicoId: integer().notNull().references(() => topicosTable.topicoId),
  usuarioId: integer().notNull().references(() => usuariosTable.usuarioId),
  conteudo: text().notNull(),
}, (t) => [
  index('postagens_topico_idx').on(t.topicoId, t.criadoEm),
  index('postagens_usuario_idx').on(t.usuarioId),
]);

// Tokens enviados por e-mail (verificar e-mail e redefinir senha).
// Guardamos só o hash SHA-256 do token, nunca o token em si.
export const tokensTable = pgTable("tokens", {
  tokenId: serial().primaryKey(),
  criadoEm: data().notNull().defaultNow(),
  usuarioId: integer().notNull().references(() => usuariosTable.usuarioId),
  tipo: tipoTokenEnum().notNull(),
  hash: varchar({ length: 64 }).notNull().unique(),
  expiraEm: data().notNull(),
  usadoEm: data(),
});

// Mensagens privadas entre dois usuários
export const mensagensTable = pgTable("mensagens", {
  mensagemId: serial().primaryKey(),
  criadoEm: data().notNull().defaultNow(),
  remetenteId: integer().notNull().references(() => usuariosTable.usuarioId),
  destinatarioId: integer().notNull().references(() => usuariosTable.usuarioId),
  conteudo: text().notNull(),
  lidaEm: data(),
}, (t) => [
  index('mensagens_destinatario_idx').on(t.destinatarioId, t.lidaEm),
  index('mensagens_conversa_idx').on(t.remetenteId, t.destinatarioId, t.mensagemId),
]);

// Salas de chat da comunidade (qualquer membro verificado pode criar)
export const salasTable = pgTable("salas", {
  salaId: serial().primaryKey(),
  criadoEm: data().notNull().defaultNow(),
  deletadoEm: data(),
  ultimaAtividadeEm: data().notNull().defaultNow(),
  criadorId: integer().notNull().references(() => usuariosTable.usuarioId),
  nome: varchar({ length: 60 }).notNull(),
  descricao: varchar({ length: 200 }),
  icone: varchar({ length: 16 }).notNull().default('💬'),
});

// Mensagens enviadas dentro de uma sala
export const mensagensSalaTable = pgTable("mensagensSala", {
  mensagemId: serial().primaryKey(),
  criadoEm: data().notNull().defaultNow(),
  deletadoEm: data(),
  salaId: integer().notNull().references(() => salasTable.salaId),
  usuarioId: integer().notNull().references(() => usuariosTable.usuarioId),
  conteudo: text().notNull(),
}, (t) => [
  index('mensagens_sala_idx').on(t.salaId, t.mensagemId),
]);

// Sessões de login (ficam no banco para não deslogar todo mundo quando o servidor reinicia)
export const sessoesTable = pgTable("sessoes", {
  sid: varchar({ length: 255 }).primaryKey(),
  dados: json().notNull(),
  expiraEm: data().notNull(),
}, (t) => [
  index('sessoes_expira_idx').on(t.expiraEm),
]);

// Contadores simples (ex.: contador de visitas retrô da página inicial)
export const contadoresTable = pgTable("contadores", {
  chave: varchar({ length: 50 }).primaryKey(),
  valor: integer().notNull().default(0),
});
