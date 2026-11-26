// Middlewares e utilidades de autenticação e presença
import { and, count, eq, isNull } from 'drizzle-orm';
import { db } from '@/db/index';
import { mensagensTable, usuariosTable } from '@/db/schema';

const UM_MINUTO = 60 * 1000;

// Campos do usuário guardados na sessão (o resto vem do banco quando precisa)
export function dadosSessao(u) {
  return {
    usuarioId: u.usuarioId,
    nome: u.nome,
    cargo: u.cargo,
    verificado: !!u.emailVerificadoEm,
    presenca: u.presenca,
    avatar: u.avatar,
    cor: u.cor,
  };
}

// Middleware: a cada 1 minuto (no máximo) grava "ultimoAcessoEm" no banco e
// atualiza os dados da sessão (cargo, banimento, verificação...).
// Também carrega o número de mensagens privadas não lidas.
export async function carregarUsuario(req, res, next) {
  try {
    const sessao = req.session.usuario;
    if (sessao) {
      const agora = Date.now();
      if (!req.session.ultimoPing || agora - req.session.ultimoPing > UM_MINUTO) {
        const [u] = await db.update(usuariosTable)
          .set({ ultimoAcessoEm: new Date() })
          .where(eq(usuariosTable.usuarioId, sessao.usuarioId))
          .returning();
        if (!u || u.deletadoEm || u.status === 'banido') {
          return req.session.destroy(() => res.redirect('/login'));
        }
        req.session.usuario = dadosSessao(u);
        req.session.ultimoPing = agora;
      }

      // Contador de mensagens não lidas (só em páginas, não nas chamadas da API)
      const ehApi = req.path.includes('/api/') || req.path.endsWith('/novas');
      if (req.method === 'GET' && (!ehApi || req.path === '/api/status')) {
        const [linha] = await db.select({ total: count() })
          .from(mensagensTable)
          .where(and(eq(mensagensTable.destinatarioId, sessao.usuarioId), isNull(mensagensTable.lidaEm)));
        res.locals.naoLidas = Number(linha?.total ?? 0);
      }
    }
    res.locals.usuario = req.session.usuario || null;
    res.locals.ehModerador = ehModerador(req.session.usuario);
    next();
  } catch (erro) {
    next(erro);
  }
}

// Bloqueia a rota para quem não está logado
export function exigirLogin(req, res, next) {
  if (req.session.usuario) return next();
  if (req.method === 'GET') req.session.voltarPara = req.originalUrl;
  if (req.accepts(['html', 'json']) === 'json') return res.status(401).json({ erro: 'Faça login.' });
  res.redirect('/login');
}

// Bloqueia ações (postar, conversar) para quem ainda não confirmou o e-mail
export function exigirVerificado(req, res, next) {
  const u = req.session.usuario;
  if (!u) return exigirLogin(req, res, next);
  if (u.verificado || u.cargo === 'admin') return next();
  const msg = 'Confirme seu e-mail para participar. Veja o aviso no topo da página.';
  if (req.accepts(['html', 'json']) === 'json') return res.status(403).json({ erro: msg });
  req.session.avisos = [...(req.session.avisos || []), { tipo: 'erro', texto: msg }];
  res.redirect(voltar(req));
}

// Caminho da página anterior (só do próprio site, para evitar redirecionar para fora)
export function voltar(req, padrao = '/'): string {
  try {
    const ref = new URL(req.get('Referrer') || '', `http://${req.get('host')}`);
    if (ref.host !== req.get('host')) return padrao;
    return ref.pathname + ref.search;
  } catch {
    return padrao;
  }
}

// Moderadores e administradores podem fixar/fechar tópicos, banir, apagar salas...
export function ehModerador(usuario): boolean {
  return !!usuario && (usuario.cargo === 'moderador' || usuario.cargo === 'admin');
}

// Express 4 não captura erros de funções async: este wrapper repassa o erro
export function rota(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

// Mensagens rápidas que aparecem no topo da próxima página ("Senha alterada!")
export function avisar(req, tipo: 'ok' | 'erro' | 'info', texto: string, link?: { url: string; texto: string }) {
  req.session.avisos = [...(req.session.avisos || []), { tipo, texto, link }];
}
