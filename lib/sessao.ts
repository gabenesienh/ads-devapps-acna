// Guarda as sessões do express-session na tabela "sessoes" do banco.
// Assim ninguém é deslogado quando o servidor reinicia (comum no Render).
import { eq, lt, sql } from 'drizzle-orm';
import { db } from '@/db/index';
import { sessoesTable } from '@/db/schema';

const session = require('express-session');

const UM_DIA = 24 * 60 * 60 * 1000;
const DEZ_MINUTOS = 10 * 60 * 1000;

function expiracao(sess): Date {
  if (sess?.cookie?.expires) return new Date(sess.cookie.expires);
  return new Date(Date.now() + (sess?.cookie?.maxAge || UM_DIA));
}

export class StoreBanco extends session.Store {
  // Evita gravar no banco a cada requisição só para "renovar" a sessão
  private ultimoToque = new Map<string, number>();

  constructor() {
    super();
    // Apaga sessões vencidas de hora em hora
    const limpar = () => {
      this.ultimoToque.clear();
      return db.delete(sessoesTable).where(lt(sessoesTable.expiraEm, sql`now()`)).catch(() => {});
    };
    setInterval(limpar, 60 * 60 * 1000).unref();
    setTimeout(limpar, 10 * 1000).unref();
  }

  get(sid: string, cb) {
    db.select({ dados: sessoesTable.dados, expiraEm: sessoesTable.expiraEm })
      .from(sessoesTable)
      .where(eq(sessoesTable.sid, sid))
      .limit(1)
      .then(([linha]) => {
        if (!linha || new Date(linha.expiraEm) < new Date()) return cb(null, null);
        const dados = typeof linha.dados === 'string' ? JSON.parse(linha.dados) : linha.dados;
        cb(null, dados);
      })
      .catch(cb);
  }

  set(sid: string, sess, cb = (_e?) => {}) {
    const expiraEm = expiracao(sess);
    const dados = JSON.parse(JSON.stringify(sess));
    this.ultimoToque.set(sid, Date.now());
    db.insert(sessoesTable)
      .values({ sid, dados, expiraEm })
      .onConflictDoUpdate({ target: sessoesTable.sid, set: { dados, expiraEm } })
      .then(() => cb())
      .catch(cb);
  }

  destroy(sid: string, cb = (_e?) => {}) {
    this.ultimoToque.delete(sid);
    db.delete(sessoesTable).where(eq(sessoesTable.sid, sid)).then(() => cb()).catch(cb);
  }

  touch(sid: string, sess, cb = (_e?) => {}) {
    const ultimo = this.ultimoToque.get(sid) || 0;
    if (Date.now() - ultimo < DEZ_MINUTOS) return cb();
    this.ultimoToque.set(sid, Date.now());
    db.update(sessoesTable)
      .set({ expiraEm: expiracao(sess) })
      .where(eq(sessoesTable.sid, sid))
      .then(() => cb())
      .catch(cb);
  }
}
