// Tokens de e-mail e limite de tentativas
import crypto from 'node:crypto';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { db } from '@/db/index';
import { tokensTable } from '@/db/schema';

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// Cria um token aleatório para o usuário. Só o hash fica no banco.
export async function criarToken(usuarioId: number, tipo: 'verificacao' | 'senha', validadeMs: number) {
  const token = crypto.randomBytes(32).toString('hex');
  // Invalida tokens antigos do mesmo tipo
  await db.update(tokensTable)
    .set({ usadoEm: new Date() })
    .where(and(eq(tokensTable.usuarioId, usuarioId), eq(tokensTable.tipo, tipo), isNull(tokensTable.usadoEm)));
  await db.insert(tokensTable).values({
    usuarioId,
    tipo,
    hash: hashToken(token),
    expiraEm: new Date(Date.now() + validadeMs),
  });
  return token;
}

// Marca o token como usado e devolve o id do usuário (ou null se for inválido/expirado)
export async function usarToken(token: string, tipo: 'verificacao' | 'senha'): Promise<number | null> {
  if (!/^[0-9a-f]{64}$/.test(token || '')) return null;
  const [linha] = await db.update(tokensTable)
    .set({ usadoEm: new Date() })
    .where(and(
      eq(tokensTable.hash, hashToken(token)),
      eq(tokensTable.tipo, tipo),
      isNull(tokensTable.usadoEm),
      gt(tokensTable.expiraEm, sql`now()`),
    ))
    .returning({ usuarioId: tokensTable.usuarioId });
  return linha?.usuarioId ?? null;
}

// Confere se um token ainda é válido sem usá-lo (para mostrar o formulário de nova senha)
export async function tokenValido(token: string, tipo: 'verificacao' | 'senha'): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/.test(token || '')) return false;
  const [linha] = await db.select({ tokenId: tokensTable.tokenId })
    .from(tokensTable)
    .where(and(
      eq(tokensTable.hash, hashToken(token)),
      eq(tokensTable.tipo, tipo),
      isNull(tokensTable.usadoEm),
      gt(tokensTable.expiraEm, sql`now()`),
    ))
    .limit(1);
  return !!linha;
}

// Limitador simples em memória: no máximo `max` ações por `janelaMs` para cada chave.
// Ex.: tentativas de login por IP, mensagens de chat por usuário.
export function criarLimitador(max: number, janelaMs: number) {
  const registros = new Map<string, number[]>();
  const limpeza = setInterval(() => {
    const limite = Date.now() - janelaMs;
    for (const [chave, tempos] of registros) {
      const recentes = tempos.filter((t) => t > limite);
      if (recentes.length) registros.set(chave, recentes);
      else registros.delete(chave);
    }
  }, janelaMs);
  limpeza.unref();

  return function permitir(chave: string): boolean {
    const agora = Date.now();
    const recentes = (registros.get(chave) || []).filter((t) => t > agora - janelaMs);
    if (recentes.length >= max) {
      registros.set(chave, recentes);
      return false;
    }
    recentes.push(agora);
    registros.set(chave, recentes);
    return true;
  };
}
