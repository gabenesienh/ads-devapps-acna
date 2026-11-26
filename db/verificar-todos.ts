// Marca como verificados os e-mails de todos os usuários que já existiam
// antes da verificação de e-mail ser criada. Rode uma vez: npm run db:verificar-todos
import { isNull } from 'drizzle-orm';
import { db } from '@/db/index';
import { usuariosTable } from '@/db/schema';

async function main() {
  const atualizados = await db.update(usuariosTable)
    .set({ emailVerificadoEm: new Date() })
    .where(isNull(usuariosTable.emailVerificadoEm))
    .returning({ nome: usuariosTable.nome });
  console.log(`${atualizados.length} usuário(s) marcado(s) como verificado(s).`);
}

main()
  .catch((erro) => { console.error(erro); process.exitCode = 1; })
  .finally(() => process.exit());
