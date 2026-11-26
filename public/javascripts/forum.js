// Scripts do fórum (um arquivo só, guardado em cache pelo navegador)
(function () {
  'use strict';

  function $(sel, raiz) { return (raiz || document).querySelector(sel); }
  function $$(sel, raiz) { return Array.prototype.slice.call((raiz || document).querySelectorAll(sel)); }
  function escapar(t) {
    return String(t).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // --- Formulários que pedem confirmação (apagar, banir...) ---
  document.addEventListener('submit', function (ev) {
    var f = ev.target;
    if (f.dataset && f.dataset.confirmar && !window.confirm(f.dataset.confirmar)) ev.preventDefault();
  });

  // --- Troca de presença no cabeçalho: envia assim que escolhe ---
  $$('form[data-auto] select').forEach(function (sel) {
    sel.addEventListener('change', function () {
      sel.className = 'presenca-sel presenca-' + sel.value;
      sel.form.submit();
    });
  });

  // --- Barra de BBCode ---
  function inserir(caixa, antes, depois) {
    var ini = caixa.selectionStart, fim = caixa.selectionEnd;
    var sel = caixa.value.slice(ini, fim);
    caixa.value = caixa.value.slice(0, ini) + antes + sel + depois + caixa.value.slice(fim);
    caixa.focus();
    var pos = sel ? ini + antes.length + sel.length + depois.length : ini + antes.length;
    caixa.setSelectionRange(pos, pos);
  }

  $$('.editor-barra').forEach(function (barra) {
    var caixa = document.getElementById(barra.dataset.alvo);
    if (!caixa) return;
    barra.addEventListener('click', function (ev) {
      var b = ev.target.closest('button');
      if (!b) return;
      if (b.dataset.smile) return inserir(caixa, ' ' + b.dataset.smile + ' ', '');
      var tag = b.dataset.tag;
      if (tag === 'url') {
        var url = window.prompt('Endereço do link (https://...)', 'https://');
        if (!url) return;
        return inserir(caixa, '[url=' + url + ']', '[/url]');
      }
      if (tag === 'img') {
        var img = window.prompt('Endereço da imagem (https://...)', 'https://');
        if (!img) return;
        return inserir(caixa, '[img]' + img, '[/img]');
      }
      inserir(caixa, '[' + tag + ']', '[/' + tag + ']');
    });
  });

  // --- Botão "Citar" nos tópicos ---
  $$('.citar').forEach(function (link) {
    link.addEventListener('click', function () {
      var caixa = document.getElementById('conteudo');
      if (!caixa) return;
      var texto = link.dataset.texto.replace(/\[quote[^\]]*\][\s\S]*?\[\/quote\]\n?/g, '').trim();
      caixa.value += '[quote=' + link.dataset.nome + ']' + texto + '[/quote]\n';
      caixa.focus();
    });
  });

  // --- Contador de mensagens não lidas no cabeçalho (atualiza a cada 30s) ---
  var badge = document.getElementById('badge-msg');
  var tituloOriginal = document.title;
  function atualizarBadge(n) {
    if (!badge) return;
    badge.textContent = n;
    badge.hidden = !n;
    document.title = (n ? '(' + n + ') ' : '') + tituloOriginal;
  }
  if (badge) {
    atualizarBadge(Number(badge.textContent) || 0);
    setInterval(function () {
      if (document.hidden) return;
      fetch('/api/status', { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) { if (d) atualizarBadge(d.naoLidas); })
        .catch(function () {});
    }, 30000);
  }

  // --- Chat (mensagens privadas e salas) ---
  var janela = $('[data-chat]');
  if (!janela) return;

  var lista = $('[data-lista]', janela);
  var form = $('[data-form]', janela);
  var caixa = $('textarea', form);
  var erroEl = $('[data-erro]', janela);
  var ultimo = Number(janela.dataset.ultimo) || 0;
  var urlApagar = janela.dataset.apagar;
  var buscando = false;
  var intervalo = 3000;

  function pertoDoFim() {
    return lista.scrollHeight - lista.scrollTop - lista.clientHeight < 80;
  }
  function rolarParaFim() { lista.scrollTop = lista.scrollHeight; }
  rolarParaFim();

  function adicionar(m) {
    if (m.id <= ultimo && $('[data-id="' + m.id + '"]', lista)) return;
    var vazio = $('[data-vazio]', lista);
    if (vazio) vazio.remove();
    var div = document.createElement('div');
    div.className = 'msg nova' + (m.minha ? ' msg-minha' : '');
    div.dataset.id = m.id;
    div.innerHTML =
      '<span class="msg-hora" title="' + escapar(m.data) + '">[' + escapar(m.hora) + ']</span> ' +
      '<b class="msg-autor' + (m.autorCargo ? ' cargo-' + escapar(m.autorCargo) : '') + '">&lt;' + escapar(m.autorNome) + '&gt;</b> ' +
      '<span class="msg-texto">' + m.html + '</span>' +
      (m.podeApagar && urlApagar ? '<button type="button" class="msg-apagar" data-apagar-id="' + m.id + '" title="Apagar">×</button>' : '');
    var fim = document.getElementById('fim');
    lista.insertBefore(div, fim);
    ultimo = Math.max(ultimo, m.id);
  }

  function buscarNovas() {
    if (buscando) return;
    buscando = true;
    fetch(janela.dataset.novas + '?depois=' + ultimo, { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d.erro) { erroEl.textContent = d.erro; return; }
        var colar = pertoDoFim();
        (d.mensagens || []).forEach(adicionar);
        if (colar && d.mensagens && d.mensagens.length) rolarParaFim();
        if (d.status) {
          var st = $('[data-status-outro]');
          if (st) { st.textContent = d.status.texto; st.className = 'estado estado-' + d.status.estado; }
        }
        if (d.presentes) {
          var ul = $('[data-presentes]');
          if (ul) ul.innerHTML = d.presentes.map(function (p) { return '<li>' + p.avatarHtml + ' ' + escapar(p.nome) + '</li>'; }).join('');
        }
        erroEl.textContent = '';
      })
      .catch(function () { erroEl.textContent = 'Sem conexão… tentando de novo.'; })
      .then(function () { buscando = false; });
  }

  // Atualiza a cada 3s com a aba aberta e a cada 15s com a aba em segundo plano
  function agendar() {
    setTimeout(function () { buscarNovas(); agendar(); }, document.hidden ? 15000 : intervalo);
  }
  agendar();
  document.addEventListener('visibilitychange', function () { if (!document.hidden) buscarNovas(); });

  // Enviar sem recarregar a página
  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var texto = caixa.value.trim();
    if (!texto) return;
    var botao = $('button[type=submit]', form);
    botao.disabled = true;
    fetch(form.action, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ conteudo: texto }),
    })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d.erro) { erroEl.textContent = d.erro; return; }
        caixa.value = '';
        erroEl.textContent = '';
        adicionar(d.mensagem);
        rolarParaFim();
      })
      .catch(function () { erroEl.textContent = 'Não foi possível enviar. Tente de novo.'; })
      .then(function () { botao.disabled = false; caixa.focus(); });
  });

  // Enter envia; Shift+Enter quebra a linha
  caixa.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && !ev.shiftKey) {
      ev.preventDefault();
      form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true }));
    }
  });

  // Apagar mensagem da sala
  lista.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-apagar-id]');
    if (!b || !urlApagar || !window.confirm('Apagar esta mensagem?')) return;
    fetch(urlApagar + b.dataset.apagarId + '/apagar', {
      method: 'POST', headers: { Accept: 'application/json' }, credentials: 'same-origin',
    })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d.ok) b.closest('.msg').remove();
        else erroEl.textContent = d.erro || 'Não foi possível apagar.';
      });
  });
})();
