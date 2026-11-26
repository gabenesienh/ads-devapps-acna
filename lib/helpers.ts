// Funções auxiliares usadas nas rotas e nas views (EJS)

const FUSO = 'America/Sao_Paulo';

// Formata uma data como "hoje, 14:31", "ontem, 22:40" ou "29/09/2026"
export function formatarData(data: Date | string | null | undefined): string {
  if (!data) return '';
  const d = new Date(data);
  const dia = (x: Date) => x.toLocaleDateString('pt-BR', { timeZone: FUSO });
  const hora = d.toLocaleTimeString('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit' });

  const hoje = new Date();
  const ontem = new Date(hoje.getTime() - 24 * 60 * 60 * 1000);
  if (dia(d) === dia(hoje)) return `hoje, ${hora}`;
  if (dia(d) === dia(ontem)) return `ontem, ${hora}`;
  return dia(d);
}

// Só a hora: "14:31" (usado nos chats)
export function formatarHora(data: Date | string): string {
  return new Date(data).toLocaleTimeString('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit' });
}

// Formata "set/2026"
export function formatarMesAno(data: Date | string): string {
  const d = new Date(data);
  const mes = d.toLocaleDateString('pt-BR', { month: 'short', timeZone: FUSO }).replace('.', '');
  return `${mes}/${d.getFullYear()}`;
}

// "agora mesmo", "há 5 min", "há 3 h", "há 2 dias"
export function tempoRelativo(data: Date | string | null | undefined): string {
  if (!data) return 'nunca';
  const seg = Math.max(0, (Date.now() - new Date(data).getTime()) / 1000);
  if (seg < 60) return 'agora mesmo';
  if (seg < 3600) return `há ${Math.floor(seg / 60)} min`;
  if (seg < 86400) return `há ${Math.floor(seg / 3600)} h`;
  const dias = Math.floor(seg / 86400);
  return dias === 1 ? 'há 1 dia' : `há ${dias} dias`;
}

// Data recente (menos de 24h)? Usado para a etiqueta "NOVO!"
export function ehNovo(data: Date | string | null | undefined): boolean {
  return !!data && Date.now() - new Date(data).getTime() < 24 * 60 * 60 * 1000;
}

// Formata números: 2341 -> "2.341"
export function numero(n: number): string {
  return Number(n || 0).toLocaleString('pt-BR');
}

// Contador de visitas estilo anos 2000: 1234 -> "0001234"
export function contadorRetro(n: number, digitos = 7): string {
  return String(Math.max(0, Number(n) || 0)).padStart(digitos, '0');
}

export function escaparHtml(texto: string): string {
  return String(texto ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ---------------------------------------------------------------------------
// Avatares, cores e presença
// ---------------------------------------------------------------------------

// Opções que o usuário pode escolher no perfil (validadas no servidor)
export const AVATARES = ['👾', '🤖', '🐱', '🐶', '🦊', '🐸', '🐧', '🦉', '🐲', '👻', '🎮', '🕹️', '💾', '📼', '🎸', '🍕', '⚽', '🌵', '🚀', '🌙', '🧙', '🦖', '🐢', '🎧'];
export const HUMORES = ['😀', '😎', '🤓', '😴', '🤔', '😤', '🥳', '😢', '🤩', '😇', '🤒', '☕', '🎵', '💻', '📚', '🎮'];
export const CORES = ['#c0392b', '#16a085', '#8e44ad', '#2980b9', '#d35400', '#27ae60', '#2c3e50', '#b03a76', '#7f8c8d', '#c27c0e', '#0f6e8c', '#5b4b8a'];
export const PRESENCAS = ['disponivel', 'ausente', 'ocupado', 'invisivel'];

// Quanto tempo depois da última ação o usuário ainda conta como online
export const ONLINE_MS = 5 * 60 * 1000;

// Cor fixa do avatar de cada usuário (baseada no id) quando ele não escolheu uma
export function corAvatar(id: number, cor?: string | null): string {
  if (cor && /^#[0-9a-fA-F]{6}$/.test(cor)) return cor;
  return CORES[Math.abs(id || 0) % 8];
}

// Primeira letra do nome, em maiúscula
export function inicial(nome: string): string {
  return (nome || '?').charAt(0).toUpperCase();
}

type UsuarioVisivel = {
  usuarioId: number;
  nome: string;
  avatar?: string | null;
  cor?: string | null;
  ultimoAcessoEm?: Date | string | null;
  presenca?: string | null;
};

// Estado que os OUTROS veem: disponivel, ausente, ocupado ou offline.
// Quem escolheu "invisível" aparece como offline.
export function estado(u: UsuarioVisivel | null | undefined): string {
  if (!u || !u.ultimoAcessoEm || u.presenca === 'invisivel') return 'offline';
  const online = Date.now() - new Date(u.ultimoAcessoEm).getTime() < ONLINE_MS;
  if (!online) return 'offline';
  return u.presenca === 'ausente' || u.presenca === 'ocupado' ? u.presenca : 'disponivel';
}

export function nomeEstado(e: string): string {
  return {
    disponivel: 'Online', ausente: 'Ausente', ocupado: 'Ocupado',
    invisivel: 'Invisível', offline: 'Offline',
  }[e] || 'Offline';
}

// HTML do avatar (emoji ou inicial) com bolinha de status opcional.
// tamanho: '' (30px), 'av-sm', 'av-lg', 'av-xl'
export function avatar(u: UsuarioVisivel | null | undefined, tamanho = '', comStatus = true): string {
  if (!u) return '';
  const conteudo = u.avatar && AVATARES.includes(u.avatar) ? u.avatar : escaparHtml(inicial(u.nome));
  const e = estado(u);
  const dot = comStatus ? `<i class="dot dot-${e}" title="${nomeEstado(e)}"></i>` : '';
  return `<span class="av-wrap"><span class="av ${tamanho}" style="background:${corAvatar(u.usuarioId, u.cor)}">${conteudo}</span>${dot}</span>`;
}

// ---------------------------------------------------------------------------
// BBCode: [b] [i] [u] [s] [quote] [code] [spoiler] [url] [img] [color] + smilies
// ---------------------------------------------------------------------------

const SMILIES: Record<string, string> = {
  ':)': '🙂', ':-)': '🙂', ':(': '🙁', ':D': '😄', ';)': '😉', ':P': '😛', ':p': '😛',
  ':O': '😮', ':o': '😮', 'xD': '😆', 'XD': '😆', ':S': '😖', ':|': '😐', 'B)': '😎',
  '&lt;3': '❤️', ':&#39;(': '😢', '^^': '😊', 'o/': '👋',
};
const regexSmilies = new RegExp(
  '(^|\\s|<br>)(' + Object.keys(SMILIES).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(?=\\s|$|<br>)',
  'g',
);

function trocarAteEstabilizar(html: string, regex: RegExp, troca: string): string {
  for (let i = 0; i < 10; i++) {
    const novo = html.replace(regex, troca);
    if (novo === html) break;
    html = novo;
  }
  return html;
}

// Transforma o texto da mensagem em HTML seguro.
export function renderizarConteudo(texto: string): string {
  let html = escaparHtml(String(texto || '').replace(/\u0000/g, ''));

  // [code] é separado antes para que nada dentro dele seja interpretado
  const codigos: string[] = [];
  html = html.replace(/\[code\]\n?([\s\S]*?)\[\/code\]\n?/gi, (_, c) => {
    codigos.push(c);
    return `\u0000${codigos.length - 1}\u0000`;
  });

  // Citações (resolve das mais internas para as mais externas)
  html = trocarAteEstabilizar(html,
    /\[quote=([^\]\n]{1,80})\]\n?((?:(?!\[quote)[\s\S])*?)\[\/quote\]\n?/gi,
    '<blockquote><b>$1 disse:</b><br>$2</blockquote>');
  html = trocarAteEstabilizar(html,
    /\[quote\]\n?((?:(?!\[quote)[\s\S])*?)\[\/quote\]\n?/gi,
    '<blockquote>$1</blockquote>');

  html = trocarAteEstabilizar(html, /\[b\]([\s\S]*?)\[\/b\]/gi, '<strong>$1</strong>');
  html = trocarAteEstabilizar(html, /\[i\]([\s\S]*?)\[\/i\]/gi, '<em>$1</em>');
  html = trocarAteEstabilizar(html, /\[u\]([\s\S]*?)\[\/u\]/gi, '<u>$1</u>');
  html = trocarAteEstabilizar(html, /\[s\]([\s\S]*?)\[\/s\]/gi, '<s>$1</s>');
  html = trocarAteEstabilizar(html,
    /\[color=(#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6}|[a-zA-Z]{3,15})\]([\s\S]*?)\[\/color\]/gi,
    '<span style="color:$1">$2</span>');
  html = trocarAteEstabilizar(html,
    /\[spoiler\]\n?([\s\S]*?)\[\/spoiler\]\n?/gi,
    '<details class="spoiler"><summary>Spoiler (clique para ver)</summary>$1</details>');

  // Links e imagens: só http/https (o texto já está escapado, então não há aspas soltas)
  html = html.replace(/\[url\](https?:\/\/[^\s\[\]<>]+?)\[\/url\]/gi,
    '<a href="$1" target="_blank" rel="nofollow noopener noreferrer">$1</a>');
  html = html.replace(/\[url=(https?:\/\/[^\s\[\]<>]+?)\]([\s\S]*?)\[\/url\]/gi,
    '<a href="$1" target="_blank" rel="nofollow noopener noreferrer">$2</a>');
  html = html.replace(/\[img\](https:\/\/[^\s\[\]<>]+?)\[\/img\]/gi,
    '<img class="bb-img" src="$1" alt="imagem" loading="lazy" referrerpolicy="no-referrer">');

  html = html.replace(/\n/g, '<br>');
  html = html.replace(/(<\/blockquote>|<\/details>)<br>/g, '$1');
  html = html.replace(regexSmilies, (_, antes, s) => `${antes}<span class="smile">${SMILIES[s]}</span>`);

  // Devolve os blocos de código
  html = html.replace(/\u0000(\d+)\u0000/g, (_, i) => `<pre class="bb-code"><code>${codigos[Number(i)]}</code></pre>`);
  return html;
}

// Texto curto sem BBCode (para prévias)
export function resumo(texto: string, max = 80): string {
  const limpo = String(texto || '')
    .replace(/\[quote[^\]]*\][\s\S]*?\[\/quote\]/gi, '')
    .replace(/\[\/?[a-z]+(=[^\]]*)?\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return limpo.length > max ? limpo.slice(0, max - 1) + '…' : limpo;
}

// Nome do cargo para exibir
export function nomeCargo(cargo: string): string {
  return { membro: 'Membro', moderador: 'Moderador', admin: 'Administrador' }[cargo] || 'Membro';
}

// "Patente" retrô baseada no número de mensagens
export function patente(mensagens: number): { nome: string; estrelas: number } {
  const n = Number(mensagens) || 0;
  if (n >= 1000) return { nome: 'Lenda do Fórum', estrelas: 5 };
  if (n >= 300) return { nome: 'Veterano', estrelas: 4 };
  if (n >= 100) return { nome: 'Frequentador', estrelas: 3 };
  if (n >= 25) return { nome: 'Membro Ativo', estrelas: 2 };
  if (n >= 5) return { nome: 'Novato', estrelas: 1 };
  return { nome: 'Recém-chegado', estrelas: 0 };
}

// Calcula a paginação a partir do número da página (?pagina=2)
export function paginar(paginaQuery: any, total: number, porPagina: number) {
  const totalPaginas = Math.max(1, Math.ceil(total / porPagina));
  let pagina = parseInt(paginaQuery, 10) || 1;
  pagina = Math.min(Math.max(pagina, 1), totalPaginas);
  return { pagina, totalPaginas, offset: (pagina - 1) * porPagina, porPagina, total };
}
