CREATE TYPE "presenca" AS ENUM('disponivel', 'ausente', 'ocupado', 'invisivel');--> statement-breakpoint
CREATE TYPE "tipoToken" AS ENUM('verificacao', 'senha');--> statement-breakpoint
CREATE TABLE "contadores" (
	"chave" varchar(50) PRIMARY KEY,
	"valor" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mensagensSala" (
	"mensagemId" serial PRIMARY KEY,
	"criadoEm" timestamp with time zone DEFAULT now() NOT NULL,
	"deletadoEm" timestamp with time zone,
	"salaId" integer NOT NULL,
	"usuarioId" integer NOT NULL,
	"conteudo" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mensagens" (
	"mensagemId" serial PRIMARY KEY,
	"criadoEm" timestamp with time zone DEFAULT now() NOT NULL,
	"remetenteId" integer NOT NULL,
	"destinatarioId" integer NOT NULL,
	"conteudo" text NOT NULL,
	"lidaEm" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "salas" (
	"salaId" serial PRIMARY KEY,
	"criadoEm" timestamp with time zone DEFAULT now() NOT NULL,
	"deletadoEm" timestamp with time zone,
	"ultimaAtividadeEm" timestamp with time zone DEFAULT now() NOT NULL,
	"criadorId" integer NOT NULL,
	"nome" varchar(60) NOT NULL,
	"descricao" varchar(200),
	"icone" varchar(16) DEFAULT '💬' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessoes" (
	"sid" varchar(255) PRIMARY KEY,
	"dados" json NOT NULL,
	"expiraEm" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tokens" (
	"tokenId" serial PRIMARY KEY,
	"criadoEm" timestamp with time zone DEFAULT now() NOT NULL,
	"usuarioId" integer NOT NULL,
	"tipo" "tipoToken" NOT NULL,
	"hash" varchar(64) NOT NULL UNIQUE,
	"expiraEm" timestamp with time zone NOT NULL,
	"usadoEm" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "usuarios" ADD COLUMN "emailVerificadoEm" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "usuarios" ADD COLUMN "ultimoAcessoEm" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "usuarios" ADD COLUMN "presenca" "presenca" DEFAULT 'disponivel'::"presenca" NOT NULL;--> statement-breakpoint
ALTER TABLE "usuarios" ADD COLUMN "recado" varchar(120);--> statement-breakpoint
ALTER TABLE "usuarios" ADD COLUMN "humor" varchar(16);--> statement-breakpoint
ALTER TABLE "usuarios" ADD COLUMN "avatar" varchar(16);--> statement-breakpoint
ALTER TABLE "usuarios" ADD COLUMN "cor" varchar(7);--> statement-breakpoint
ALTER TABLE "usuarios" ADD COLUMN "bio" varchar(500);--> statement-breakpoint
ALTER TABLE "usuarios" ADD COLUMN "assinatura" varchar(300);--> statement-breakpoint
CREATE INDEX "mensagens_sala_idx" ON "mensagensSala" ("salaId","mensagemId");--> statement-breakpoint
CREATE INDEX "mensagens_destinatario_idx" ON "mensagens" ("destinatarioId","lidaEm");--> statement-breakpoint
CREATE INDEX "mensagens_conversa_idx" ON "mensagens" ("remetenteId","destinatarioId","mensagemId");--> statement-breakpoint
CREATE INDEX "postagens_topico_idx" ON "postagens" ("topicoId","criadoEm");--> statement-breakpoint
CREATE INDEX "postagens_usuario_idx" ON "postagens" ("usuarioId");--> statement-breakpoint
CREATE INDEX "sessoes_expira_idx" ON "sessoes" ("expiraEm");--> statement-breakpoint
CREATE INDEX "topicos_forum_idx" ON "topicos" ("forumId","atualizadoEm");--> statement-breakpoint
CREATE INDEX "topicos_usuario_idx" ON "topicos" ("usuarioId");--> statement-breakpoint
ALTER TABLE "mensagensSala" ADD CONSTRAINT "mensagensSala_salaId_salas_salaId_fkey" FOREIGN KEY ("salaId") REFERENCES "salas"("salaId");--> statement-breakpoint
ALTER TABLE "mensagensSala" ADD CONSTRAINT "mensagensSala_usuarioId_usuarios_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("usuarioId");--> statement-breakpoint
ALTER TABLE "mensagens" ADD CONSTRAINT "mensagens_remetenteId_usuarios_usuarioId_fkey" FOREIGN KEY ("remetenteId") REFERENCES "usuarios"("usuarioId");--> statement-breakpoint
ALTER TABLE "mensagens" ADD CONSTRAINT "mensagens_destinatarioId_usuarios_usuarioId_fkey" FOREIGN KEY ("destinatarioId") REFERENCES "usuarios"("usuarioId");--> statement-breakpoint
ALTER TABLE "salas" ADD CONSTRAINT "salas_criadorId_usuarios_usuarioId_fkey" FOREIGN KEY ("criadorId") REFERENCES "usuarios"("usuarioId");--> statement-breakpoint
ALTER TABLE "tokens" ADD CONSTRAINT "tokens_usuarioId_usuarios_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("usuarioId");