require('dotenv/config');
var createError = require('http-errors');
var express = require('express');
var path = require('path');
var cookieParser = require('cookie-parser');
var lessMiddleware = require('less-middleware');
var logger = require('morgan');
var session = require('express-session');
var compression = require('compression');

var helpers = require('./lib/helpers');
var auth = require('./lib/auth');
var { StoreBanco } = require('./lib/sessao');
var { emailConfigurado } = require('./lib/email');
var { turnstileAtivo, turnstileSiteKey } = require('./lib/turnstile');

var indexRouter = require('./routes/index');
var usersRouter = require('./routes/users');
var authRouter = require('./routes/auth');
var forumRouter = require('./routes/forum');
var contaRouter = require('./routes/conta');
var mensagensRouter = require('./routes/mensagens');
var chatRouter = require('./routes/chat');

var app = express();
var producao = app.get('env') === 'production';

// No Render o site fica atrás de um proxy (necessário para https e req.ip)
app.set('trust proxy', 1);

// view engine setup
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');

app.use(compression());
app.use(logger(producao ? 'tiny' : 'dev'));
app.use(express.json({ limit: '50kb' }));
app.use(express.urlencoded({ extended: false, limit: '50kb' }));
app.use(cookieParser());
app.use(lessMiddleware(path.join(__dirname, 'public')));
// Arquivos estáticos com cache (o ?v= nos links força a atualização quando mudam)
app.use(express.static(path.join(__dirname, 'public'), { maxAge: producao ? '7d' : 0 }));

// Sessão: mantém o usuário logado entre as páginas (guardada no banco)
app.use(session({
  store: new StoreBanco(),
  secret: process.env.SESSION_SECRET || 'acna-segredo-de-desenvolvimento',
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 dias
    httpOnly: true,
    sameSite: 'lax',
    secure: producao,
  },
}));

// Versão dos arquivos estáticos (muda a cada vez que o servidor inicia)
var versao = Date.now().toString(36);

// Variáveis disponíveis em todas as views
app.use(function(req, res, next) {
  res.locals.appNome = process.env.APP_NOME || 'Fórum Nostálgico';
  res.locals.caminho = req.path;
  res.locals.h = helpers;
  res.locals.versao = versao;
  res.locals.naoLidas = 0;
  res.locals.usuario = null;
  res.locals.ehModerador = false;
  res.locals.emailConfigurado = emailConfigurado;
  res.locals.turnstileSiteKey = turnstileAtivo ? turnstileSiteKey : '';
  var tema = req.cookies.tema;
  res.locals.tema = ['classico', 'terminal', 'vaporwave'].includes(tema) ? tema : 'classico';
  // Avisos de uma página para a outra ("Perfil atualizado!")
  res.locals.avisos = req.session.avisos || [];
  if (req.session.avisos) delete req.session.avisos;
  next();
});

// Usuário logado + presença (online) + mensagens não lidas
app.use(auth.carregarUsuario);

app.use('/', indexRouter);
app.use('/', authRouter);
app.use('/', forumRouter);
app.use('/users', usersRouter);
app.use('/conta', contaRouter);
app.use('/mensagens', mensagensRouter);
app.use('/chat', chatRouter);

// catch 404 and forward to error handler
app.use(function(req, res, next) {
  next(createError(404, 'Página não encontrada'));
});

// error handler
app.use(function(err, req, res, next) {
  // set locals, only providing error in development
  res.locals.message = err.message;
  res.locals.error = req.app.get('env') === 'development' ? err : {};
  if (!err.status || err.status >= 500) console.error(err);

  // Garante as variáveis do layout mesmo se o erro aconteceu antes delas existirem
  res.locals.h = res.locals.h || helpers;
  res.locals.appNome = res.locals.appNome || process.env.APP_NOME || 'Fórum Nostálgico';
  res.locals.versao = res.locals.versao || versao;
  res.locals.tema = res.locals.tema || 'classico';
  res.locals.avisos = res.locals.avisos || [];
  res.locals.naoLidas = res.locals.naoLidas || 0;
  if (res.locals.usuario === undefined) res.locals.usuario = null;
  if (res.locals.ehModerador === undefined) res.locals.ehModerador = false;

  res.status(err.status || 500);
  if (req.accepts(['html', 'json']) === 'json') return res.json({ erro: err.message });
  res.render('error', { titulo: 'Erro' });
});

module.exports = app;
