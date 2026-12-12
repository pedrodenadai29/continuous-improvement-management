// PRIMEIRA LINHA ABSOLUTA
history.scrollRestoration = 'manual';
window.scrollTo(0, 0);

// Aguarda config.js estar disponível
if (!window.ENV || !window.ENV.SUPABASE_URL) {
  console.error('❌ config.js não carregado! Verifique se o arquivo existe na mesma pasta do index.html');
}

const SUPABASE_URL = window.ENV?.SUPABASE_URL || '';
const SUPABASE_KEY = window.ENV?.SUPABASE_KEY || '';

const { createClient } = supabase;
const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

// ─── MOTIVOS PADRÃO POR STATUS ───────────────────────────────────────────────
const STATUS_MOTIVOS_PADRAO = {
  'Aguardando aprovação':   'Melhoria sendo avaliada pelo gerente de auditoria.',
  'APROVADO':               'Melhoria aprovada e validada pelo gerente de auditoria.',
  'Em Implantação':         'Implementação da melhoria em progresso.',
  'REPROVADO':              'Melhoria não atende aos critérios necessários.',
};

// ============================================================
// ESTADO GLOBAL
// ============================================================
const STATE = {
  data: [],
  pontosData: [],
  currentPage: 1,
  rowsPerPage: 20,
  currentProfile: 'analista',
  userEmail: '',
  userName: '',
  userRole: '',
  metas: JSON.parse(localStorage.getItem('metas') ?? '[]'),
  logs: [],
  uploadHistory: JSON.parse(localStorage.getItem('uploadHistory') ?? '[]'),
  charts: {},
  darkTheme: false,
  selectedRole: 'analista',
  supabaseOk: false,
  profileReady: false,
  agFilters: { centro: '', ano: '', mes: '' },
  rendered: new Set(),
  metaNotificada: new Set(),
  agRendered: new Set(),
  agDataSnapshot: {}
};

// ============================================================
// CONSTANTES GLOBAIS
// ============================================================
const ANALYTICS_CHARTS = [
  'roi-faixa', 'roi-top10', 'roi-acumulado', 'acumulado',
  'roi-classe', 'eficiencia-colab', 'pareto', 'conversao',
  'abc', 'secundaria', 'produtividade', 'top-volume', 'diasemana',
  'scatter-centro'
];

const MESES_NOME = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho',
                    'Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const MESES_ABR  = ['Jan','Fev','Mar','Abr','Mai','Jun',
                    'Jul','Ago','Set','Out','Nov','Dez'];

const STATUS_OPTS = ['Aguardando aprovação','APROVADO','Em Implantação','REPROVADO'];

let rankingShowAll  = false;
let benchMode       = 'grouped';
let mesExpandido    = null;
let heatmapNivel    = 'anos';
let lastNotifiedEmail = null;

const metaMesSelecionado = {};

function isAnalista()  { return STATE.currentProfile === 'analista'; }
function isGerente()   { return STATE.currentProfile === 'gerente'; }
function isAuditoria() { return ['gerente_auditoria', 'gerenteauditoria'].includes(STATE.currentProfile); }
function isLogado()    { return isGerente() || isAuditoria(); }
function podeEditar()  { return isLogado(); }
function podeAudit()   { return isAuditoria(); }

// ============================================================
// HEARTBEAT — logout por inatividade com aviso persistente
// ============================================================
const SESSIONKEY = 'sb-session-active';
const SESSIONTAB = 'tab-alive';
const HEARTBEAT_MS = 30000;
const MAX_INATIVO_MS = 30 * 60 * 1000;      // 30 minutos
const WARNING_INATIVO_MS = 5 * 60 * 1000;   // avisa nos últimos 5 min

let heartbeatIntervalId = null;
let inactivityCheckIntervalId = null;
let inactivityWarningShown = false;
let inactivityLogoutInProgress = false;

function getLastSessionActivity() {
  const raw = localStorage.getItem(SESSIONKEY);
  const ts = raw ? parseInt(raw, 10) : 0;
  return Number.isFinite(ts) ? ts : 0;
}

function buildIdleAlertBox({ id, title, message, detail, icon, bg, color, border }) {
  let box = document.getElementById(id);

  if (!box) {
    box = document.createElement('div');
    box.id = id;
    box.setAttribute('role', 'alert');
    box.setAttribute('aria-live', 'assertive');
    box.style.cssText = `
      position: fixed;
      top: 18px;
      right: 18px;
      z-index: 99999;
      max-width: 420px;
      width: calc(100vw - 32px);
      border-radius: 14px;
      box-shadow: 0 14px 34px rgba(0,0,0,.18);
      padding: 14px 16px;
      font: 600 14px/1.45 Inter, sans-serif;
      transform: translateY(0);
      opacity: 1;
    `;
    document.body.appendChild(box);
  }

  box.style.background = bg;
  box.style.color = color;
  box.style.border = `1px solid ${border}`;
  box.innerHTML = `
    <div style="display:flex; align-items:flex-start; gap:10px;">
      <div style="font-size:18px; line-height:1;">${icon}</div>
      <div>
        <div style="font-weight:800; margin-bottom:4px;">${title}</div>
        <div>${message}</div>
        ${detail ? `<div style="margin-top:6px; font-size:12px; opacity:.85;">${detail}</div>` : ''}
      </div>
    </div>
  `;

  return box;
}

function showPersistentIdleWarning() {
  buildIdleAlertBox({
    id: 'idle-warning-banner',
    icon: '⚠️',
    title: 'Inatividade detectada',
    message: 'Você será desconectado em até 5 minutos se não houver interação com a tela.',
    detail: 'Mova o mouse, clique, role a página ou pressione uma tecla para continuar logado.',
    bg: '#fff4e5',
    color: '#7a4b00',
    border: '#f0b35f'
  });
}

function hidePersistentIdleWarning() {
  document.getElementById('idle-warning-banner')?.remove();
}

function showPersistentLogoutNotice() {
  buildIdleAlertBox({
    id: 'idle-logout-banner',
    icon: '🔒',
    title: 'Sessão encerrada por inatividade',
    message: 'Você ficou 30 minutos sem interação e foi desconectado por segurança.',
    detail: 'Faça login novamente para continuar utilizando o sistema.',
    bg: '#fdecec',
    color: '#7a1f1f',
    border: '#e59a9a'
  });
}

function hidePersistentLogoutNotice() {
  document.getElementById('idle-logout-banner')?.remove();
}

function resetIdleWarningsImmediately() {
  inactivityWarningShown = false;
  hidePersistentIdleWarning();
}

function markSessionAlive() {
  localStorage.setItem(SESSIONKEY, Date.now().toString());
  sessionStorage.setItem(SESSIONTAB, '1');
}

// some imediatamente ao primeiro sinal visual de atividade
function handleImmediateUserActivity() {
  resetIdleWarningsImmediately();
}

// grava atividade com debounce para evitar excesso de escrita
const _heartbeatHandler = debounce(() => {
  markSessionAlive();
}, 1000);

async function logoutByInactivity() {
  if (inactivityLogoutInProgress) return;
  inactivityLogoutInProgress = true;

  try {
    hidePersistentIdleWarning();
    showPersistentLogoutNotice();
    addLog('Logout por inatividade', 'Sessão encerrada após 30 minutos sem atividade');

    stopHeartbeat(true);

    try {
      await sb.auth.signOut();
    } catch (_) {}

    lastNotifiedEmail = null;
    STATE.currentProfile = 'analista';
    STATE.userEmail = '';
    STATE.userRole = '';
    STATE.profileReady = false;
    updateProfileUI();
    renderMetas();

    const btn = document.getElementById('btn-do-login');
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Entrar';
    }

    openModal('login-modal');
  } finally {
    inactivityLogoutInProgress = false;
  }
}

function checkSessionInactivity() {
  if (!isLogado()) return;

  const lastSeen = getLastSessionActivity();
  if (!lastSeen) return;

  const idleMs = Date.now() - lastSeen;
  const remainingMs = MAX_INATIVO_MS - idleMs;

  if (remainingMs <= WARNING_INATIVO_MS && remainingMs > 0) {
    inactivityWarningShown = true;
    showPersistentIdleWarning();
  }

  if (idleMs >= MAX_INATIVO_MS) {
    void logoutByInactivity();
  }
}

function startHeartbeat() {
  stopHeartbeat(false);
  hidePersistentLogoutNotice();
  markSessionAlive();

  heartbeatIntervalId = setInterval(() => {
    markSessionAlive();
  }, HEARTBEAT_MS);

  inactivityCheckIntervalId = setInterval(() => {
    checkSessionInactivity();
  }, 15000);

  ['mousemove', 'click', 'keydown', 'scroll', 'input', 'change'].forEach(ev => {
    document.addEventListener(ev, handleImmediateUserActivity, { passive: true });
    document.addEventListener(ev, _heartbeatHandler, { passive: true });
  });
}

function stopHeartbeat(clearSession = false) {
  ['mousemove', 'click', 'keydown', 'scroll', 'input', 'change'].forEach(ev => {
    document.removeEventListener(ev, handleImmediateUserActivity);
    document.removeEventListener(ev, _heartbeatHandler);
  });

  if (heartbeatIntervalId) {
    clearInterval(heartbeatIntervalId);
    heartbeatIntervalId = null;
  }

  if (inactivityCheckIntervalId) {
    clearInterval(inactivityCheckIntervalId);
    inactivityCheckIntervalId = null;
  }

  inactivityWarningShown = false;
  inactivityLogoutInProgress = false;
  hidePersistentIdleWarning();

  if (clearSession) {
    localStorage.removeItem(SESSIONKEY);
    sessionStorage.removeItem(SESSIONTAB);
  }
}

// ============================================================
// INIT
// ============================================================
window.addEventListener('DOMContentLoaded', async () => {
  window.scrollTo(0, 0);

  window.addEventListener('online', () => {
    toast('🌐 Conexão restaurada — sincronizando...', 'success');
    if (STATE.supabaseOk) loadFromSupabase();
    setSbStatus('online');
  });

  window.addEventListener('offline', () => {
    toast('📴 Sem internet — modo offline ativo. Dados locais disponíveis.', 'warning');
    setSbStatus('offline');
  });

  // ── Intro Screen ─────────────────────────────────────────
  const introScreen = document.getElementById('intro-screen');
  const introBar = document.getElementById('intro-bar');
  const isMobile = window.matchMedia('(max-width: 768px)').matches;

  if (introScreen && introBar) {
    setTimeout(() => {
      void introScreen.offsetWidth;
      introScreen.classList.add('active');
      introBar.style.width = '100%';
    }, 50);

    setTimeout(() => {
      if (isMobile) {
        introScreen.style.opacity = '0';
      } else {
        introScreen.style.opacity = '0';
        introScreen.style.pointerEvents = 'none';
      }
    }, isMobile ? 1800 : 3000);

    setTimeout(() => {
      introScreen.parentNode?.removeChild(introScreen);
    }, isMobile ? 2200 : 3600);
  }

  // ── Heartbeat NÃO inicia antes da sessão ser validada ──
  showSkeletons();
  renderLogs();
  renderUploadHistory();
  updateProfileUI();
  await initSupabase();

}); // ← fecha DOMContentLoaded

async function initSupabase() {
  setSbStatus('connecting');

  try {
    STATE.supabaseOk = true;
    setSbStatus('online');

    // Restaura sessão + carrega dados em paralelo
    const [{ data: { session } }] = await Promise.all([
      sb.auth.getSession(),
      loadFromSupabase()
    ]);

    if (session) {
      // ── Verifica inatividade AQUI, com sessão já confirmada ──
      const lastSeen = getLastSessionActivity();
      const idleMs = lastSeen ? Date.now() - lastSeen : 0;

      if (lastSeen && idleMs >= MAX_INATIVO_MS) {
        await sb.auth.signOut();
        stopHeartbeat(true);
        openModal('login-modal');
        return;
      }

      await applySession(session);
      startHeartbeat();
    } else {
      // Sem sessão ativa — abre modal de login
      stopHeartbeat(false);
      openModal('login-modal');
    }

  } catch (e) {
    // Trata token de refresh inválido (sessão antiga quebrada)
    if (e?.message?.includes('Refresh Token')) {
      try { await sb.auth.signOut(); } catch (_) {}
    }

    setSbStatus('offline');
    STATE.supabaseOk = false;
    console.warn('Supabase offline — modo local ativo', e.message);

    // Offline: verifica se havia sessão local para não pedir login desnecessário
    stopHeartbeat(false);
    openModal('login-modal');
  }

  sb.auth.onAuthStateChange(async (event, session) => {
    if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
      if (session?.user?.email) {
        await applySession(session);
        startHeartbeat();

        if (event === 'SIGNED_IN' && session.user.email !== (lastNotifiedEmail ?? null)) {
          lastNotifiedEmail = session.user.email ?? null;
          toast(`Login realizado como ${session.user.email}`, 'success');
          addLog('Login Supabase', session.user.email);
          renderMetas();
        }
      }
    }

    if (event === 'SIGNED_OUT') {
      stopHeartbeat(true);
      lastNotifiedEmail = null;
      STATE.currentProfile = 'analista';
      STATE.userEmail = '';
      STATE.userRole = '';
      STATE.profileReady = false;
      updateProfileUI();
      renderMetas();
    }
  });

  setTimeout(() => { _authInitialized = true; }, 1500);
}

async function applySession(session) {
  STATE.userEmail = session.user.email || '';
  STATE.userName = '';
  STATE.profileReady = false;

  try {
    const { data, error } = await sb
      .from('profiles')
      .select('role, nome, email')
      .eq('id', session.user.id)
      .single();

    if (error || !data) throw new Error('Perfil não encontrado.');

    STATE.userRole = data.role || 'analista';
    STATE.currentProfile = data.role || 'analista';
    STATE.userName = (data.nome || '').trim();
  } catch (e) {
    console.warn('Erro ao buscar perfil:', e.message);
    if (!STATE.currentProfile) STATE.currentProfile = 'analista';
    STATE.userRole = STATE.currentProfile;
    STATE.userName = '';
  } finally {
    STATE.profileReady = true;
    updateProfileUI();
    closeModal('login-modal');
  }
}

function setSbStatus(state) {
  const dot = document.getElementById('sb-dot');
  const lbl = document.getElementById('sb-label');
  dot.className = 'sb-dot ' + state;
  lbl.textContent = state === 'online' ? 'Online'
                  : state === 'offline' ? 'Modo Local'
                  : 'Conectando...';
}

function showSkeletons() {
  document.querySelectorAll('.kpi-value, .kpi-label').forEach(el => el.classList.add('skeleton'));
  document.getElementById('badge-melhorias').textContent = '...';
}

function hideSkeletons() {
  document.querySelectorAll('.skeleton').forEach(el => el.classList.remove('skeleton'));
}

// =============================================
// CACHE VERSIONADO — incrementar ao mudar estrutura de dados
// =============================================
const CACHE_VERSION = 'v1';

function saveAppCache() {
  try {
    sessionStorage.setItem('app_cache', JSON.stringify({
      _v:        CACHE_VERSION,
      data:      STATE.data,
      pontosData: STATE.pontosData,
      metas:     STATE.metas,
      excluidos: STATE.excluidos
    }));
  } catch (e) {
    // sessionStorage cheio (~5MB) — limpa silenciosamente
    sessionStorage.removeItem('app_cache');
  }
}

function loadAppCache() {
  try {
    const raw = sessionStorage.getItem('app_cache');
    if (!raw) return null;
    const c = JSON.parse(raw);
    if (c._v !== CACHE_VERSION) {
      sessionStorage.removeItem('app_cache'); // versão antiga — descarta
      return null;
    }
    return c;
  } catch {
    sessionStorage.removeItem('app_cache');
    return null;
  }
}

async function loadFromSupabase() {
  try {
    const cached = loadAppCache();

    if (cached) {
      if (cached.data) {
        STATE.data = cached.data.map(r => ({
          ...r,
          data: parseDate(r.data),
          verifEficacia: parseDate(r.verifEficacia)
        }));
      }

      if (cached.excluidos) STATE.excluidos = cached.excluidos;
      if (cached.pontosData) STATE.pontosData = cached.pontosData;
      renderRanking();

      if (cached.metas) STATE.metas = cached.metas;

      if (STATE.data.length) {
        document.getElementById('badge-melhorias').textContent = STATE.data.length;
        populateFilters();
        renderDashboard();
        STATE.rendered.add('dashboard');
        atualizarBadgePendentes();
      }

      hideSkeletons();
    }

    const [
      { data: mel },
      { data: pts },
      { data: mts },
      { data: hist },
      { data: excl },
      { data: logsData, error: logsError }
    ] = await Promise.all([
      sb.from('melhorias').select('*').order('data_melhoria', { ascending: false }),
      sb.from('colaborador_pontos').select('*').order('total', { ascending: false }),
      sb.from('metas').select('*'),
      sb.from('uploads').select('*').order('created_at', { ascending: false }).limit(10),
      sb.from('ranking_excluidos').select('*').order('created_at', { ascending: false }),
      sb.from('logs').select('*').order('time', { ascending: false }).limit(200)
    ]);

    if (logsError) {
      console.warn('Erro ao carregar logs do Supabase:', logsError.message);
    } else {
      STATE.logs = (logsData || []).map(r => ({
        time: r.time,
        user: r.user || 'Analista',
        action: r.action,
        details: r.details,
        profile: r.profile
      }));
      renderLogs();
    }

    if (excl) {
      STATE.excluidos = excl.map(r => ({
        autor: r.autor,
        motivo: r.motivo
      }));
    } else {
      STATE.excluidos = STATE.excluidos || [];
    }

    atualizarBadgeExcluidos();

    let precisaRenderDash = false;

    if (mel && mel.length) {
      const novoData = mel.map(r => ({
        id: r.id,
        centro: r.centro_fabril,
        data: r.data_melhoria ? new Date(`${r.data_melhoria}T00:00:00`) : null,
        nr: r.nr,
        titulo: r.titulo,
        setor: r.setor,
        autor: r.autor,
        matricula: r.matricula,
        classePrimaria: r.classe_primaria,
        classeSecundaria: r.classe_secundaria,
        analiseFinanceira: r.analise_financeira || 'Não',
        economia: parseFloat(r.economia_ano || 0),
        pontos: parseInt(r.pontos_gerados || 0),
        status: r.status_melhoria,
        motivoStatus: r.motivo_status || STATUS_MOTIVOS_PADRAO?.[r.status_melhoria] || '',
        verifEficacia: r.verif_eficacia ? new Date(`${r.verif_eficacia}T00:00:00`) : null,
        statusEficacia: r.status_eficacia,
        link: r.link_arquivo,
        descricaoAntes: r.descricao_antes,
        descricaoDepois: r.descricao_depois,
        fotoAntesUrl: r.foto_antes_url,
        fotoDepoisUrl: r.foto_depois_url,
        lancadoPor: r.lancado_por || ''
      }));

      const mudouMel =
        novoData.length !== STATE.data.length ||
        novoData[0]?.nr !== STATE.data[0]?.nr;

      STATE.data = novoData;
      document.getElementById('badge-melhorias').textContent = STATE.data.length;
      populateFilters();
      atualizarBadgePendentes();

      if (mudouMel) {
        precisaRenderDash = true;
        STATE.agRendered.clear();
        STATE.agDataSnapshot = null;
        STATE.agHtmlCache = null;
      }
    }

    if (pts && pts.length) {
      const novosPontos = pts.map(p => ({
        autor: p.autor,
        pontosMelhorias: parseFloat(p.pontos_melhorias || 0),
        pontosAnoAnt: parseFloat(p.pontos_ano_anterior || 0),
        pontosExtras: parseFloat(p.pontos_extras || 0),
        pontosResgatados: parseFloat(p.pontos_resgatados || 0),
        total: parseFloat(p.total || 0)
      }));

      const mudouPts =
        novosPontos.length !== STATE.pontosData.length ||
        novosPontos[0]?.total !== STATE.pontosData[0]?.total;

      STATE.pontosData = novosPontos;

      if (mudouPts) renderRanking();
    }

    if (mts && mts.length) {
      const mudouMetas = JSON.stringify(mts) !== JSON.stringify(STATE.metas);
      STATE.metas = mts;
      if (mudouMetas) precisaRenderDash = true;
    }

    if (precisaRenderDash) {
      renderDashboard();
      STATE.rendered.add('dashboard');
    } else {
      STATE.rendered.add('dashboard');
    }

    hideSkeletons();

    if (hist) {
      STATE.uploadHistory = hist.map(h => {
        const rows = parseInt(h.total_melhorias || 0);
        const novos = parseInt(h.novos_registros || 0);
        const atualizados = Math.max(0, rows - novos);
        const rawDate = h.created_at || null;
        const dateObj = rawDate ? new Date(rawDate) : null;
        const date = dateObj && !isNaN(dateObj)
          ? dateObj.toLocaleString('pt-BR')
          : 'Data desconhecida';

        return {
          name: h.nome_arquivo || 'Arquivo',
          date,
          rows,
          novos,
          atualizados
        };
      });

      renderUploadHistory();
    }

    await carregarExcluidos();
    atualizarBadgeExcluidos();
    invalidatePages('melhorias', 'analytics', 'ranking', 'centros', 'metas', 'logs');
    saveAppCache();
  } catch (e) {
    hideSkeletons();
    console.warn('Erro ao carregar Supabase:', e.message);
  }
}

// ============================================================
// AUTH
// ============================================================
document.getElementById('user-card-btn').addEventListener('click', () => {
  if (isLogado()) {
    openLogoutModal();
  } else {
    openModal('login-modal');
  }
});

function selectRole(role) {
  STATE.selectedRole = role;

  document.getElementById('btn-analista')?.classList.toggle('selected', role === 'analista');
  document.getElementById('btn-gerencia')?.classList.toggle('selected', role === 'gerencia');
  document.getElementById('btn-lancar-melhoria')?.classList.toggle('selected', role === 'lancar-melhoria');

  const wrap = document.getElementById('gerencia-login-wrap');
  const btn = document.getElementById('btn-do-login');
  const err = document.getElementById('login-error');
  const email = document.getElementById('gerencia-email');
  const password = document.getElementById('gerencia-password');

  if (err) {
    err.style.display = 'none';
    err.textContent = '';
  }

  const precisaLoginGerencia = role === 'gerencia' || role === 'lancar-melhoria';

  if (wrap) {
    wrap.style.display = 'block';
    wrap.classList.toggle('is-open', precisaLoginGerencia);
    wrap.setAttribute('aria-hidden', precisaLoginGerencia ? 'false' : 'true');
  }

  if (precisaLoginGerencia) {
    if (btn) {
      btn.textContent =
        role === 'lancar-melhoria'
          ? '🚀 Lançar Melhoria'
          : '🔐 Entrar como Gerente';
    }

    requestAnimationFrame(() => {
      setTimeout(() => email?.focus(), 220);
    });

    return;
  }

  if (password) password.value = '';
  if (email) email.value = '';

  if (btn) btn.textContent = '✅ Entrar como Analista';
}

async function doLogin() {
  const err = document.getElementById('login-error');
  if (err) err.style.display = 'none';

  if (STATE.selectedRole === 'analista') {
    STATE.currentProfile = 'analista';
    STATE.userEmail = '';
    STATE.userRole = '';
    closeModal('login-modal');
    updateProfileUI();
    return;
  }

  const email = document.getElementById('gerencia-email')?.value.trim();
  const pwd = document.getElementById('gerencia-password')?.value;

  if (!email || !pwd) {
    if (err) {
      err.textContent = 'Preencha e-mail e senha.';
      err.style.display = 'block';
    }
    return;
  }

  const btn = document.getElementById('btn-do-login');

  if (btn) {
    btn.disabled = true;
    btn.textContent = STATE.selectedRole === 'lancar-melhoria' ? 'Abrindo...' : 'Autenticando...';
  }

  try {
    if (!STATE.supabaseOk) throw new Error('Supabase offline.');

    const { error } = await sb.auth.signInWithPassword({ email, password: pwd });
    if (error) throw error;

    document.getElementById('gerencia-password').value = '';

    closeModal('login-modal');
    updateProfileUI();

    if (STATE.selectedRole === 'lancar-melhoria') {
      STATE.currentProfile = 'gerente';
      STATE.userEmail = email;
      navigateTo('nova-melhoria');
    }
  } catch (e) {
    if (err) {
      err.textContent =
        e.message === 'Invalid login credentials'
          ? 'E-mail ou senha incorretos.'
          : e.message;
      err.style.display = 'block';
    }

    document.getElementById('gerencia-password').value = '';
    document.getElementById('gerencia-password')?.focus();
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent =
        STATE.selectedRole === 'lancar-melhoria'
          ? 'Lançar Melhoria'
          : 'Entrar';
    }
  }
}

function openLaunchMelhoriaFlow() {
  openModal('login-modal');
  selectRole('lancar-melhoria');
}

function updateProfileUI() {
  const logado  = isLogado();
  const audit   = isAuditoria();
  const gerente = isGerente();

  // Metas (só gerente_auditoria)
  const metaGerOnly = document.getElementById('meta-gerencia-only');
  if (metaGerOnly) metaGerOnly.style.display = audit ? 'block' : 'none';

  const metaAnalistaMsg = document.getElementById('meta-analista-msg');
  if (metaAnalistaMsg) metaAnalistaMsg.style.display = logado ? 'none' : 'block';

  const actHdr = document.getElementById('meta-table-actions-header');
  if (actHdr) actHdr.style.display = audit ? '' : 'none';

  // Sidebar
  document.getElementById('user-avatar').textContent =
    audit ? '🔍' : gerente ? '⚙️' : '👁️';
  document.getElementById('user-name-sidebar').textContent =
    logado ? STATE.userEmail : 'Visitante';
  document.getElementById('user-role-sidebar').textContent = audit ? 'Gerente Auditoria' : gerente ? 'Gerente' : 'Analista';
  document.getElementById('profile-badge').textContent     = audit ? 'GERENTE AUDITORIA' : gerente ? 'GERENTE' : 'ANALISTA';
  document.getElementById('profile-badge').className       = 'profile-badge ' + (audit ? 'gerente_auditoria' : gerente ? 'gerencia' : 'analista');

  const userCardIcon = document.getElementById('user-card-icon');
  if (userCardIcon) userCardIcon.textContent = logado ? '🔓' : '🔒';

  const hint = document.getElementById('user-login-hint');
  if (hint) hint.style.display = logado ? 'none' : 'block';

  // Upload (gerente e gerente_auditoria)
  const uploadZone = document.getElementById('upload-zone');
if (uploadZone) {
  uploadZone.style.opacity       = podeAudit() ? '1' : '0.4';
  uploadZone.style.pointerEvents = podeAudit() ? 'all' : 'none';
  uploadZone.title               = podeAudit() ? '' : 'Apenas o Gerente de Auditoria pode fazer upload';
}
const uploadMsg = document.getElementById('upload-analista-msg');
if (uploadMsg) uploadMsg.style.display = podeAudit() ? 'none' : 'block';

  const btnClearUpload = document.getElementById('btn-clear-upload');
if (btnClearUpload) btnClearUpload.style.display = audit ? 'inline-flex' : 'none';

  const btnClearLogs = document.getElementById('btn-clear-logs');
if (btnClearLogs) btnClearLogs.style.display = audit ? 'inline-flex' : 'none';

  const btnExcluidos = document.getElementById('btn-excluidos');
if (btnExcluidos) btnExcluidos.style.display = audit ? 'inline-flex' : 'none';

  // Re-renderiza tabela de melhorias para atualizar botões de status/deletar
  const tbody = document.getElementById('melhorias-tbody');
  if (tbody && tbody.innerHTML.trim() !== '') renderTableMelhorias();
}

// ============================================================
// MODAL
// ============================================================
function openModal(id) {
  document.getElementById(id)?.classList.add('open');
  if (id === 'login-modal') selectRole('analista');
}

function closeModal(id) { 
  document.getElementById(id)?.classList.remove('open'); 
}

document.querySelectorAll('.modal-overlay').forEach(m => {
  if (m.id === 'login-modal') return;
  if (m.id === 'excluded-panel') return;
  // ✅ todos os demais fecham ao clicar fora
  m.addEventListener('click', e => { if (e.target === m) closeModal(m.id); });
});

const PAGE_META = {
  'dashboard':      { title: 'Painel de Controle',       subtitle: 'Indicadores estratégicos e performance em tempo real' },
  'nova-melhoria':  { title: 'Nova Melhoria',            subtitle: 'Registre uma melhoria diretamente no sistema' },
  'melhorias':      { title: 'Central de Melhorias',     subtitle: 'Submissão, rastreamento e aprovação de iniciativas' },
  'analytics':      { title: 'Inteligência Operacional', subtitle: 'Insights orientados por dados para decisões assertivas' },
  'metas':          { title: 'Centro de Metas',          subtitle: 'Objetivos, metas e acompanhamento por unidade fabril' },
  'centros':        { title: 'Unidades Produtivas',      subtitle: 'Benchmarking e performance comparativa entre centros' },
  'ranking':        { title: 'Mural de Destaque',        subtitle: 'Reconhecimento e gamificação por contribuição gerada' },
  'upload':         { title: 'Importação de Dados',      subtitle: 'Ingestão inteligente de dados via planilha estruturada' },
  'logs':           { title: 'Auditoria do Sistema',     subtitle: 'Rastreabilidade completa de ações e eventos críticos' },
};

document.querySelectorAll('.nav-item[data-page]').forEach(item => {
  item.addEventListener('click', () => navigateTo(item.dataset.page));
});

// Páginas que re-renderizam SEMPRE ao visitar — agora vazio pois usamos invalidação seletiva
const ALWAYS_RERENDER = new Set();

// Marca páginas como "sujas" — próxima visita força re-render
function invalidatePages(...pages) {
  pages.forEach(p => STATE.rendered.delete(p));
}

// Mapa declarativo de renderers por página
const PAGE_RENDERERS = {
  dashboard:       () => renderDashboard(),
  analytics:       () => renderAnalytics(),
  metas:           () => renderMetas(),
  melhorias:       () => { renderTableMelhorias(); atualizarBadgePendentes(); },
  centros:         () => renderCentros(),
  ranking:         () => renderRanking(),
  'nova-melhoria': () => initFormNovaMelhoria(),
  logs:            () => renderLogs(),
  upload:          () => renderUploadHistory(),
};

function navigateTo(page) {
  // Bloqueia ANTES de qualquer alteração de DOM
  if (page === 'nova-melhoria' && !podeEditar()) {
    toast('Acesso restrito. Apenas gerentes podem registrar melhorias.', 'warning');
    return;
  }

  document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
  document.querySelector(`.nav-item[data-page="${page}"]`)?.classList.add('active');
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.getElementById(`page-${page}`)?.classList.add('active');
  document.getElementById('header-title').textContent    = (PAGE_META[page]?.title    ?? page);
  document.getElementById('header-subtitle').textContent = (PAGE_META[page]?.subtitle ?? '');

  const renderer = PAGE_RENDERERS[page];
  if (!renderer) return;

  if (ALWAYS_RERENDER.has(page) || !STATE.rendered.has(page)) {
    renderer();
    STATE.rendered.add(page);
  }
}

// Define título inicial ao carregar
document.getElementById('header-title').textContent    = PAGE_META['dashboard'].title;
document.getElementById('header-subtitle').textContent = PAGE_META['dashboard'].subtitle;

// ============================================================
// LOGS
// ============================================================
async function addLog(action, details) {
  const log = {
    time: new Date().toISOString(),
    user: isLogado() ? STATE.userEmail : 'Analista',
    action,
    details,
    profile: STATE.currentProfile
  };

  STATE.logs.unshift(log);
  if (STATE.logs.length > 200) STATE.logs.pop();
  localStorage.setItem('logs', JSON.stringify(STATE.logs));
  renderLogs();

  if (!STATE.supabaseOk) return;

  try {
    const { error } = await sb.from('logs').insert([{
      time: log.time,
      user: log.user,
      action: log.action,
      details: log.details,
      profile: log.profile
    }]);

    if (error) {
      console.error('Erro ao salvar log no Supabase:', error.message || error);
    }
  } catch (e) {
    console.error('Falha inesperada ao salvar log no Supabase:', e?.message || e);
  }
}

function populateLogFilter() {
  const select = document.getElementById('filter-log-tipo');
  if (!select) return;

  const valorAtual = select.value;

  const acoesUnicas = [...new Set(STATE.logs.map(l => l.action))]
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'pt-BR'));

  select.innerHTML = '<option value="">Todas as Ações</option>' +
    acoesUnicas.map(a => `<option value="${a}">${a}</option>`).join('');

  if (acoesUnicas.includes(valorAtual)) {
    select.value = valorAtual;
  }
}

function renderLogs() {
  populateLogFilter();

  const fTipo  = (document.getElementById('filter-log-tipo')?.value || '').toLowerCase();
  const fBusca = (document.getElementById('search-log')?.value || '').toLowerCase();

  const iconMap = {
    'login': '🔐', 'logout': '🚪', 'upload': '📤',
    'drill': '🔍', 'meta': '🎯', 'tema': '🎨',
    'melhoria': '📋', 'default': '📌'
  };
  const getIcon = a => {
    const al = (a || '').toLowerCase();
    for (const [k, v] of Object.entries(iconMap)) if (al.includes(k)) return v;
    return iconMap.default;
  };

  const filtered = STATE.logs.filter(l => {
    if (fTipo  && !l.action?.toLowerCase().includes(fTipo))   return false;
    if (fBusca && ![l.action, l.details, l.user].some(s => s?.toLowerCase().includes(fBusca))) return false;
    return true;
  });

  const el = document.getElementById('logs-list');

  if (!filtered.length) {
    el.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">📋</div>
        <div class="empty-title">Nenhum log encontrado</div>
        <div class="empty-sub">${STATE.logs.length ? 'Tente ajustar os filtros' : 'Nenhuma ação registrada ainda'}</div>
      </div>`;
    return;
  }

  // Agrupa por data
  const grupos = {};
  filtered.forEach(l => {
    const d = new Date(l.time);
    const dia = isNaN(d) ? 'Data desconhecida'
      : d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
    if (!grupos[dia]) grupos[dia] = [];
    grupos[dia].push(l);
  });

  el.innerHTML = Object.entries(grupos).map(([dia, logs]) => `
    <div style="margin-bottom:16px">
      <div style="
        font-size:10px;font-weight:700;text-transform:uppercase;
        letter-spacing:0.8px;color:var(--text2);
        padding:6px 0;border-bottom:1px solid var(--border);margin-bottom:8px">
        ${dia} · ${logs.length} evento${logs.length > 1 ? 's' : ''}
      </div>
      ${logs.map(l => {
        const d    = new Date(l.time);
        const hora = isNaN(d) ? l.time
          : d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        return `
          <div style="
            display:flex;gap:10px;align-items:flex-start;
            padding:8px 10px;border-radius:8px;margin-bottom:4px;
            background:var(--bg3);border-left:3px solid var(--border)">
            <span style="font-size:16px;flex-shrink:0;margin-top:1px">${getIcon(l.action)}</span>
            <div style="flex:1;min-width:0">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                <span style="font-size:12px;font-weight:700;color:var(--text)">${escapeHtml(l.action)}</span>
                ${l.details ? `<span style="font-size:11px;color:var(--text2)">— ${escapeHtml(l.details)}</span>` : ''}
              </div>
              <div style="font-size:10px;color:var(--accent);margin-top:2px">👤 ${escapeHtml(l.user)}</div>
            </div>
            <span style="font-size:10px;color:var(--text2);white-space:nowrap;flex-shrink:0">${hora}</span>
          </div>`;
      }).join('')}
    </div>
  `).join('');
}

function clearLogs() {
  if (!podeAudit()) {
    toast('Acesso restrito. Apenas o Gerente de Auditoria pode limpar os logs.', 'warning');
    return;
  }

  if (!STATE.logs.length) {
    toast('Nenhum log para limpar.', 'info');
    return;
  }

  openModal('clear-logs-modal');
}

async function confirmClearLogs() {
  if (!podeAudit()) {
    toast('Acesso restrito. Apenas o Gerente de Auditoria pode limpar os logs.', 'warning');
    return;
  }

  try {
    if (STATE.supabaseOk) {
      const { error } = await sb
        .from('logs')
        .delete()
        .not('id', 'is', null);

      if (error) {
        throw error;
      }
    }

    STATE.logs = [];
    localStorage.removeItem('logs');
    closeModal('clear-logs-modal');
    renderLogs();
    toast('Logs limpos com sucesso.', 'success');
  } catch (e) {
    console.error('Erro ao limpar logs no Supabase:', e?.message || e);
    toast('Erro ao limpar logs no Supabase.', 'error');
  }
}

function exportLogs() {
  if (!STATE.logs.length) { toast('Nenhum log para exportar', 'warning'); return; }
  const csv = [
    'Hora,Ação,Detalhe,Usuário',
    ...STATE.logs.map(l => `"${l.time}","${l.action || ''}","${l.details || ''}","${l.user || ''}"`)
  ].join('\n');
  const a = document.createElement('a');
  a.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv);
  a.download = `logs_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  toast('Logs exportados!', 'success');
}

// ============================================================
// TOAST
// ============================================================
function toast(msg, type = 'info', id = null) {
  const icons = { success: '✅', error: '❌', info: 'ℹ️', warning: '⚠️' };

  if (id) {
    const existing = document.getElementById(`toast-${id}`);
    if (existing) existing.remove();
  }

  const el = document.createElement('div');
  el.className = `toast ${type}`;
  if (id) el.id = `toast-${id}`;
  el.style.cursor = 'pointer';
  el.innerHTML = `<span class="toast-icon">${icons[type]}</span><span class="toast-msg">${msg}</span><span class="toast-close" onclick="this.parentElement.remove()">×</span>`;
  el.addEventListener('click', () => el.remove());
  document.getElementById('toast-container').appendChild(el);
  setTimeout(() => el?.remove(), 4500);
}

// ============================================================
// EXCEL — UPLOAD + UPSERT INTELIGENTE (2 abas)
// ============================================================
const excelInput2 = document.getElementById('excel-input2');
if (excelInput2) {
  excelInput2.addEventListener('change', e => {
    if (e.target.files[0]) processExcel(e.target.files[0]);
    e.target.value = '';
  });
}

const uploadZone = document.getElementById('upload-zone');
uploadZone.addEventListener('dragover', e => { e.preventDefault(); uploadZone.classList.add('drag'); });
uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('drag'));
uploadZone.addEventListener('drop', e => {
  e.preventDefault(); uploadZone.classList.remove('drag');
  if (e.dataTransfer.files[0]) processExcel(e.dataTransfer.files[0]);
});

async function processExcel(file) {
  // ✅ NOVO: aguarda o perfil estar pronto (máx 5s)
  if (!STATE.profileReady) {
    toast('Aguardando autenticação...', 'info');
    const aguardou = await new Promise(resolve => {
      const inicio = Date.now();
      const checar = setInterval(() => {
        if (STATE.profileReady || Date.now() - inicio > 5000) {
          clearInterval(checar);
          resolve(STATE.profileReady);
        }
      }, 100);
    });
    if (!aguardou) {
      toast('Tempo de autenticação esgotado. Tente novamente.', 'error');
      return;
    }
  }

  if (!podeAudit()) {
    toast('Apenas o Gerente de Auditoria pode fazer upload de dados.', 'warning');
    return;
  }

  setProgress(5, `Lendo ${file.name}...`);

  const reader = new FileReader();
  reader.onload = async e => {
    try {
      const wb = XLSX.read(e.target.result, { type: 'array', cellDates: true });
      setProgress(20, 'Identificando abas...');

      let melData = [], pontosData = [];

      for (const sname of wb.SheetNames) {
        const sLow = sname.toLowerCase().replace(/\s/g, '');
        const ws   = wb.Sheets[sname];
        const json = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
        if (sLow.includes('listaresumo') || sLow.includes('resumo')) melData    = parseListaResumo(json);
        if (sLow.includes('pontos') && !sLow.includes('gerados'))    pontosData = parsePontos(json);
      }

      if (!melData.length && !pontosData.length) {
        toast('Planilha inválida: abas "Lista Resumo" e "Pontos" não encontradas.', 'error');
        hideProgress(); return;
      }

      setProgress(45, `${melData.length} melhorias + ${pontosData.length} colaboradores lidos...`);

      let novos = 0, atualizados = 0;

      if (STATE.supabaseOk) {
        // ✅ CRÍTICO: DEDUPLICAÇÃO por (centro_fabril + nr + ano) ANTES do upsert
        const melDataDeduplicated = Object.values(
          melData.reduce((acc, m) => {
            const key = `${m.centro || ''}_${m.nr || ''}_${m.data?.getFullYear() || new Date().getFullYear()}`;
            acc[key] = m;  // Último registro vence (planilha ordenada)
            return acc;
          }, {})
        );

        setProgress(50, `${melDataDeduplicated.length} registros únicos preparados...`);

        setProgress(60, 'Enviando melhorias para o Supabase...');

        // ✅ Batches MENOR (50) + deduplicados = SEM ERRO 500
        for (let i = 0; i < melDataDeduplicated.length; i += 50) {
          const batch = melDataDeduplicated.slice(i, i + 50).map(m => ({
            centro_fabril:     m.centro,
            nr:                m.nr ? parseInt(m.nr) : null,
            ano:               safeYear(m.data),
            data_melhoria:     safeISODate(m.data),
            titulo:            m.titulo,
            setor:             m.setor,
            autor:             m.autor,
            matricula:         m.matricula,
            classe_primaria:   m.classePrimaria,
            classe_secundaria: m.classeSecundaria,
            analise_financeira:m.analiseFinanceira || 'Não',
            economia_ano:      m.economia,
            pontos_gerados:    m.pontos,
            status_melhoria:   m.status,
            verif_eficacia:    safeISODate(m.verifEficacia),
            status_eficacia:   m.statusEficacia,
            link_arquivo:      m.link
          }));

          const { data: ups, error } = await sb.from('melhorias')
            .upsert(batch, {
              onConflict: 'centro_fabril,nr,ano',
              ignoreDuplicates: false
            })
            .select('id,created_at,updated_at');

          if (error) {
            console.error('Erro upsert melhorias:', error);
            throw error;
          }

          // ✅ Correção getTime(): compara strings ISO diretamente
          if (ups) {
            ups.forEach(r => {
              if (r.updated_at === null || 
                (new Date(r.updated_at) - new Date(r.created_at)) < 1000) {
              novos++;
            } else {
              atualizados++;
            }
            });
          }

          setProgress(60 + Math.floor((i / melDataDeduplicated.length) * 20), 
            `Melhorias ${i + batch.length}/${melDataDeduplicated.length}...`);
        }

        setProgress(82, 'Atualizando pontos...');

        // Pontos — já deduplicado no código original
        if (pontosData.length) {
          const ano = new Date().getFullYear();
          const deduped = Object.values(
            pontosData.reduce((acc, p) => {
              acc[`${p.autor}__${ano}`] = p;
              return acc;
            }, {})
          );

          for (let i = 0; i < deduped.length; i += 50) {  // ✅ Também reduziu batch
            const batch = deduped.slice(i, i + 50).map(p => ({
              autor:               p.autor,
              ano,
              pontos_melhorias:    p.pontosMelhorias || 0,
              pontos_ano_anterior: p.pontosAnoAnt    || 0,
              total:               (p.pontosMelhorias || 0) + (p.pontosAnoAnt || 0)
            }));
            const { error: ptErr } = await sb.from('colaborador_pontos')
              .upsert(batch, { onConflict: 'autor,ano', ignoreDuplicates: false });
            if (ptErr) console.warn('Erro upsert colaborador_pontos:', ptErr.message);
          }
        }

        setProgress(95, 'Registrando histórico...');
        await sb.from('uploads').insert({
          nome_arquivo:      file.name,
          total_melhorias:    melData.length,
          total_colaboradores: pontosData.length,
          novos_registros:    novos,
          usuario_email:      STATE.userEmail || 'visitante'
        });

        setProgress(98, 'Recarregando dados...');
        await loadFromSupabase();
        atualizarBadgePendentes();
        STATE.rendered.clear(); // ← força re-render de todas as abas com dados novos
        STATE.agRendered.clear();
        STATE.agDataSnapshot = null;

      } else {
        // Merge local (sem Supabase) — código original OK
        setProgress(60, 'Mesclando dados localmente...');
        melData.forEach(novo => {
          const idx = STATE.data.findIndex(ex =>
            ex.centro === novo.centro &&
            String(ex.nr) === String(novo.nr) &&
            ex.data?.getFullYear() === novo.data?.getFullYear()
          );
          if (idx === -1) { STATE.data.push(novo); novos++; }
          else { STATE.data[idx] = { ...STATE.data[idx], ...novo }; atualizados++; }
        });

        pontosData.forEach(novo => {
          const ex = STATE.pontosData.find(p => p.autor === novo.autor);
          if (ex) {
            ex.pontosMelhorias = novo.pontosMelhorias;
            ex.pontosAnoAnt    = novo.pontosAnoAnt;
            ex.total = ex.pontosMelhorias + ex.pontosAnoAnt + ex.pontosExtras - ex.pontosResgatados;
          } else {
            STATE.pontosData.push({ 
              ...novo, 
              pontosExtras: 0, 
              pontosResgatados: 0,
              total: novo.pontosMelhorias + novo.pontosAnoAnt 
            });
          }
        });

        const histEntry = { 
          name: file.name, 
          date: new Date().toLocaleString('pt-BR'), 
          rows: melData.length, 
          novos, 
          atualizados 
        };
        STATE.uploadHistory.unshift(histEntry);
        localStorage.setItem('uploadHistory', JSON.stringify(STATE.uploadHistory.slice(0, 10)));
        renderUploadHistory();
        STATE.rendered.clear(); // ← força re-render de todas as abas com dados novos
        STATE.agRendered.clear();
        STATE.agDataSnapshot = {};
        STATE.agHtmlCache = {};
      }

      setProgress(100, 'Concluído!');
      setTimeout(hideProgress, 1500);

      document.getElementById('badge-melhorias').textContent = STATE.data.length;
      document.getElementById('upload-status').style.display = 'block';
      document.getElementById('upload-status-text').innerHTML =
        `✅ <strong>${novos}</strong> novos registros inseridos, <strong>${atualizados}</strong> atualizados. ` +
        `Total: <strong>${STATE.data.length}</strong> melhorias, <strong>${STATE.pontosData.length}</strong> colaboradores na aba Pontos.`;

      populateFilters();
      renderDashboard();
      atualizarBadgePendentes();
      addLog('Upload de Dados', `${file.name} — ${novos} novos, ${atualizados} atualizados`);
      toast(`${novos} novos registros inseridos!`, 'success');

    } catch(err) {
      console.error(err);
      toast('Erro ao processar: ' + err.message, 'error');
      hideProgress();
    }
  };
  reader.readAsArrayBuffer(file);
}

function setProgress(pct, label) {
  document.getElementById('upload-progress-wrap').style.display = 'block';
  document.getElementById('upload-progress-bar').style.width = pct + '%';
  document.getElementById('upload-progress-label').textContent = label;
}
function hideProgress() {
  document.getElementById('upload-progress-wrap').style.display = 'none';
}

// ============================================================
// PARSER — aba Lista Resumo
// ============================================================
function parseListaResumo(json) {
  let headerRow = -1;
  for (let i = 0; i < Math.min(json.length, 15); i++) {
    const row = json[i].map(c => String(c).trim());
    if (row.includes('Centro Fabril') && (row.includes('Título') || row.includes('Titulo'))) {
      headerRow = i; break;
    }
  }
  if (headerRow === -1) return [];

  const headers = json[headerRow].map(c => String(c).trim());

  return json.slice(headerRow + 1)
    .filter(row => row.some(c => c !== ''))
    .map(row => {
      const o = {};
      headers.forEach((h, i) => { o[h] = row[i] ?? ''; });

      // ── LINK: tenta por nome de cabeçalho, fallback coluna Q (índice 16) ──
      const linkPorNome = String(
        o['Link'] || o['Caminho'] || o['Abrir Ficha'] ||
        o['URL'] || o['Arquivo'] || o['Path'] || ''
      ).trim();
      const linkFinal = linkPorNome || String(row[16] || '').trim();

      return {
        centro:            String(o['Centro Fabril'] || '').trim(),
        data:              parseDate(o['Data']),
        nr:                o['nr'] || o['Nr'] || o['NR'] || '',
        titulo:            String(o['Título'] || o['Titulo'] || '').trim(),
        setor:             String(o['Setor'] || '').trim(),
        autor:             String(o['Autor(es)'] || o['Autor'] || '').trim(),
        matricula:         String(o['Matrícula'] || o['Matricula'] || '').trim(),
        classePrimaria:    String(o['Classe Primária'] || o['Classe Primaria'] || '').trim(),
        classeSecundaria:  String(o['Classe Secundária'] || o['Classe Secundaria'] || '').trim(),
        analiseFinanceira: String(o['Análise financeira?'] || o['Analise financeira?'] || 'Não').trim(),
        economia:          parseEconomia(o['Total ecomonia/ano'] || o['Total economia/ano'] || o['Economia/ano'] || 0),
        pontos:            parseInt(o['Pontos Gerados'] || o['Pontos gerados'] || 10) || 10,
        status:            String(o['Status Melhoria'] || '').trim(),
        verifEficacia:     parseDate(o['Verif. Eficácia'] || o['Verif. Eficacia']),
        statusEficacia:    String(o['Status Eficácia'] || o['Status Eficacia'] || '').trim(),
        link:              linkFinal,   // ← coluna Q como fallback
        fotoAntesUrl:      '',
        fotoDepoisUrl:     ''
      };
    })
    .filter(r => r.centro && r.titulo);
}

// ============================================================
// PARSER — aba Pontos
// ============================================================
function parsePontos(json) {
  let headerRow = -1;
  for (let i = 0; i < Math.min(json.length, 10); i++) {
    const row = json[i].map(c => String(c).trim().toLowerCase());
    if (row.some(c => c === 'autor') && row.some(c => c.includes('pontos'))) {
      headerRow = i; break;
    }
  }
  if (headerRow === -1) return [];
  const headers = json[headerRow].map(c => String(c).trim());
  return json.slice(headerRow + 1)
    .filter(row => row[0] && String(row[0]).trim())
    .map(row => {
      const o = {}; headers.forEach((h, i) => o[h] = row[i] ?? '');
      return {
        autor: String(o['Autor'] || '').trim().toUpperCase(),
        pontosMelhorias: parseFloat(o['Pontos Melhorias'] || 0) || 0,
        pontosAnoAnt:    parseFloat(o['Pontos ano anterior'] || 0) || 0,
        pontosExtras:    parseFloat(o['Pontos Extras'] || 0) || 0,
        pontosResgatados:parseFloat(o['Pontos resgatados'] || 0) || 0,
        total:           parseFloat(o['Total'] || 0) || 0
      };
    })
    .filter(p => p.autor);
}

function debounce(fn, ms = 300) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

// ============================================================
// UTILITÁRIOS
// ============================================================
function parseDate(val) {
  if (!val) return null;

  // Serial numérico do Excel
  if (typeof val === 'number') {
    const d = new Date(Math.round((val - 25569) * 86400 * 1000));
    return isNaN(d.getTime()) ? null : d; // ← sem esse null, passa Date inválida
  }

  // String
  const d = new Date(val);
  return isNaN(d.getTime()) ? null : d; // ← idem
}

// SUBSTITUA a função parseEconomia existente por esta:
function parseEconomia(val) {
  if (!val && val !== 0) return 0;
  if (typeof val === 'number') return val;
  // Remove R$, espaços e trata separadores BR: 1.234,56 → 1234.56
  let str = String(val).trim()
    .replace(/R\$\s*/g, '')
    .replace(/\s/g, '');
  // Se tiver vírgula E ponto, assume formato BR (1.234,56)
  if (str.includes(',') && str.includes('.')) {
    str = str.replace(/\./g, '').replace(',', '.');
  // Se só tiver vírgula, assume decimal BR (1234,56)
  } else if (str.includes(',')) {
    str = str.replace(',', '.');
  }
  // Se só tiver ponto, pode ser milhar (1.234) ou decimal (1.234)
  // heurística: se exatamente 3 dígitos após o ponto → milhar
  else if (str.includes('.')) {
    const partes = str.split('.');
    if (partes.length === 2 && partes[1].length === 3) {
      str = str.replace('.', ''); // era milhar, remove
    }
  }
  return parseFloat(str) || 0;
}

function copyLink(path) {
  if (!path) return;
  const fallback = () => {
    const el = document.createElement('textarea');
    el.value = path;
    el.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(el);
    el.select();
    document.execCommand('copy');
    document.body.removeChild(el);
    toast('📋 Caminho copiado! Cole no Explorer com Ctrl+V', 'success');
  };
  if (navigator.clipboard) {
    navigator.clipboard.writeText(path)
      .then(() => toast('📋 Caminho copiado! Cole no Explorer com Ctrl+V', 'success'))
      .catch(fallback);
  } else {
    fallback();
  }
  addLog('Copiou caminho de ficha', path.split('\\').pop() || path.split('/').pop());
}

function fmtMoney(v) { return 'R$ '+(v||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}); }

function fmtNum(v) { return (v||0).toLocaleString('pt-BR'); }

// Função auxiliar para converter qualquer formato de data com segurança
function parseDate(val) {
  if (!val) return null;
  const s = String(val);
  // Se já tem T (vem do cache como ISO completo), usa direto
  // Se é só data (YYYY-MM-DD), adiciona T00:00:00 para evitar UTC
  return new Date(s.includes('T') ? s : s + 'T00:00:00');
}

function destroyAnalyticsCharts() {
  ANALYTICS_CHARTS.forEach(k => destroyChart(k)); // destroyChart já existe no código
}

// ============================================================
// FILTROS
// ============================================================
function populateFilters() {
  const centros    = [...new Set(STATE.data.map(d => d.centro).filter(Boolean))].sort();
  const anos       = [...new Set(STATE.data.map(d => d.data?.getFullYear()).filter(Boolean))].sort((a, b) => b - a);
  const meses      = [...new Set(STATE.data.map(d => d.data?.getMonth()).filter(v => v !== undefined && v !== null))].sort((a, b) => a - b);
  const classes    = [...new Set(STATE.data.map(d => d.classePrimaria).filter(Boolean))].sort();
  const classesSec = [...new Set(STATE.data.map(d => d.classeSecundaria).filter(Boolean))].sort();
  const setores    = [...new Set(STATE.data.map(d => d.setor).filter(Boolean))].sort();
  const statuses   = [...new Set(STATE.data.map(d => d.status).filter(Boolean))].sort();
  const eficacias  = [...new Set(STATE.data.map(d => d.statusEficacia).filter(Boolean))].sort();

  const nomeMes = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
                   'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

  // Helper genérico
  const fill = (id, placeholder, items, labelFn = x => x, valueFn = x => x) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = `<option value="">${placeholder}</option>`
      + items.map(i => `<option value="${valueFn(i)}">${labelFn(i)}</option>`).join('');
  };

  // ── DASHBOARD ──────────────────────────────────────────
  fill('dash-filter-centro', 'Todos os Centros', centros);
  fill('dash-filter-ano', 'Todos os Anos', anos);
  fill('dash-filter-mes', 'Todos os Meses', meses, m => nomeMes[m], m => m);

  // ── ABA MELHORIAS ──────────────────────────────────────
  fill('filter-ano-table', 'Ano', anos);
  fill('filter-mes-table', 'Mês', meses, m => nomeMes[m], m => m);
  fill('filter-centro-table', 'Centro', centros);
  fill('filter-setor-table', 'Setor', setores);
  fill('filter-classe', 'Classes', classes);
  fill('filter-classe-sec', 'Classes Sec.', classesSec);
  fill('filter-status', 'Status', statuses);
  fill('filter-eficacia-table', 'Eficácia', eficacias);

  // ── RANKING ────────────────────────────────────────────
  fill('rank-filter-centro', 'Todos os Centros', centros);
  fill('rank-filter-ano', 'Todos os Anos', anos);
  fill('rank-filter-mes', 'Todos os Meses', meses, m => nomeMes[m], m => m);

  // ── ANALYTICS ─────────────────────────────────────────
  fill('ag-filter-centro', 'Todos os Centros', centros);
  fill('ag-filter-ano', 'Todos os Anos', anos);
  fill('ag-filter-mes', 'Todos os Meses', meses, m => nomeMes[m], m => m);

  // META
  const metaCentroEl = document.getElementById('meta-centro');
  if (metaCentroEl) {
    const valorAtualMeta = metaCentroEl.value || '';

    metaCentroEl.innerHTML =
      `<option value="" disabled ${!valorAtualMeta ? 'selected' : ''}>Selecione...</option>` +
      centros.map(c => `<option value="${c}" ${valorAtualMeta === c ? 'selected' : ''}>${c}</option>`).join('');

    if (!valorAtualMeta) metaCentroEl.value = '';
  }

  // NOVA MELHORIA - CENTRO
  const nmCentroEl = document.getElementById('nm-centro');
  if (nmCentroEl) {
    const valorAtualNm = nmCentroEl.value || '';

    nmCentroEl.innerHTML =
      `<option value="" disabled ${!valorAtualNm ? 'selected' : ''}>Selecione...</option>` +
      centros.map(c => `<option value="${c}" ${valorAtualNm === c ? 'selected' : ''}>${c}</option>`).join('');

    if (!valorAtualNm) nmCentroEl.value = '';

    nmCentroEl.onchange = function () {
      const valorSelecionado = this.value;

      this.innerHTML =
        `<option value="" disabled>Selecione...</option>` +
        centros.map(c => `<option value="${c}" ${valorSelecionado === c ? 'selected' : ''}>${c}</option>`).join('');

      this.value = valorSelecionado;
    };
  }

// NOVA MELHORIA - CLASSE PRIMÁRIA
const nmClasseEl = document.getElementById('nm-classe');
if (nmClasseEl) {
  const classesPrimariasFixas = [
    '5S',
    'PROCESSO',
    'SEGURANÇA',
    'QUALIDADE',
    'MANUTENÇÃO',
    'ERGONOMIA',
    'REC. ATIVO',
    'ESG'
  ];

  const valorAtualClasse = classesPrimariasFixas.includes(nmClasseEl.value)
    ? nmClasseEl.value
    : '';

  nmClasseEl.innerHTML =
    `<option value="" disabled ${!valorAtualClasse ? 'selected' : ''}>Selecione...</option>` +
    classesPrimariasFixas.map(c => `<option value="${c}" ${valorAtualClasse === c ? 'selected' : ''}>${c}</option>`).join('');

  if (!valorAtualClasse) nmClasseEl.value = '';

  nmClasseEl.onchange = function () {
    const valorSelecionado = this.value;

    this.innerHTML =
      `<option value="" disabled>Selecione...</option>` +
      classesPrimariasFixas.map(c => `<option value="${c}" ${valorSelecionado === c ? 'selected' : ''}>${c}</option>`).join('');

    this.value = valorSelecionado;
  };
}

// NOVA MELHORIA - CLASSE SECUNDÁRIA
const nmClasseSecEl = document.getElementById('nm-classe-sec');
if (nmClasseSecEl) {
  const valorAtualClasseSec = nmClasseSecEl.value || '';

  nmClasseSecEl.innerHTML =
    `<option value="" ${!valorAtualClasseSec ? 'selected' : ''}>Selecione...</option>` +
    classesSec.map(c => `<option value="${c}" ${valorAtualClasseSec === c ? 'selected' : ''}>${c}</option>`).join('');

  nmClasseSecEl.value = valorAtualClasseSec;
}
}

// ============================================================
// DASHBOARD
// ============================================================
function getFilteredDash() {
  const centro = document.getElementById('dash-filter-centro').value;
  const ano = document.getElementById('dash-filter-ano').value;
  const mes = document.getElementById('dash-filter-mes').value;
  return STATE.data.filter(d => {
    if (centro && d.centro !== centro) return false;
    if (ano && d.data?.getFullYear() !== +ano) return false;
    if (mes !== '' && d.data?.getMonth() !== +mes) return false;
    return true;
  });
}

['dash-filter-centro', 'dash-filter-ano', 'dash-filter-mes'].forEach(id =>
  document.getElementById(id)?.addEventListener('change', () => {
    invalidatePages('dashboard');
    renderDashboard();
    STATE.rendered.add('dashboard');
  })
);

function limparFiltrosDash() {
  document.getElementById('dash-filter-centro').value = '';
  document.getElementById('dash-filter-ano').value = '';
  document.getElementById('dash-filter-mes').value = '';
  invalidatePages('dashboard');
  renderDashboard();
  STATE.rendered.add('dashboard');
}

function renderDashboard() {
  const data = getFilteredDash();

  // ── Sem dados: remove banner antigo e dispara toast ──────────
  const emptyBanner = document.getElementById('dash-empty-banner');
  if (emptyBanner) emptyBanner.remove();

  if (!data.length) {
  const fCentroVal = document.getElementById('dash-filter-centro')?.value || '';
  const fAnoVal    = document.getElementById('dash-filter-ano')?.value    || '';
  const fMesVal    = document.getElementById('dash-filter-mes')?.value;
  const meses = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho',
                 'Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  const descMes    = (fMesVal !== '' && fMesVal != null) ? meses[parseInt(fMesVal)] : '';
  const descAno    = fAnoVal || '';
  const descCentro = fCentroVal || '';
  const desc = [descCentro, descMes, descAno].filter(Boolean).join('  ') || 'este período';

  toast(`Nenhuma melhoria encontrada para ${desc}.`, 'info');

  // ── Zera KPIs ───────────────────────────────────────────────
  document.getElementById('dash-last-update').textContent   = `0 melhorias • Atualizado: ${new Date().toLocaleString('pt-BR')}`;
  document.getElementById('kpi-economia').textContent       = 'R$ 0';
  document.getElementById('kpi-economia-sub').textContent   = '0 com análise financeira';
  document.getElementById('kpi-total').textContent          = '0';
  document.getElementById('kpi-total-sub').textContent      = '0 aprovadas';
  document.getElementById('kpi-pontos').textContent         = '0';
  document.getElementById('kpi-pontos-sub').textContent     = '0 colaboradores ativos';
  document.getElementById('kpi-centros').textContent        = '0';
  document.getElementById('kpi-centros-sub').textContent    = '0 setores diferentes';

  // ── Zera barra de meta ──────────────────────────────────────
  document.getElementById('meta-progress-section').style.display = 'none';

  // ── Zera card de retenção ───────────────────────────────────
  const retPctEl = document.getElementById('dash-ret-pct');
  const retSubEl = document.getElementById('dash-ret-sub');
  const retEmEl  = document.getElementById('dash-ret-emuso');
  const retSemEl = document.getElementById('dash-ret-semuso');
  const retAguEl = document.getElementById('dash-ret-aguard');
  const barUso   = document.getElementById('dash-ret-bar-uso');
  const barSem   = document.getElementById('dash-ret-bar-sem');
  if (retPctEl)  { retPctEl.textContent = '—'; retPctEl.style.color = 'var(--text)'; }
  if (retSubEl)  retSubEl.textContent  = 'Nenhuma verificação ainda';
  if (retEmEl)   retEmEl.textContent   = '0';
  if (retSemEl)  retSemEl.textContent  = '0';
  if (retAguEl)  retAguEl.textContent  = '0';
  if (barUso)    barUso.style.width    = '0%';
  if (barSem)    barSem.style.width    = '0%';

  // ── Destroi gráficos para não ficarem com dados antigos ─────
  ['mensal','centro','classe','economia-centro','status','retencao-dash']
  .forEach(k => destroyChart(k));

  // ── Zera tabela de melhorias ────────────────────────────────
  document.getElementById('melhorias-tbody').innerHTML = '';
  renderPagination(0);

  return;
  }

  const now           = new Date();
  const totalEconomia = data
  .filter(d => String(d.status || '').toUpperCase() === 'APROVADO')
  .reduce((s, d) => s + (d.economia || 0), 0);
  const totalPontos = data
  .filter(d => d.status === 'APROVADO')
  .reduce((s, d) => s + Number(d.pontos || 0), 0);
  const aprovadas     = data.filter(d => d.status === 'APROVADO').length;
  const centros       = new Set(data.map(d => d.centro)).size;
  const setores       = new Set(data.map(d => d.setor)).size;
  const colaboradores = new Set(data.map(d => d.autor).filter(Boolean)).size;
  const mesMelhorias  = data.filter(d =>
    d.data?.getMonth()    === now.getMonth() &&
    d.data?.getFullYear() === now.getFullYear()
  ).length;
  const comAnalise = data.filter(d => d.analiseFinanceira === 'Sim').length;
  const meses = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho',
                 'Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];

  // ── Lê filtros ativos ────────────────────────────────────────
  const fCentro        = document.getElementById('dash-filter-centro')?.value || '';
  const fAno           = document.getElementById('dash-filter-ano')?.value    || '';
  const fMes           = document.getElementById('dash-filter-mes')?.value;
  const filtraTodosAnos  = !fAno;
  const filtraTodosMeses = fMes === '' || fMes == null;

  // ── KPIs ────────────────────────────────────────────────────
  document.getElementById('dash-last-update').textContent     = `${data.length} melhorias • Atualizado: ${now.toLocaleString('pt-BR')}`;
  document.getElementById('kpi-economia').textContent         = fmtMoney(totalEconomia);
  document.getElementById('kpi-economia-sub').textContent     = `${comAnalise} com análise financeira`;
  document.getElementById('kpi-total').textContent            = fmtNum(data.length);
  document.getElementById('kpi-total-sub').textContent        = `${aprovadas} aprovadas`;
  document.getElementById('kpi-pontos').textContent           = fmtNum(totalPontos);
  document.getElementById('kpi-pontos-sub').textContent       = `${colaboradores} colaboradores ativos`;
  document.getElementById('kpi-centros').textContent          = centros;
  document.getElementById('kpi-centros-sub').textContent      = `${setores} setores diferentes`;

  // ── META GLOBAL ─────────────────────────────────────────────
  const metasFiltradas = STATE.metas.filter(m => {
    const mCentro  = (m.centro || m.centro_fabril || '').trim();
    const mPeriodo = (m.periodo || '').toLowerCase();
    const mAno     = parseInt(m.ano) || now.getFullYear();
    const mMes     = m.mes != null ? parseInt(m.mes) - 1 : null;

    if (fCentro && mCentro && mCentro !== fCentro && mCentro !== 'GLOBAL') return false;
    if (!filtraTodosAnos && mAno !== parseInt(fAno)) return false;
    if (!filtraTodosMeses && mPeriodo === 'mensal') {
      if (mMes == null || mMes !== parseInt(fMes)) return false;
    }
    return true;
  });

  const metaVal = metasFiltradas.reduce((s, m) =>
    s + parseFloat(m.meta_economia || m.valor || 0), 0);

  const metaQtd = metasFiltradas.reduce((s, m) =>
    s + parseInt(m.meta_quantidade || m.qtd || 0), 0);

  // ── Realizado compatível com o período das metas ─────────────
  const melhoriasMeta = STATE.data.filter(d => {
    if (!d.data) return false;
    if (fCentro && d.centro !== fCentro) return false;
    if (!filtraTodosAnos && d.data.getFullYear() !== parseInt(fAno)) return false;
    if (!filtraTodosMeses && d.data.getMonth() !== parseInt(fMes)) return false;
    if (String(d.status || '').toUpperCase() !== 'APROVADO') return false;
    return true;
  });

  const realEcoMeta = melhoriasMeta.reduce((s, d) => s + (d.economia || 0), 0);
  const realQtdMeta = melhoriasMeta.length;

  // ── Renderiza progresso da meta ──────────────────────────────
  document.getElementById('meta-progress-section').style.display = 'block';

  // Card de economia
  if (metaVal > 0) {
    const pct = Math.min((realEcoMeta / metaVal) * 100, 100);
    const cor = pct >= 100 ? '#27ae60' : pct >= 70 ? '#f39c12' : '#0078d4';

    document.getElementById('kpi-meta').textContent              = fmtMoney(metaVal);
    document.getElementById('kpi-meta-sub').textContent          = pct.toFixed(1) + '% atingido';
    document.getElementById('meta-progress-bar').style.width     = pct + '%';
    document.getElementById('meta-progress-bar').style.background = cor;
    document.getElementById('meta-pct-label').textContent        = pct.toFixed(1) + '%';
    document.getElementById('meta-realizado').textContent        = fmtMoney(realEcoMeta);
    document.getElementById('meta-target').textContent           = fmtMoney(metaVal);
    document.getElementById('meta-falta').textContent            = fmtMoney(Math.max(0, metaVal - realEcoMeta));
  } else {
    document.getElementById('kpi-meta').textContent              = 'R$ 0';
    document.getElementById('kpi-meta-sub').textContent          = 'Sem metas lançadas';
    document.getElementById('meta-progress-bar').style.width     = '0%';
    document.getElementById('meta-progress-bar').style.background = '#0078d4';
    document.getElementById('meta-pct-label').textContent        = '0%';
    document.getElementById('meta-realizado').textContent        = fmtMoney(realEcoMeta);
    document.getElementById('meta-target').textContent           = 'R$ 0';
    document.getElementById('meta-falta').textContent            = 'R$ 0';
  }

  // Card de quantidade
  if (metaQtd > 0) {
    const pctQtd = Math.min((realQtdMeta / metaQtd) * 100, 100);
    const corQtd = pctQtd >= 100 ? '#27ae60' : pctQtd >= 70 ? '#f39c12' : '#0078d4';

    document.getElementById('meta-progress-bar-qtd').style.width      = pctQtd + '%';
    document.getElementById('meta-progress-bar-qtd').style.background = corQtd;
    document.getElementById('meta-pct-label-qtd').textContent         = pctQtd.toFixed(1) + '%';
    document.getElementById('meta-realizado-qtd').textContent         = fmtNum(realQtdMeta);
    document.getElementById('meta-target-qtd').textContent            = fmtNum(metaQtd);
    document.getElementById('meta-falta-qtd').textContent             = fmtNum(Math.max(0, metaQtd - realQtdMeta));
  } else {
    document.getElementById('meta-progress-bar-qtd').style.width      = '0%';
    document.getElementById('meta-progress-bar-qtd').style.background = '#0078d4';
    document.getElementById('meta-pct-label-qtd').textContent         = '0%';
    document.getElementById('meta-realizado-qtd').textContent         = fmtNum(realQtdMeta);
    document.getElementById('meta-target-qtd').textContent            = '0';
    document.getElementById('meta-falta-qtd').textContent             = '0';
  }  

  // ── Card Retenção ─────────────────────────────────────────
  const emUsoDash  = data.filter(d => d.statusEficacia === 'EM USO').length;
  const semUsoDash = data.filter(d => d.statusEficacia === 'SEM USO').length;
  const aguardDash = data.filter(d => !d.statusEficacia || d.statusEficacia === 'Não Verificado').length;
  const verDash    = emUsoDash + semUsoDash;
  const taxaDash   = verDash > 0 ? (emUsoDash / verDash * 100).toFixed(1) : null;
  const corDash    = taxaDash === null ? 'var(--text)'
                   : taxaDash >= 70    ? '#10B981'
                   : taxaDash >= 50    ? '#F59E0B'
                   : '#EF4444';
  const pctUsoDash = verDash > 0 ? (emUsoDash  / verDash * 100).toFixed(1) : 0;
  const pctSemDash = verDash > 0 ? (semUsoDash / verDash * 100).toFixed(1) : 0;

  const retPctEl = document.getElementById('dash-ret-pct');
  const retSubEl = document.getElementById('dash-ret-sub');
  const retEmEl  = document.getElementById('dash-ret-emuso');
  const retSemEl = document.getElementById('dash-ret-semuso');
  const retAguEl = document.getElementById('dash-ret-aguard');
  const barUso   = document.getElementById('dash-ret-bar-uso');
  const barSem   = document.getElementById('dash-ret-bar-sem');

  if (retPctEl)  { retPctEl.textContent = taxaDash !== null ? `${taxaDash}%` : '—'; retPctEl.style.color = corDash; }
  if (retSubEl)  retSubEl.textContent  = verDash > 0 ? `${verDash} melhorias verificadas` : 'Nenhuma verificação ainda';
  if (retEmEl)   retEmEl.textContent   = emUsoDash;
  if (retSemEl)  retSemEl.textContent  = semUsoDash;
  if (retAguEl)  retAguEl.textContent  = aguardDash;
  if (barUso)    barUso.style.width    = pctUsoDash + '%';
  if (barSem)    barSem.style.width    = pctSemDash + '%';

  // Mini gráfico linha — evolução mensal da taxa de retenção
const byM = {};
data.forEach(d => {
  if (!d.data) return;
  const k = d.data.getFullYear() + '-' + String(d.data.getMonth() + 1).padStart(2, '0');
  if (!byM[k]) byM[k] = { emUso: 0, semUso: 0 };
  if (d.statusEficacia === 'EM USO')  byM[k].emUso++;
  if (d.statusEficacia === 'SEM USO') byM[k].semUso++;
});

const keys = Object.keys(byM).sort().slice(-8);
const labs = keys.map(k => { const p = k.split('-'); return MESES_ABR[parseInt(p[1]) - 1] + '/' + p[0].slice(2); });
const vals = keys.map(k => { const v = byM[k]; const t = v.emUso + v.semUso; return t > 0 ? parseFloat((v.emUso / t * 100).toFixed(1)) : null; });

getOrCreateChart('chart-retencao-dash', {
  type: 'line',
  data: {
    labels: labs,
    datasets: [{ data: vals, borderColor: '#10B981',
      backgroundColor: 'rgba(16,185,129,0.12)', borderWidth: 2,
      pointBackgroundColor: '#10B981', pointRadius: 3,
      fill: true, tension: 0.4, spanGaps: true }]
  },
  options: {
    responsive: true, maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
      y: { min: 0, max: 100,
        ticks: { callback: v => v + '%', color: '#94A3B8', font: { size: 9 } },
        grid: { color: 'rgba(148,163,184,0.1)' } },
      x: { ticks: { color: '#94A3B8', font: { size: 9 } }, grid: { display: false } }
    }
  }
});

  // ── Gráficos ─────────────────────────────────────────────
  renderChartMensal(data); renderChartCentro(data); renderChartClasse(data);
  renderChartEconomiaCentro(data); renderChartStatus(data); renderHeatmapAnos();
  renderTableMelhorias();
}

function verificarMeta(pct, centroLabel, metaVal) {
  const chave = `${centroLabel}-${new Date().toLocaleDateString('pt-BR')}`;

  if (STATE.metaNotificada.has(chave)) return; // já notificou hoje

  if (pct >= 100) {
    STATE.metaNotificada.add(chave);
    toast(`🏆 Meta atingida! ${centroLabel} alcançou ${pct.toFixed(1)}% da meta de ${fmtMoney(metaVal)}!`, 'success', 'meta-alerta');
    addLog('Meta Atingida', `${centroLabel} — ${pct.toFixed(1)}% (${fmtMoney(metaVal)})`);
    dispararConfettiMeta(); // ← visual comemorativo
  } else if (pct >= 80 && pct < 100) {
    STATE.metaNotificada.add(chave);
    toast(`📈 Quase lá! ${centroLabel} está em ${pct.toFixed(1)}% da meta.`, 'info', 'meta-alerta');
  }
}

// ============================================================
// CHARTS
// ============================================================
const COLORS = ['#0078d4','#50e3c2','#f7c948','#e74c3c','#27ae60','#9b59b6','#e67e22','#1abc9c','#e91e63','#3498db','#2ecc71','#f39c12','#8e44ad','#16a085','#c0392b'];

function destroyChart(id) 
{ if (STATE.charts[id]) { STATE.charts[id].destroy(); delete STATE.charts[id]; } 
}

function getOrCreateChart(id, config) {
  destroyChart(id);
  const canvas = document.getElementById(id);
  if (!canvas) return null;
  STATE.charts[id] = new Chart(canvas.getContext('2d'), config);
  return STATE.charts[id];
}

const refreshCharts = debounce(() => {
  if (!STATE.data.length) return;
  renderDashboard();
  const active = document.querySelector('.page.active')?.id;
  if (active === 'page-analytics') renderAnalytics();
  if (active === 'page-centros')   renderCentros();
  if (active === 'page-ranking')   renderRanking();
}, 300);

function chartDefaults(type) {
  const txt  = getComputedStyle(document.documentElement).getPropertyValue('--text').trim();
  const txt2 = getComputedStyle(document.documentElement).getPropertyValue('--text2').trim();
  const bdr  = getComputedStyle(document.documentElement).getPropertyValue('--border').trim();
  return {
    responsive: true, maintainAspectRatio: false,
    plugins: {
      legend: { labels: { color: txt, font: { size: 11 } } },
      tooltip: { backgroundColor: 'rgba(0,0,0,0.8)', padding: 10, cornerRadius: 8 }
    },
    scales: (type !== 'pie' && type !== 'doughnut' && type !== 'polarArea') ? {
      x: { ticks: { color: txt2, font: { size: 10 } }, grid: { color: bdr } },
      y: { ticks: { color: txt2, font: { size: 10 } }, grid: { color: bdr } }
    } : {}
  };
}

function renderChartMensal(data) {
  destroyChart('mensal');
  const months = {};
  data.forEach(d => {
    if (!d.data) return;
    const k = `${d.data.getFullYear()}-${String(d.data.getMonth()+1).padStart(2,'0')}`;
    months[k] = (months[k] || 0) + 1;
  });
  const sorted = Object.keys(months).sort();
  const labels = sorted.map(k => { const [y,m] = k.split('-'); return `${MESES_ABR[+m-1]}/${y.slice(2)}`; });
    getOrCreateChart('chart-mensal', {
    type: 'bar',
    data: { labels, datasets: [{ label: 'Melhorias', data: sorted.map(k => months[k]), backgroundColor: 'rgba(0,120,212,0.7)', borderColor: '#0078d4', borderWidth: 2, borderRadius: 6 }] },
    options: { ...chartDefaults('bar'), plugins: { ...chartDefaults('bar').plugins, legend: { display: false } } }
  });
}

function renderChartCentro(data) {
  destroyChart('centro');
  const centros = {};
  data.forEach(d => { centros[d.centro] = (centros[d.centro] || 0) + 1; });
  const sorted = Object.entries(centros).sort((a, b) => b[1] - a[1]).slice(0, 10);

  // Guarda os labels completos (com código) para o drill-down
  const labelsCompletos = sorted.map(([k]) => k);
  const labelsExibidos  = sorted.map(([k]) => k.split(' - ')[1] || k);

  getOrCreateChart('chart-centro', {
    type: 'bar',
    data: {
      labels: labelsExibidos,
      datasets: [{
        label: 'Melhorias',
        data: sorted.map(([, v]) => v),
        backgroundColor: COLORS.slice(0, sorted.length),
        borderRadius: 6
      }]
    },
    options: {
  ...chartDefaults('bar'),
  indexAxis: 'y',
  plugins: {
    ...chartDefaults('bar').plugins,
    legend: { display: false }
  }
}
  });
}

function renderChartClasse(data) {
  destroyChart('classe');
  const classes = {};
  data.forEach(d => { if (d.classePrimaria) classes[d.classePrimaria] = (classes[d.classePrimaria] || 0) + 1; });

  const labels = Object.keys(classes);
  getOrCreateChart('chart-classe', {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{
        data: Object.values(classes),
        backgroundColor: COLORS,
        borderWidth: 2
      }]
    },
    options: {
      ...chartDefaults('doughnut'),
      plugins: {
        ...chartDefaults('doughnut').plugins,
        legend: { position: 'right', labels: { font: { size: 10 } } },
        tooltip: {
          callbacks: {
            label: ctx => `Melhorias: ${ctx.parsed}`
          }
        }
      },
      onClick: (evt, elements) => {          // ← ADICIONE ISSO
        if (!elements.length) return;
        const classe = labels[elements[0].index];
        ddChartClasse(classe);
      }
    }
  });
  document.getElementById('chart-classe').style.cursor = 'pointer'; // ← E ISSO
}

function renderChartEconomiaCentro(data) {
  const ec = {};
  data.forEach(d => {
    if (d.economia > 0 && String(d.status || '').toUpperCase() === 'APROVADO')
      ec[d.centro] = (ec[d.centro] || 0) + d.economia;
  });
  const sorted = Object.entries(ec).sort((a,b) => b[1]-a[1]).slice(0,8);

  getOrCreateChart('chart-economia-centro', {
    type: 'bar',
    data: {
      labels: sorted.map(([k]) => k.split(' - ')[1] || k),
      datasets: [{
        label: 'Economia R$',
        data: sorted.map(([,v]) => v),
        backgroundColor: 'rgba(80,227,194,0.7)',
        borderColor: '#50e3c2',
        borderWidth: 2,
        borderRadius: 6
      }]
    },
    options: {
      ...chartDefaults('bar'),
      indexAxis: 'y',
      plugins: {
        ...chartDefaults('bar').plugins,
        legend: { display: false },
        tooltip: { callbacks: { label: c => fmtMoney(c.parsed.x) } }
      }
    }
  });
}

function renderChartStatus(data) {
  destroyChart('status');
  const statuses = {};
  data.forEach(d => {
    // Normaliza TUDO para o mesmo padrão
    let s = (d.status || 'Sem Status').trim();
    if (s.toLowerCase() === 'em implantação') s = 'Em Implantação'; // ← I maiúsculo
    statuses[s] = (statuses[s] || 0) + 1;
  });

  const colorMap = {
    'APROVADO':            '27ae60',
    'Em Implantação':      'f39c12',  // ← igual ao normalizado acima
    'Aguardando aprovação':'0078d4',
    'REPROVADO':           'e74c3c',
    'Sem Status':          '94a3b8'
  };

  const labels = Object.keys(statuses);
  getOrCreateChart('chart-status', {
    type: 'pie',
    data: {
      labels,
      datasets: [{
        data: Object.values(statuses),
        backgroundColor: labels.map(s => '#' + (colorMap[s] || '94a3b8')),
        borderWidth: 2
      }]
    },
    options: {
      ...chartDefaults('pie'),
      plugins: {
        ...chartDefaults('pie').plugins,
        legend: { position: 'right', labels: { font: { size: 10 } } },
        tooltip: { callbacks: { label: ctx => `Melhorias: ${ctx.parsed}` } }
      },
      onClick: (evt, elements) => {
        if (!elements.length) return;
        const status = labels[elements[0].index];
        ddChartStatus(status);
      }
    }
  });
  document.getElementById('chart-status').style.cursor = 'pointer';
}

// ══════════════════════════════════════════════════════
// ROI — PAINEL EXPANDIDO (6 gráficos)
// ══════════════════════════════════════════════════════

function renderRoiFaixa(data = STATE.data) {
  const faixas = [
    { label: 'Sem retorno (R$ 0)',      min: 0,     max: 0,        cor: '#64748B' },
    { label: 'Baixo (< R$ 1k)',         min: 0.01,  max: 999,      cor: '#94A3B8' },
    { label: 'Médio (R$ 1k–10k)',       min: 1000,  max: 9999,     cor: '#F59E0B' },
    { label: 'Alto (R$ 10k–50k)',       min: 10000, max: 49999,    cor: '#0078d4' },
    { label: 'Excepcional (> R$ 50k)',  min: 50000, max: Infinity, cor: '#10B981' },
  ];
  const counts = faixas.map(f =>
    data.filter(d =>
      String(d.status || '').toUpperCase() === 'APROVADO' &&
      d.economia >= f.min && d.economia <= f.max
    ).length
  );
  const total = counts.reduce((a, b) => a + b, 0);

  getOrCreateChart('chart-roi-faixa', {
    type: 'bar',
    data: {
      labels: faixas.map(f => f.label),
      datasets: [{
        data: counts,
        backgroundColor: faixas.map(f => f.cor),
        borderRadius: 6,
        borderSkipped: false,
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: ctx => {
              const pct = total > 0 ? (ctx.raw / total * 100).toFixed(1) : 0;
              return ` ${ctx.raw} melhorias (${pct}%)`;
            }
          }
        },
        datalabels: {
          anchor: 'end', align: 'end',
          color: '#94A3B8', font: { size: 10, weight: '700' },
          formatter: (v) => {
            const pct = total > 0 ? (v / total * 100).toFixed(1) : 0;
            return `${v}  (${pct}%)`;
          }
        }
      },
      scales: {
        x: { ticks: { color: '#94A3B8', font: { size: 10 } }, grid: { color: 'rgba(148,163,184,0.1)' } },
        y: { ticks: { color: '#94A3B8', font: { size: 10 } }, grid: { display: false } }
      }
    },
    plugins: [ChartDataLabels]
  });
}

function renderRoiTop10(data = STATE.data) {
  const top = [...data]
  .filter(d => d.economia > 0 && String(d.status || '').toUpperCase() === 'APROVADO')
  .sort((a, b) => b.economia - a.economia)
  .slice(0, 10);

  const labels = top.map(d => {
    const t = d.titulo || '';
    return t.length > 28 ? t.slice(0, 28) + '…' : t;
  });

  const coresABC = ['#10B981', '#0078d4', '#F59E0B', '#94A3B8'];

  getOrCreateChart('chart-roi-top10', {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        data: top.map(d => d.economia),
        backgroundColor: top.map((_, i) => coresABC[Math.floor(i / 2.5)]),
        borderRadius: 6,
        borderSkipped: false,
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        datalabels: {
          anchor: 'end', align: 'end',
          color: '#94A3B8', font: { size: 9, weight: '700' },
          formatter: v => fmtMoney(v)
        },
        tooltip: {
          callbacks: {
            title: (items) => top[items[0].dataIndex]?.titulo || '—',
            label: (item) => `Economia: ${fmtMoney(item.raw)}`,
            afterLabel: (item) => {
              const idx = item.dataIndex;
              return [
                `Centro: ${top[idx]?.centro || '—'}`,
                `Autor: ${top[idx]?.autor || '—'}`
              ];
            }
          }
        }
      },
      scales: {
        x: {
          ticks: { callback: v => fmtMoney(v), maxTicksLimit: 6, color: '#94A3B8', font: { size: 9 } },
          grid: { color: 'rgba(148,163,184,0.1)' }
        },
        y: { ticks: { color: '#94A3B8', font: { size: 10 } }, grid: { display: false } }
      }
    },
    plugins: [ChartDataLabels]
  });
}

function renderRoiAcumulado(data = STATE.data) {
  const byM = {};
  data.forEach(d => {
    if (!d.data) return;
    if (String(d.status || '').toUpperCase() !== 'APROVADO') return;
    const k = `${d.data.getFullYear()}-${String(d.data.getMonth()+1).padStart(2,'0')}`;
    byM[k] = (byM[k] || 0) + d.economia;
  });

  const keys = Object.keys(byM).sort();
  const labs = keys.map(k => { const p = k.split('-'); return MESES_ABR[parseInt(p[1]) - 1] + '/' + p[0].slice(2); });

  let acc = 0;
  const vals = keys.map(k => { acc += byM[k]; return acc; });
  const mensal = keys.map(k => byM[k]);

  getOrCreateChart('chart-roi-acumulado', {
    type: 'bar',
    data: {
      labels: labs,
      datasets: [
        {
          type: 'line',
          label: 'Acumulado',
          data: vals,
          borderColor: '#10B981',
          backgroundColor: 'rgba(16,185,129,0.08)',
          borderWidth: 2,
          pointRadius: 3,
          fill: true,
          tension: 0.4,
          yAxisID: 'y2',
        },
        {
          type: 'bar',
          label: 'No mês',
          data: mensal,
          backgroundColor: 'rgba(0,120,212,0.5)',
          borderRadius: 4,
          borderSkipped: false,
          yAxisID: 'y',
        }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: '#94A3B8', font: { size: 10 }, boxWidth: 12 } },
        datalabels: { display: false },
        tooltip: { callbacks: { label: i => ` ${fmtMoney(i.raw)}` } }
      },
      scales: {
        x: { ticks: { color: '#94A3B8', font: { size: 9 } }, grid: { display: false } },
        y: {
          position: 'left',
          ticks: { callback: v => fmtMoney(v), color: '#94A3B8', font: { size: 9 } },
          grid: { color: 'rgba(148,163,184,0.1)' }
        },
        y2: {
          position: 'right',
          ticks: { callback: v => fmtMoney(v), color: '#10B981', font: { size: 9 } },
          grid: { display: false }
        }
      }
    },
    plugins: [ChartDataLabels]
  });
}

function renderConversao(data = STATE.data) {
  const byM = {};
  data.forEach(d => {
    if (!d.data) return;
    const k = `${d.data.getFullYear()}-${String(d.data.getMonth()+1).padStart(2,'0')}`;
    if (!byM[k]) byM[k] = { total: 0, apr: 0 };
    byM[k].total++;
    if (d.status === 'APROVADO') byM[k].apr++;
  });

  const keys = Object.keys(byM).sort().slice(-12);
  const labs = keys.map(k => { const p = k.split('-'); return MESES_ABR[parseInt(p[1]) - 1] + '/' + p[0].slice(2); });
  const totais = keys.map(k => byM[k].total);
  const aprov  = keys.map(k => byM[k].apr);
  const taxas  = keys.map(k => byM[k].total > 0 ? parseFloat((byM[k].apr / byM[k].total * 100).toFixed(1)) : 0);

  getOrCreateChart('chart-conversao', {
    type: 'bar',
    data: {
      labels: labs,
      datasets: [
        {
          type: 'line',
          label: 'Taxa %',
          data: taxas,
          borderColor: '#F59E0B',
          backgroundColor: 'transparent',
          borderWidth: 2,
          pointRadius: 3,
          tension: 0.4,
          yAxisID: 'y2',
        },
        {
          label: 'Submetidas',
          data: totais,
          backgroundColor: 'rgba(148,163,184,0.35)',
          borderRadius: 4,
          borderSkipped: false,
          yAxisID: 'y',
        },
        {
          label: 'Aprovadas',
          data: aprov,
          backgroundColor: 'rgba(16,185,129,0.7)',
          borderRadius: 4,
          borderSkipped: false,
          yAxisID: 'y',
        }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: '#94A3B8', font: { size: 10 }, boxWidth: 12 } },
        datalabels: { display: false },
        tooltip: { callbacks: { label: i => i.dataset.label === 'Taxa %' ? ` ${i.raw}%` : ` ${i.raw} melhorias` } }
      },
      scales: {
        x: { ticks: { color: '#94A3B8', font: { size: 9 } }, grid: { display: false } },
        y: {
          position: 'left',
          ticks: { color: '#94A3B8', font: { size: 9 } },
          grid: { color: 'rgba(148,163,184,0.1)' }
        },
        y2: {
          position: 'right',
          min: 0, max: 100,
          ticks: { callback: v => v + '%', color: '#F59E0B', font: { size: 9 } },
          grid: { display: false }
        }
      }
    },
    plugins: [ChartDataLabels]
  });
}

function renderRoiClasse(data = STATE.data) {
  const byClasse = {};
  data.forEach(d => {
    const c = d.classePrimaria || 'Não informado';
    if (!byClasse[c]) byClasse[c] = { soma: 0, qtd: 0 };
    if (d.economia > 0) { byClasse[c].soma += d.economia; byClasse[c].qtd++; }
  });

  const classes = Object.keys(byClasse)
    .filter(c => byClasse[c].qtd > 0)
    .sort((a, b) => (byClasse[b].soma / byClasse[b].qtd) - (byClasse[a].soma / byClasse[a].qtd));

  const medias = classes.map(c => parseFloat((byClasse[c].soma / byClasse[c].qtd).toFixed(2)));

  getOrCreateChart('chart-roi-classe', {
    type: 'bar',
    data: {
      labels: classes,
      datasets: [{
        data: medias,
        backgroundColor: classes.map((_, i) => `hsl(${200 + i * 25}, 70%, 55%)`),
        borderRadius: 6,
        borderSkipped: false,
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      // ✅ Permite que os labels saiam para fora do canvas sem cortar
      layout: { padding: { right: 90 } },
      plugins: {
        legend: { display: false },
        datalabels: {
          anchor: 'end',
          align: 'end',
          clamp: false,       // ✅ não força o label para dentro
          clip: false,        // ✅ não corta o label no limite do canvas
          color: '#94A3B8',
          font: { size: 9, weight: 700 },
          formatter: v => fmtMoney(v),
        },
        tooltip: {
          callbacks: { label: i => `ROI médio: ${fmtMoney(i.raw)}` }
        }
      },
      scales: {
        x: { ticks: { callback: v => fmtMoney(v), color: '#94A3B8', font: { size: 9 } }, grid: { color: 'rgba(148,163,184,0.1)' } },
        y: { ticks: { color: '#94A3B8', font: { size: 10 } }, grid: { display: false } }
      }
    },
    plugins: [ChartDataLabels]
  });
}

function renderEficienciaColab(data = STATE.data) {
  const byColab = {};
  data.forEach(d => {
    if (!d.autor) return;
    if (!byColab[d.autor]) byColab[d.autor] = { soma: 0, qtd: 0 };
    byColab[d.autor].soma += d.economia;
    byColab[d.autor].qtd++;
  });

  const top = Object.entries(byColab)
    .filter(([, v]) => v.qtd >= 2)
    .map(([autor, v]) => ({
      autor,
      media: v.soma / v.qtd,
      qtd: v.qtd,
      soma: v.soma
    }))
    .sort((a, b) => b.media - a.media)
    .slice(0, 10);

  function corPorMedia(media) {
    if (media >= 15000) return '#10B981';
    if (media >= 8000) return '#0078D4';
    if (media >= 4000) return '#F59E0B';
    if (media >= 1000) return '#94A3B8';
    return '#64748B';
  }

  const labs = top.map(t => t.autor.split(' ')[0]);

  getOrCreateChart('chart-eficiencia-colab', {
    type: 'bar',
    data: {
      labels: labs,
      datasets: [{
        data: top.map(t => parseFloat(t.media.toFixed(2))),
        backgroundColor: top.map(t => corPorMedia(t.media)),
        borderRadius: 6,
        borderSkipped: false
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      layout: {
        padding: {
          right: 50
        }
      },
      plugins: {
        legend: { display: false },
        datalabels: {
          anchor: 'end',
          align: 'end',
          clamp: false,
          clip: false,
          color: '#94A3B8',
          font: { size: 9, weight: '700' },
          formatter: v => fmtMoney(v)
        },
        tooltip: {
          callbacks: {
            title: items => top[items[0].dataIndex]?.autor,
            label: item => `Média/melhoria: ${fmtMoney(item.raw)}`,
            afterLabel: item =>
              `Total: ${fmtMoney(top[item.dataIndex].soma)} | Melhorias: ${top[item.dataIndex].qtd}`
          }
        }
      },
      scales: {
        x: {
          ticks: {
            callback: v => fmtMoney(v),
            color: '#94A3B8',
            font: { size: 9 }
          },
          grid: { color: 'rgba(148,163,184,0.1)' }
        },
        y: {
          ticks: {
            color: '#94A3B8',
            font: { size: 10 }
          },
          grid: { display: false }
        }
      }
    },
    plugins: [ChartDataLabels]
  });
}

// 1. ANOS (12 Meses) - SEM BOTÃO
function renderHeatmap(data) {
  heatmapNivel = "anos";
  atualizarBotaoHeatmap();  // ✅ Esconde botão

  const heatmapEl = document.getElementById('heatmap');
  const labelsEl = document.getElementById('heatmap-labels');

  // ✅ FIX: 12 colunas fixas (não anos.length)
  heatmapEl.style.gridTemplateColumns = 'repeat(12, 1fr)';
  labelsEl.style.gridTemplateColumns = 'repeat(12, 1fr)';

  heatmapEl.innerHTML = '';
  labelsEl.innerHTML = '';

  document.getElementById('heatmap-month-detail').style.display = 'none';

  const now = new Date();

  const months = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({
      year: d.getFullYear(),
      month: d.getMonth(),
      label: MESES_ABR[d.getMonth()]
    });
  }

  const counts = months.map(m =>
    data.filter(d =>
      d.data?.getFullYear() === m.year &&
      d.data?.getMonth() === m.month
    ).length
  );
  const maxCount = Math.max(...counts, 1);

  ensureTooltip();
  labelsEl.innerHTML = months.map(m => `<div>${m.label}</div>`).join('');

  months.forEach((m, i) => {
    const count = counts[i];
    const opacity = count > 0 ? (0.15 + (count / maxCount * 0.85)).toFixed(2) : '0.08';

    const cell = document.createElement('div');
    cell.className = 'heatmap-cell';
    cell.style.background = `rgba(0,120,212,${opacity})`;
    cell.style.border = '1px solid rgba(0,120,212,0.15)';
    cell.style.cursor = 'pointer';

    const label = `${MESES_NOME[m.month]} de ${m.year}`;
    const countLabel = count === 0 ? 'Nenhuma melhoria' : `${count} melhoria${count !== 1 ? 's' : ''}`;

    // Tooltip
    cell.addEventListener('mouseenter', (e) => {
      const tip = document.getElementById('heatmap-tooltip');
      tip.innerHTML = `
        <div style="font-weight:700;margin-bottom:3px;color:var(--text1)">${label}</div>
        <div style="color:${count > 0 ? 'var(--accent)' : 'var(--text2)'}">
          ${count > 0 ? '✅' : '○'} ${countLabel}
        </div>
        ${count > 0 ? `<div style="font-size:10px;color:var(--text2);margin-top:4px">Clique para ver os meses</div>` : ''}
      `;
      tip.style.display = 'block';
      tip.style.left = (e.clientX + 14) + 'px';
      tip.style.top = (e.clientY - 48) + 'px';
    });

    cell.addEventListener('mousemove', (e) => {
      document.getElementById('heatmap-tooltip').style.left = (e.clientX + 14) + 'px';
      document.getElementById('heatmap-tooltip').style.top = (e.clientY - 48) + 'px';
    });

    cell.addEventListener('mouseleave', () => {
      document.getElementById('heatmap-tooltip').style.display = 'none';
    });

    cell.onclick = () => {
      document.getElementById('heatmap-tooltip').style.display = 'none';
      renderHeatmapMeses(m.year);  // ✅ Para meses
    };

    heatmapEl.appendChild(cell);
  });
}

// 2. DIAS - CORRIGIDO
function renderHeatmapDias(mes, ano) {
  heatmapNivel = "dias";
  mesExpandido = ano;  // Número (para renderHeatmapMeses)
  atualizarBotaoHeatmap();  // ✅ Botão moderno

  const diasNoMes = new Date(ano, mes + 1, 0).getDate();
  const data = STATE.data;

  ensureTooltip();

  // Pré-calcula counts
  const counts = [];
  for (let d = 1; d <= diasNoMes; d++) {
    counts.push(data.filter(r =>
      r.data?.getFullYear() === ano &&
      r.data?.getMonth() === mes &&
      r.data?.getDate() === d
    ).length);
  }
  const maxCount = Math.max(...counts, 1);

  const heatmapEl = document.getElementById('heatmap');
  const labelsEl = document.getElementById('heatmap-labels');

  heatmapEl.className = 'heatmap';
  labelsEl.className = 'heatmap-labels';
  labelsEl.style.gridTemplateColumns = `repeat(${diasNoMes}, 1fr)`;
  heatmapEl.style.gridTemplateColumns = `repeat(${diasNoMes}, 1fr)`;
  labelsEl.innerHTML = Array.from({length: diasNoMes}, (_, i) =>
    `<div style="font-size:9px">${i + 1}</div>`
  ).join('');
  heatmapEl.innerHTML = '';

  counts.forEach((count, i) => {
    const dia = i + 1;
    const opacity = count > 0 ? (0.15 + (count / maxCount * 0.85)).toFixed(2) : '0.08';

    const cell = document.createElement('div');
    cell.className = 'heatmap-cell';
    cell.style.background = `rgba(0,120,212,${opacity})`;
    cell.style.border = '1px solid rgba(0,120,212,0.15)';
    cell.style.cursor = count > 0 ? 'pointer' : 'default';

    const diasSemana = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
    const diaSemana = diasSemana[new Date(ano, mes, dia).getDay()];
    const label = `${diaSemana}, ${String(dia).padStart(2,'0')} de ${MESES_ABR[mes]} de ${ano}`;
    const countLabel = count === 0 ? 'Nenhuma melhoria' : `${count} melhoria${count !== 1 ? 's' : ''}`;

    cell.addEventListener('mouseenter', (e) => {
      const tip = document.getElementById('heatmap-tooltip');
      tip.innerHTML = `
        <div style="font-weight:700;margin-bottom:3px;color:var(--text1)">${label}</div>
        <div style="color:${count > 0 ? 'var(--accent)' : 'var(--text2)'}">
          ${count > 0 ? '✅' : '○'} ${countLabel}
        </div>`;
      tip.style.display = 'block';
      tip.style.left = (e.clientX + 14) + 'px';
      tip.style.top = (e.clientY - 48) + 'px';
    });

    cell.addEventListener('mousemove', (e) => {
      const tip = document.getElementById('heatmap-tooltip');
      tip.style.left = (e.clientX + 14) + 'px';
      tip.style.top = (e.clientY - 48) + 'px';
    });

    cell.addEventListener('mouseleave', () => {
      document.getElementById('heatmap-tooltip').style.display = 'none';
    });

    if (count > 0) {
      cell.onclick = () => {
        hideTooltip();
        const rows = STATE.data.filter(r =>
          r.data?.getFullYear() === ano &&
          r.data?.getMonth() === mes &&
          r.data?.getDate() === dia
        );
        openDrilldown(
          `${dia} de ${MESES_ABR[mes]} de ${ano}`,
          `${rows.length} melhoria${rows.length !== 1 ? 's' : ''} neste dia`,
          rows,
          'melhorias'
        );
      };
    }

    heatmapEl.appendChild(cell);
  });

  const totalMes = counts.reduce((a, b) => a + b, 0);

document.getElementById('heatmap-month-detail').innerHTML = `
  <div style="font-weight:600;font-size:13px;margin-bottom:6px">
    📅 ${MESES_ABR[mes]} de ${ano}
  </div>
  ${totalMes > 0
    ? `<button onclick="abrirModalMesCompleto(${ano},${mes})" 
              style="background:linear-gradient(135deg,var(--accent),#5a67d8);color:white;border:none;padding:8px 16px;border-radius:20px;font-size:12px;font-weight:600;cursor:pointer;width:100%;margin-top:4px">
         📊 Ver TODAS ${totalMes} melhorias do mês
       </button>`
    : `<div style="font-size:12px;color:var(--text2);font-style:italic;text-align:center;padding:6px 0;margin-top:4px">
         🚫 Nenhuma melhoria neste mês
       </div>`
  }
`;

document.getElementById('heatmap-month-detail').style.display = 'block';

// ✅ REMOVIDO: const backBtn duplicado (usa atualizarBotaoHeatmap)
}

function ensureTooltip() {
  if (!document.getElementById('heatmap-tooltip')) {
    const tip = document.createElement('div');
    tip.id = 'heatmap-tooltip';
    tip.style.cssText = `display:none;position:fixed;z-index:9999;background:var(--bg2);border:1px solid var(--border);border-radius:8px;padding:8px 12px;font-size:12px;color:var(--text1);pointer-events:none;white-space:nowrap;box-shadow:0 4px 16px rgba(0,0,0,0.35);`;
    document.body.appendChild(tip);
  }
}

function showTooltip(e, title, count, countLabel, actionText = '') {
  const tip = document.getElementById('heatmap-tooltip');
  tip.innerHTML = `
    <div style="font-weight:700;margin-bottom:3px;color:var(--text1)">${title}</div>
    <div style="color:${count > 0 ? 'var(--accent)' : 'var(--text2)'}">
      ${count > 0 ? '✅' : '○'} ${countLabel}
    </div>
    ${actionText ? `<div style="font-size:10px;color:var(--text2);margin-top:4px">${actionText}</div>` : ''}`;
  tip.style.display = 'block';
  tip.style.left = (e.clientX + 14) + 'px';
  tip.style.top = (e.clientY - 48) + 'px';
}

function moveTooltip(e) {
  const tip = document.getElementById('heatmap-tooltip');
  tip.style.left = (e.clientX + 14) + 'px';
  tip.style.top = (e.clientY - 48) + 'px';
}

function hideTooltip() {
  document.getElementById('heatmap-tooltip').style.display = 'none';
}

function getTableFiltered() {
  const status    = document.getElementById('filter-status')?.value || '';
  const centro    = document.getElementById('filter-centro-table')?.value || '';
  const setor     = document.getElementById('filter-setor-table')?.value || '';
  const classe    = document.getElementById('filter-classe')?.value || '';
  const classeSec = document.getElementById('filter-classe-sec')?.value || '';
  const eficacia  = document.getElementById('filter-eficacia-table')?.value || '';
  const ecoFaixa  = document.getElementById('filter-economia-faixa')?.value || '';
  const ano       = document.getElementById('filter-ano-table')?.value || '';
  const mes       = document.getElementById('filter-mes-table')?.value;
  const search    = (document.getElementById('search-input')?.value || '').toLowerCase();

  return STATE.data.filter(d => {
    if (status    && d.status !== status) return false;
    if (centro    && d.centro !== centro) return false;
    if (setor     && d.setor  !== setor)  return false;
    if (classe    && d.classePrimaria    !== classe)    return false;
    if (classeSec && d.classeSecundaria  !== classeSec) return false;
    if (eficacia  && d.statusEficacia   !== eficacia)  return false;
    if (ano       && d.data?.getFullYear() !== parseInt(ano)) return false;
    if (mes !== '' && mes != null && d.data?.getMonth() !== parseInt(mes)) return false;

    if (ecoFaixa) {
      const e = d.economia;
      if (ecoFaixa === 'zero'        && e !== 0)                    return false;
      if (ecoFaixa === 'baixo'       && !(e > 0 && e < 1000))       return false;
      if (ecoFaixa === 'medio'       && !(e >= 1000 && e < 10000))  return false;
      if (ecoFaixa === 'alto'        && !(e >= 10000 && e < 50000)) return false;
      if (ecoFaixa === 'excepcional' && e < 50000)                  return false;
    }

    if (search && ![d.titulo, d.autor, d.setor, d.centro]
      .some(v => v?.toLowerCase().includes(search))) return false;

    return true;
  })
  .sort((a, b) => {
    // 1º critério: data mais recente primeiro
    const dateDiff = (b.data || 0) - (a.data || 0);
    if (dateDiff !== 0) return dateDiff;

    // 2º critério (desempate): NR maior primeiro
    const nrA = parseInt(String(a.nr || '0').replace(/\D+(\d+)$/, '$1')) || 0;
    const nrB = parseInt(String(b.nr || '0').replace(/\D+(\d+)$/, '$1')) || 0;
    return nrB - nrA;
  });
}

// Listeners — cobre todos os filtros
['filter-status','filter-centro-table','filter-setor-table','filter-classe',
 'filter-classe-sec','filter-eficacia-table','filter-economia-faixa',
 'filter-ano-table','filter-mes-table'].forEach(id => {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener('change', () => { STATE.currentPage = 1; renderTableMelhorias(); });
});

document.getElementById('search-input').addEventListener(
  'input',
  debounce(() => {
    STATE.currentPage = 1;
    renderTableMelhorias();
  }, 300)
);

function clearTableFilters() {
  ['filter-status','filter-centro-table','filter-setor-table','filter-classe',
   'filter-classe-sec','filter-eficacia-table','filter-economia-faixa',
   'filter-ano-table','filter-mes-table'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  const s = document.getElementById('search-input');
  if (s) s.value = '';
  STATE.currentPage = 1;
  renderTableMelhorias();
}

const eficaciaOpts = ['No Verificado','EM USO','SEM USO','DESATIVADO'];

function renderTableMelhorias() {
  const data = getTableFiltered();
  const start = (STATE.currentPage - 1) * STATE.rowsPerPage;
  const pageData = data.slice(start, start + STATE.rowsPerPage);
  const isGerAuditoria = STATE.currentProfile === 'gerente_auditoria';
  const podeEditar     = isLogado();

  const sc = {
    'APROVADO':             'success',
    'Em implantação':       'warning',
    'Aguardando aprovação': 'info',
    'REPROVADO':            'danger'
  };
  const ec = {
    'No prazo':       'success',
    'Pendente':       'warning',
    'EM USO':         'info',
    'DESATIVADO':     'neutral',
    'Não Verificado': 'neutral',
    'No Verificado':  'neutral'
  };

  const rowBg = {
    'APROVADO':             'rgba(39,174,96,0.07)',
    'Em implantação':       'rgba(243,156,18,0.07)',
    'Aguardando aprovação': 'rgba(0,120,212,0.07)',
    'REPROVADO':            'rgba(231,76,60,0.07)'
  };
  const rowBgHover = {
    'APROVADO':             'rgba(39,174,96,0.14)',
    'Em implantação':       'rgba(243,156,18,0.14)',
    'Aguardando aprovação': 'rgba(0,120,212,0.14)',
    'REPROVADO':            'rgba(231,76,60,0.14)'
  };

  const inp = `padding:3px 5px;border-radius:6px;border:1px solid var(--border);
               background:var(--bg2);color:var(--text);font-size:11px;
               width:100%;box-sizing:border-box;min-width:0;max-width:100%`;

  document.getElementById('melhorias-tbody').innerHTML = pageData.length
    ? pageData.map(d => {
        const linkEscapado = d.link
          ? d.link.replace(/\\/g, '\\\\').replace(/'/g, '&apos;')
          : '';

        const bg      = rowBg[d.status]      || 'transparent';
        const bgHover = rowBgHover[d.status] || 'var(--bg3)';

        const motivoAtual = d.motivoStatus || STATUS_MOTIVOS_PADRAO[d.status] || '';
        const motivoSafe  = escapeHtml(motivoAtual); 

        const statusCell = isGerAuditoria
        ? `<div class="inline-status-container" style="display:flex;flex-direction:column;align-items:center;gap:4px;min-width:140px;">
            <select class="mel-inline-select"
              data-id="${d.id}" data-field="status"
              onchange="saveInlineEdit(this)"
              style="font-size:10px;font-weight:700;padding:3px 6px;border-radius:20px;
                    border:1px solid var(--border);background:var(--bg3);color:var(--text);
                    cursor:pointer;outline:none;max-width:160px;">
              ${STATUS_OPTS.map(s =>
                `<option value="${s}" ${d.status === s ? 'selected' : ''}>${s}</option>`
              ).join('')}
            </select>
            <div style="display:flex;align-items:center;justify-content:center;gap:4px;max-width:160px;width:100%;">
              ${motivoAtual
                ? `<span style="font-size:10px;color:var(--text2);font-style:italic;
                                flex:1;overflow:hidden;text-overflow:ellipsis;
                                white-space:nowrap;text-align:center;" title="${motivoSafe}">${motivoSafe}</span>`
                : `<span style="font-size:10px;color:var(--text2);opacity:0.5;font-style:italic;text-align:center;">
                    Sem motivo</span>`
              }
              <button onclick="event.stopPropagation();abrirModalMotivo('${d.id}')"
                title="Editar motivo do status"
                style="flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;
                      padding:3px 7px;border-radius:6px;cursor:pointer;
                      background:rgba(245,158,11,0.18);border:1px solid rgba(245,158,11,0.45);
                      font-size:11px;color:var(--accent);font-weight:700;
                      line-height:1;transition:background .15s;"
                onmouseover="this.style.background='rgba(245,158,11,0.35)'"
                onmouseout="this.style.background='rgba(245,158,11,0.18)'">
                ✏️
              </button>
            </div>
          </div>`
        : `<div style="display:flex;flex-direction:column;align-items:center;gap:3px;min-width:120px;width:100%;">
            <span class="badge badge-${sc[d.status] || 'neutral'}">${d.status || '—'}</span>
            ${motivoAtual
              ? `<span style="font-size:10px;color:var(--text2);font-style:italic;
                              line-height:1.3;max-width:160px;overflow:hidden;
                              text-overflow:ellipsis;white-space:nowrap;
                              display:block;text-align:center;" title="${motivoSafe}">${motivoSafe}</span>`
              : ''}
          </div>`;

        const btnDeletar = isGerAuditoria
          ? `<button
              onclick="confirmarDeletar('${d.id}', '${escapeHtml(d.titulo || '')}')"
              style="display:inline-flex;align-items:center;justify-content:center;
                      width:26px;height:26px;border-radius:6px;cursor:pointer;
                      background:rgba(231,76,60,0.12);color:#e74c3c;
                      font-size:14px;font-weight:600;
                      border:1px solid rgba(231,76,60,0.3);transition:background .2s;flex-shrink:0;"
              onmouseover="this.style.background='rgba(231,76,60,0.25)'"
              onmouseout="this.style.background='rgba(231,76,60,0.12)'"
              title="Deletar melhoria">🗑️</button>`
          : '';

        const btnEditar = podeEditar
          ? `<button
              onclick="abrirEdicaoInline('${d.id}')"
              style="display:inline-flex;align-items:center;justify-content:center;
                      width:26px;height:26px;border-radius:6px;cursor:pointer;
                      background:rgba(100,116,139,0.12);color:var(--text2);
                      font-size:14px;font-weight:600;
                      border:1px solid rgba(100,116,139,0.3);transition:background .2s;flex-shrink:0;"
              onmouseover="this.style.background='rgba(100,116,139,0.25)'"
              onmouseout="this.style.background='rgba(100,116,139,0.12)'"
              title="Editar melhoria">✏️</button>`
          : '';

        const centroParts  = d.centro.split(' - ');
        const centroNome   = escapeHtml(centroParts[1] || d.centro);
        const centroPrefix = centroParts.length > 1 ? escapeHtml(centroParts[0]) : null;

        return `
          <tr id="row-${d.id}"
            style="cursor:pointer;transition:background 0.15s;background:${bg}"
            onmouseover="this.style.background='${bgHover}'"
            onmouseout="this.style.background='${bg}'"
            onclick="if(!event.target.closest('button') && !event.target.closest('select')) gerarFichaPDF('${d.id}')">

            <td style="font-weight:700;white-space:nowrap;text-align:center;">${escapeHtml(d.nr) || '—'}</td>
            
            <td style="white-space:nowrap;text-align:center;">${d.data ? d.data.toLocaleDateString('pt-BR') : '—'}</td>

            <td style="font-size:11px;min-width:80px;max-width:90px;text-align:center;">
              <div style="display:flex;flex-direction:column;gap:1px;align-items:center;width:100%;">
                <span style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;text-align:center;" title="${centroNome}">${centroNome}</span>
                ${centroPrefix ? `<span style="font-size:10px;color:var(--text2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;text-align:center;" title="${centroPrefix}">"${centroPrefix}"</span>` : ''}
              </div>
            </td>

            <td style="min-width:180px;word-break:break-word;white-space:normal;line-height:1.4">${escapeHtml(d.titulo)}</td>
            
            <td style="font-size:11px;white-space:nowrap">${escapeHtml(d.setor)}</td>
            
            <td style="min-width:120px">${authorChips(d.autor)}</td>
            
            <td style="white-space:nowrap;text-align:center;">
              <span class="badge badge-info">${d.classePrimaria || '—'}</span>
            </td>
            
            <td style="font-weight:600;white-space:nowrap;color:${d.economia > 0 ? 'var(--success)' : 'var(--text2)'}">
              ${d.economia > 0 ? fmtMoney(d.economia) : '—'}
            </td>
            
            <td style="white-space:nowrap;text-align:center;">
              <span style="font-weight:700;color:var(--accent3)">${d.pontos}</span>
            </td>
            
            <td style="white-space:nowrap;text-align:center;">${statusCell}</td>

            <td style="white-space:nowrap;text-align:center;">
              <span class="badge badge-${ec[d.statusEficacia] || 'neutral'}">${d.statusEficacia || '—'}</span>
            </td>

            <td style="min-width:110px;text-align:center;">
              <div style="display:flex;gap:3px;justify-content:center;align-items:center;">

                <button class="btn-ficha btn-gerar-ficha" data-id="${d.id}"
                  title="Gerar Ficha PDF"
                  style="display:inline-flex;align-items:center;justify-content:center;
                        width:26px;height:26px;border-radius:6px;cursor:pointer;
                        background:rgba(245,158,11,0.15);color:#f59e0b;
                        font-size:14px;font-weight:600;
                        border:1px solid rgba(245,158,11,0.3);transition:background .2s;flex-shrink:0;"
                  onmouseover="this.style.background='rgba(245,158,11,0.3)'"
                  onmouseout="this.style.background='rgba(245,158,11,0.15)'">
                  🗒️
                </button>

                <button
                  onclick="event.stopPropagation();abrirModalLink('${d.id}')"
                  style="display:inline-flex;align-items:center;justify-content:center;
                        width:26px;height:26px;border-radius:6px;cursor:pointer;
                        background:${d.link || d.link_arquivo ? 'rgba(0,120,212,0.15)' : 'rgba(231,76,60,0.08)'};
                        color:${d.link || d.link_arquivo ? '#3b82f6' : '#e74c3c'};
                        font-size:14px;font-weight:600;
                        border:1px solid ${d.link || d.link_arquivo ? 'rgba(0,120,212,0.3)' : 'rgba(231,76,60,0.25)'};
                        transition:background .2s;flex-shrink:0;"
                  onmouseover="this.style.background='${d.link || d.link_arquivo ? 'rgba(0,120,212,0.3)' : 'rgba(231,76,60,0.2)'}'"
                  onmouseout="this.style.background='${d.link || d.link_arquivo ? 'rgba(0,120,212,0.15)' : 'rgba(231,76,60,0.08)'}'"
                  title="${d.link || d.link_arquivo ? 'Ver/editar link' : 'Sem link — clique para adicionar'}">
                  ${d.link || d.link_arquivo ? '🔗' : '🚫'}
                </button>

                ${btnEditar}
                ${btnDeletar}

              </div>
            </td>
            
          </tr>`;
      }).join('')
    : '<tr><td colspan="12" style="text-align:center;padding:40px;color:var(--text2)">Nenhum registro encontrado</td></tr>';

  renderPagination(data.length);

  document.getElementById('melhorias-tbody').querySelectorAll('.btn-gerar-ficha')
    .forEach(btn => {
      btn.addEventListener('click', () => gerarFichaPDF(btn.dataset.id));
    });
}

// ============================================================
// UPLOAD HISTORY
// ============================================================
function renderUploadHistory() {
  const el = document.getElementById('upload-history-list');
  if (!el) return;

  if (!STATE.uploadHistory.length) {
    el.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">📭</div>
        <div class="empty-title">Nenhum upload realizado ainda</div>
        <div class="empty-sub">O histórico aparecerá aqui após o primeiro envio</div>
      </div>`;
    return;
  }

  el.innerHTML = STATE.uploadHistory.map((h, i) => `
    <div class="upload-history-item ${i === 0 ? 'is-latest' : ''}">
      <div class="upload-history-top">
        <span class="upload-history-icon">${i === 0 ? '✅' : '📁'}</span>

        <div class="upload-history-main">
          <div class="upload-history-name">${escapeHtml(h.name)}</div>
          <div class="upload-history-date">${h.date}</div>
        </div>
      </div>

      <div class="upload-history-stats">
        <div class="upload-history-stat">
          <div class="upload-history-stat-value stat-melhorias">${h.rows}</div>
          <div class="upload-history-stat-label">melhorias</div>
        </div>

        <div class="upload-history-stat">
          <div class="upload-history-stat-value stat-novos">${h.novos ?? 0}</div>
          <div class="upload-history-stat-label">novos</div>
        </div>

        <div class="upload-history-stat">
          <div class="upload-history-stat-value stat-atualizados">${h.atualizados ?? 0}</div>
          <div class="upload-history-stat-label">atualizados</div>
        </div>
      </div>
    </div>
  `).join('');
}

// ── Estado temporário do modal mensal ────────────────────────
let _editMetaCentro = null;
let _editMetaAno    = null;

function addCentroMeta() {
  const centro = document.getElementById('meta-centro').value;
  const ano = parseInt(document.getElementById('meta-ano').value);

  if (!centro || centro === 'Selecione...' || !ano) {
    toast('Selecione um centro fabril e o ano.', 'warning');
    return;
  }

  const jaExiste = STATE.metas.some(m =>
    (m.centro || m.centro_fabril) === centro && parseInt(m.ano) === ano
  );

  if (jaExiste) {
    toast('Este centro já possui metas para este ano. Clique em "Editar".', 'warning');
    return;
  }

  openMetaMensalModal(centro, ano);
}

function openMetaMensalModal(centro, ano) {
  editMetaCentro = centro;
  editMetaAno = ano;
  const isGer = isAuditoria();

  document.getElementById('mm-title').textContent = `Metas Mensais — ${centro}`;
  document.getElementById('mm-sub').textContent = `Ano ${ano} — Defina a meta de economia (R$) e quantidade para cada mês`;

  const meses = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho',
                 'Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];

  if (!document.getElementById('mm-responsive-style')) {
    const style = document.createElement('style');
    style.id = 'mm-responsive-style';
    style.textContent = `
      @media (max-width: 640px) {
        #mm-body .mm-mes-grid {
          grid-template-columns: 1fr !important;
        }
        #mm-body .mm-mes-card {
          box-sizing: border-box;
          width: 100%;
          min-width: 0;
        }
        #mm-body .mm-mes-card input {
          box-sizing: border-box;
          width: 100% !important;
          min-width: 0;
        }
        #mm-body .mm-mes-row {
          flex-wrap: wrap;
        }
        #mm-body .mm-mes-field {
          min-width: 0;
        }
      }
    `;
    document.head.appendChild(style);
  }

  document.getElementById('mm-body').innerHTML = `
    <div class="mm-mes-grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px;min-width:0">
      ${meses.map((nome, idx) => {
        const mesNum = idx + 1;
        const meta = STATE.metas.find(m =>
          (m.centro || m.centro_fabril) === centro &&
          parseInt(m.ano) === ano &&
          (m.periodo || '').toLowerCase() === 'mensal' &&
          parseInt(m.mes) === mesNum
        );
        const eco = meta ? (parseFloat(meta.meta_economia || meta.valor || 0) || 0) : 0;
        const qtd = meta ? (parseInt(meta.meta_quantidade || meta.qtd || 0) || 0) : 0;

        return `
          <div class="mm-mes-card" style="background:var(--bg3);border-radius:8px;padding:12px;border:1px solid var(--border);box-sizing:border-box;min-width:0">
            <div style="font-weight:700;font-size:12px;margin-bottom:10px;color:var(--accent)">${nome}</div>
            <div class="mm-mes-row" style="display:flex;gap:8px;min-width:0">
              <div class="mm-mes-field" style="flex:1;min-width:0">
                <div style="font-size:10px;color:var(--text2);margin-bottom:4px;text-transform:uppercase">Meta R$</div>
                <input type="number" class="form-input" id="mm-eco-${mesNum}"
                  value="${eco}" placeholder="0,00" min="0"
                  style="width:100%;box-sizing:border-box;padding:6px 8px;font-size:12px" ${!isGer ? 'disabled' : ''}>
              </div>
              <div class="mm-mes-field" style="flex:1;min-width:0">
                <div style="font-size:10px;color:var(--text2);margin-bottom:4px;text-transform:uppercase">Meta Qtd</div>
                <input type="number" class="form-input" id="mm-qtd-${mesNum}"
                  value="${qtd}" placeholder="0" min="0"
                  style="width:100%;box-sizing:border-box;padding:6px 8px;font-size:12px" ${!isGer ? 'disabled' : ''}>
              </div>
            </div>
          </div>`;
      }).join('')}
    </div>`;

  const mmBody = document.getElementById('mm-body');
  const mmBodyClone = mmBody.cloneNode(true);
  mmBody.parentNode.replaceChild(mmBodyClone, mmBody);
  mmBodyClone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); saveMetasMensais(); }
  });

  document.querySelector('#meta-mensal-modal .btn-primary').style.display = isGer ? '' : 'none';

  openModal('meta-mensal-modal');
}

async function saveMetasMensais() {
  const centro = _editMetaCentro;
  const ano    = _editMetaAno;
  if (!centro || !ano) return;

  const novas = [];
  for (let mes = 1; mes <= 12; mes++) {
    const eco = parseFloat(document.getElementById(`mm-eco-${mes}`)?.value) || 0;
    const qtd = parseInt(document.getElementById(`mm-qtd-${mes}`)?.value)   || 0;
    novas.push({
      centro, periodo: 'mensal', ano, mes,
      meta_economia: eco, meta_quantidade: qtd,
      justificativa: '', criado_por: STATE.userEmail || 'gerencia'
    });
  }

  if (STATE.supabaseOk) {
    try {
      // ✅ UM único upsert com todos os 12 meses — gera apenas 1 notificação
      const { error } = await sb.from('metas').upsert(novas, {
        onConflict: 'centro,periodo,ano,mes'
      });
      if (error) throw error;
      const { data } = await sb.from('metas').select();
      persistMetas(data ?? STATE.metas);
    } catch(e) {
      toast('Erro ao salvar: ' + e.message, 'error');
      return;
    }
  } else {
    const metasSemEste = STATE.metas.filter(m =>
    !((m.centro || m.centro_fabril) === centro && parseInt(m.ano) === ano)
    );
    persistMetas([...metasSemEste, ...novas]);
  }

  // ✅ Apenas 1 toast
  toast(`Metas de ${centro} · ${ano} salvas com sucesso!`, 'success');
  addLog('Metas mensais salvas', `${centro} · ${ano}`);
  closeModal('meta-mensal-modal');
  renderMetas();
  renderDashboard();
}

function clearMetaForm() {
  document.getElementById('meta-ano').value = new Date().getFullYear();
}

// Registra a função de troca global apenas uma vez para não duplicar escopo
if (!window.changeFactoryYear) {
  window.changeFactoryYear = function(centroNome, direction, total) {
    window.metaFactoryActiveIdx = window.metaFactoryActiveIdx || {};
    let current = window.metaFactoryActiveIdx[centroNome] || 0;
    
    // Faz a rotação cíclica perfeita dos índices
    current = (current + direction + total) % total;
    window.metaFactoryActiveIdx[centroNome] = current;
    
    // Re-renderiza a tela para aplicar as novas posições animadas
    renderMetas();
  };
}

function renderMetas() {
  const isGer = isAuditoria();

  const metaGerOnly = document.getElementById('meta-gerencia-only');
  if (metaGerOnly) metaGerOnly.style.display = isGer ? 'block' : 'none';

  const metaAnalistaMsg = document.getElementById('meta-analista-msg');
  if (metaAnalistaMsg) metaAnalistaMsg.style.display = isGer ? 'none' : 'block';

  const actHdr = document.getElementById('meta-table-actions-header');
  if (actHdr) actHdr.style.display = isGer ? '' : 'none';

  const grupos = {};
  STATE.metas.forEach(m => {
    if ((m.periodo || '').toLowerCase() !== 'mensal') return;

    const centro = (m.centro || m.centro_fabril || 'GLOBAL').trim();
    const ano = parseInt(m.ano) || new Date().getFullYear();
    const key = `${centro}_${ano}`;

    if (!grupos[key]) grupos[key] = { centro, ano, metas: {} };

    const mes = parseInt(m.mes);
    if (mes >= 1 && mes <= 12) grupos[key].metas[mes] = m;
  });

  const container = document.getElementById('metas-cards-grid');
  if (!container) return;

  if (!Object.keys(grupos).length) {
    container.innerHTML = `
      <div style="grid-column:1/-1;text-align:center;padding:60px 20px;color:var(--text2);">
        <div style="font-size:48px;margin-bottom:12px;">🎯</div>
        <div style="font-size:15px;font-weight:600;color:var(--text);margin-bottom:6px;">Nenhuma meta cadastrada</div>
        <div style="font-size:13px;">Use o formulário acima para adicionar metas por centro fabril.</div>
      </div>
    `;
    return;
  }

  const MESESABR = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  const MESESNOME = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  const now = new Date();

  const matchCentro = (d, gCentro) => {
    if (gCentro === 'GLOBAL') return true;
    const dc = (d.centro || d.centro_fabril || '').trim().toLowerCase();
    const gc = gCentro.trim().toLowerCase();
    return dc === gc;
  };

  const gruposPorCentro = {};
  Object.values(grupos).forEach(g => {
    if (!gruposPorCentro[g.centro]) gruposPorCentro[g.centro] = [];
    gruposPorCentro[g.centro].push(g);
  });

  window.metaFactoryActiveIdx = window.metaFactoryActiveIdx || {};

  const styleBlock = `
    <style>
      .metas-modern-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
        gap: 20px 32px;
        padding: 10px 0;
      }
      .factory-stack-wrapper {
        display: flex;
        flex-direction: column;
        margin-bottom: 10px;
        min-width: 0;
      }
      .factory-title-stack {
        font-size: 15px;
        font-weight: 800;
        color: var(--text);
        margin-bottom: 14px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        border-bottom: 2px solid var(--border);
        padding-bottom: 8px;
        gap: 8px;
        min-width: 0;
      }
      .stack-nav-buttons {
        display: flex;
        align-items: center;
        gap: 6px;
        background: var(--bg3);
        padding: 2px 6px;
        border-radius: 20px;
        border: 1px solid var(--border);
        flex-shrink: 0;
      }
      .btn-stack-nav {
        background: transparent;
        border: none;
        color: var(--accent);
        cursor: pointer;
        font-size: 11px;
        padding: 2px 6px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: background 0.2s, transform 0.1s;
      }
      .btn-stack-nav:hover {
        background: var(--border);
      }
      .btn-stack-nav:active {
        transform: scale(0.9);
      }
      .stack-counter {
        font-size: 11px;
        font-weight: 700;
        color: var(--text2);
        min-width: 42px;
        text-align: center;
      }
      .factory-stack {
        position: relative;
        height: 350px;
        width: 100%;
        min-width: 0;
      }
      .meta-card-stacked {
        position: absolute !important;
        top: 0;
        left: 0;
        width: 100%;
        max-width: 100%;
        box-sizing: border-box;
        background: var(--card);
        border: 1px solid var(--border);
        border-radius: var(--radius);
        padding: 20px;
        overflow: hidden;
        cursor: default;
        
        transition: transform 0.45s cubic-bezier(0.34, 1.56, 0.64, 1), 
                    opacity 0.4s ease, 
                    box-shadow 0.4s ease, 
                    border-color 0.25s ease;
      }
      .meta-card-stacked:hover {
        border-color: rgba(245,158,11,0.3) !important;
      }
      .meta-card-stacked:hover .meta-card-glow {
        opacity: 1 !important;
      }

      @media (max-width: 768px) {
        .metas-modern-grid {
          grid-template-columns: 1fr;
          gap: 16px;
        }
        .factory-stack-wrapper {
          width: 100%;
        }
        .factory-stack {
          width: 100%;
        }
        .meta-card-stacked {
          width: 100%;
          max-width: 100%;
          padding: 16px;
        }
      }
    </style>
  `;

  const htmlContent = Object.entries(gruposPorCentro)
    .sort(([centroA], [centroB]) => {
      const numA = parseInt((centroA.match(/\d+/) || [0])[0], 10);
      const numB = parseInt((centroB.match(/\d+/) || [0])[0], 10);
      return numA - numB;
    })
    .map(([centroNome, anosArray]) => {
      anosArray.sort((a, b) => b.ano - a.ano);
      const totalAnos = anosArray.length;

      if (window.metaFactoryActiveIdx[centroNome] === undefined) {
        window.metaFactoryActiveIdx[centroNome] = 0;
      }

      const activeIdx = window.metaFactoryActiveIdx[centroNome];

      const cardsHtml = anosArray.map((g, idx) => {
        const key = `${g.centro}_${g.ano}`;
        const mesSel = metaMesSelecionado[key] ?? now.getMonth();
        const meta = g.metas[mesSel + 1];

        const metaEco = meta ? parseFloat(meta.meta_economia || 0) : 0;
        const metaQtd = meta ? parseInt(meta.meta_quantidade || 0) : 0;

        const melhoriasMes = STATE.data.filter(d =>
          matchCentro(d, g.centro) &&
          d.data instanceof Date &&
          d.data.getFullYear() === parseInt(g.ano) &&
          d.data.getMonth() === mesSel &&
          String(d.status).toUpperCase() === 'APROVADO'
        );

        const realEco = melhoriasMes.reduce((s, d) => s + parseFloat(d.economia || 0), 0);
        const realQtd = melhoriasMes.length;

        const pctEco = metaEco > 0 ? Math.min((realEco / metaEco) * 100, 100) : 0;
        const pctQtd = metaQtd > 0 ? Math.min((realQtd / metaQtd) * 100, 100) : 0;

        const corEco = pctEco >= 100 ? '#27ae60' : pctEco >= 70 ? '#f39c12' : metaEco > 0 ? '#e74c3c' : 'var(--accent)';
        const corQtd = pctQtd >= 100 ? '#27ae60' : pctQtd >= 70 ? '#f39c12' : metaQtd > 0 ? '#e74c3c' : 'var(--accent)';
        const corCard = pctEco >= 100 ? '#27ae60' : pctEco >= 70 ? '#f39c12' : metaEco > 0 ? '#e74c3c' : 'var(--accent)';

        const miniBarras = MESESABR.map((abr, idxMes) => {
          const mes = idxMes + 1;
          const metaMes = g.metas[mes];
          const metaEcoM = metaMes ? parseFloat(metaMes.meta_economia || 0) : 0;
          const metaQtdM = metaMes ? parseInt(metaMes.meta_quantidade || 0) : 0;

          const realMes = STATE.data
            .filter(d =>
              matchCentro(d, g.centro) &&
              d.data instanceof Date &&
              d.data.getFullYear() === parseInt(g.ano) &&
              d.data.getMonth() === idxMes &&
              String(d.status).toUpperCase() === 'APROVADO'
            )
            .reduce((s, d) => s + parseFloat(d.economia || 0), 0);

          const qtdMes = STATE.data.filter(d =>
            matchCentro(d, g.centro) &&
            d.data instanceof Date &&
            d.data.getFullYear() === parseInt(g.ano) &&
            d.data.getMonth() === idxMes &&
            String(d.status).toUpperCase() === 'APROVADO'
          ).length;

          const pct = metaEcoM > 0 ? Math.min((realMes / metaEcoM) * 100, 100) : 0;
          const ecoAtingida = metaEcoM > 0 ? realMes >= metaEcoM : true;
          const qtdAtingida = metaQtdM > 0 ? qtdMes >= metaQtdM : true;
          const ambasAtingidas = ecoAtingida && qtdAtingida;
          const nenhumaAtingida = !ecoAtingida && !qtdAtingida;
          const isMesAtual = idxMes === now.getMonth() && parseInt(g.ano) === now.getFullYear();
          const mesFuturo = parseInt(g.ano) > now.getFullYear() || (parseInt(g.ano) === now.getFullYear() && idxMes > now.getMonth());
          const isSel = idxMes === mesSel;

          const c =
            !metaEcoM && !metaQtdM ? 'var(--border)' :
            ambasAtingidas ? '#27ae60' :
            mesFuturo ? 'var(--border)' :
            isMesAtual ? '#f39c12' :
            nenhumaAtingida ? '#e74c3c' : '#f97316';

          const bgSel = isSel ? 'rgba(0,120,212,0.08)' : 'transparent';
          const borderSel = isSel ? `1px solid ${c}` : '1px solid transparent';

          return `
            <div
              onclick="selectMetaMes('${key.replace(/'/g, "\\'")}', ${idxMes})"
              title="${MESESNOME[idxMes]}&#10;Meta: ${fmtMoney(metaEcoM)}&#10;Realizado: ${fmtMoney(realMes)}&#10;${qtdMes} melhorias"
              style="display:flex;flex-direction:column;align-items:center;gap:3px;cursor:pointer;padding:3px 1px;border-radius:4px;background:${bgSel};border:${borderSel};transition:all 0.2s;opacity:${isSel ? 1 : 0.82};"
            >
              <div style="width:100%;height:32px;background:var(--bg3);border-radius:4px;overflow:hidden;display:flex;align-items:flex-end;${isMesAtual ? 'outline:1px solid var(--accent);' : ''}">
                <div style="width:100%;height:${metaEcoM > 0 ? pct.toFixed(0) : 0}%;background:${c};border-radius:4px;transition:height 0.8s ease;min-height:${metaEcoM > 0 && realMes > 0 ? '3px' : '0'};"></div>
              </div>
              <span style="font-size:8px;color:${isSel ? 'var(--accent)' : isMesAtual ? 'var(--accent3)' : 'var(--text2)'};font-weight:${isSel || isMesAtual ? 700 : 400};">${abr}</span>
            </div>
          `;
        }).join('');

        const relativeIdx = (idx - activeIdx + totalAnos) % totalAnos;
        const isFront = relativeIdx === 0;
        const zIndex = 10 - relativeIdx;
        const opacity = isFront ? 1 : relativeIdx === 1 ? 0.35 : relativeIdx === 2 ? 0.12 : 0;
        const pointerEvents = isFront ? 'auto' : 'none';
        const transform = `translateY(${relativeIdx * 8}px) scale(${1 - relativeIdx * 0.03})`;
        const shadow = isFront ? '0 12px 20px rgba(0,0,0,0.08), 0 2px 6px rgba(0,0,0,0.02)' : '0 2px 6px rgba(0,0,0,0.02)';

        return `
          <div class="meta-card-stacked" style="z-index:${zIndex};opacity:${opacity};pointer-events:${pointerEvents};transform:${transform};box-shadow:${shadow};border-top:3px solid ${corCard};">
            <div class="meta-card-glow" style="position:absolute;top:0;left:0;right:0;height:2px;background:linear-gradient(90deg,transparent,rgba(245,158,11,0.5),transparent);opacity:0;transition:opacity 0.3s ease;pointer-events:none;z-index:2;"></div>
            <span style="position:absolute;right:-4px;bottom: -8px;font-size:54px;opacity:0.05;pointer-events:none;">🎯</span>

            <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin-bottom:14px;">
              <div class="meta-card-title-wrap">
                <span class="meta-card-title-icon">🏭</span>
                <div style="min-width:0;flex:1;">
                  <div class="meta-card-title-text" title="${g.centro}">${g.centro}</div>
                  <div style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:.4px;margin-top:2px;">Ano ${g.ano}</div>
                </div>
              </div>

              <div style="display:flex;gap:6px;align-items:center;flex-shrink:0;">
                ${isGer ? `
                  <button class="btn btn-ghost" style="padding:4px 10px;font-size:11px;" onclick="openMetaMensalModal('${g.centro.replace(/'/g, "\\'")}', ${g.ano})">Editar</button>
                  <button class="btn btn-danger" style="padding:4px 10px;font-size:11px;" onclick="deleteCentroMeta('${g.centro.replace(/'/g, "\\'")}', ${g.ano})">🗑</button>
                ` : ''}
              </div>
            </div>

            <div style="font-size:10px;color:var(--text2);margin-bottom:8px;display:flex;align-items:center;gap:6px;">
              <span style="text-transform:uppercase;letter-spacing:.3px;">Visualizando</span>
              <span style="color:var(--accent);font-weight:700;font-size:11px;">${MESESNOME[mesSel]} ${g.ano}</span>
              ${meta ? '' : '<span style="color:var(--text2);font-size:10px;">sem meta definida</span>'}
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:14px;">
              <div style="background:var(--bg3);border-radius:8px;padding:10px 12px;">
                <div style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:.3px;margin-bottom:4px;">Economia</div>
                <div style="font-size:13px;font-weight:800;color:${corEco};white-space:nowrap;">${fmtMoney(realEco)}</div>
                <div style="font-size:10px;color:var(--text2);margin-top:1px;">de ${fmtMoney(metaEco)}</div>
                <div style="background:var(--bg);border-radius:3px;height:4px;overflow:hidden;margin-top:6px;">
                  <div style="height:100%;width:${pctEco.toFixed(0)}%;background:${corEco};border-radius:3px;transition:width 1s ease;"></div>
                </div>
                <div style="font-size:10px;font-weight:700;color:${corEco};margin-top:3px;">${pctEco.toFixed(1)}% atingido</div>
              </div>

              <div style="background:var(--bg3);border-radius:8px;padding:10px 12px;">
                <div style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:.3px;margin-bottom:4px;">Melhorias</div>
                <div style="font-size:13px;font-weight:800;color:${corQtd};white-space:nowrap;">${realQtd} <span style="font-size:10px;font-weight:400;color:var(--text2);">de ${metaQtd}</span></div>
                <div style="font-size:10px;color:var(--text2);margin-top:1px;">melhorias</div>
                <div style="background:var(--bg);border-radius:3px;height:4px;overflow:hidden;margin-top:6px;">
                  <div style="height:100%;width:${pctQtd.toFixed(0)}%;background:${corQtd};border-radius:3px;transition:width 1s ease;"></div>
                </div>
                <div style="font-size:10px;font-weight:700;color:${corQtd};margin-top:3px;">${pctQtd.toFixed(1)}% atingido</div>
              </div>
            </div>

            <div style="margin-bottom:4px;">
              <div style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:.3px;margin-bottom:6px;">Progresso Mensal</div>
              <div style="display:grid;grid-template-columns:repeat(12,1fr);gap:3px;">
                ${miniBarras}
              </div>
            </div>

            <div style="margin-top:12px;border-top:1px solid var(--border);padding-top:10px;">
              <button
                onclick="ddMetaCentro('${g.centro.replace(/'/g, "\\'")}', ${g.ano})"
                style="width:100%;background:var(--bg3);border:none;border-radius:6px;padding:7px;font-size:11px;font-weight:600;color:var(--accent);cursor:pointer;transition:background .2s"
                onmouseover="this.style.background='var(--border)'"
                onmouseout="this.style.background='var(--bg3)'"
              >
                Ver detalhes mensais
              </button>
            </div>
          </div>
        `;
      }).join('');

      return `
        <div class="factory-stack-wrapper">
          <div class="factory-title-stack">
            <div class="factory-title-stack-main">
              <span class="factory-title-stack-icon">🏭</span>
              <span class="factory-title-stack-text" title="${centroNome}">${centroNome}</span>
            </div>
            ${totalAnos > 1 ? `
              <div class="stack-nav-buttons">
                <button onclick="changeFactoryYear('${centroNome.replace(/'/g, "\\'")}', 1, ${totalAnos})" class="btn-stack-nav" title="Descer o Ano">▼</button>
                <span class="stack-counter">${anosArray[activeIdx].ano}</span>
                <button onclick="changeFactoryYear('${centroNome.replace(/'/g, "\\'")}', -1, ${totalAnos})" class="btn-stack-nav" title="Subir o Ano">▲</button>
              </div>
            ` : `
              <span style="font-size:11px;font-weight:600;color:var(--text2);background:var(--bg3);padding:2px 8px;border-radius:10px;border:1px solid var(--border);flex-shrink:0;">${anosArray[0].ano}</span>
            `}
          </div>

          <div class="factory-stack">
            ${cardsHtml}
          </div>
        </div>
      `;
    }).join('');

  container.innerHTML = `${styleBlock}<div class="metas-modern-grid">${htmlContent}</div>`;
}

// ✅ Chamado ao clicar em um mês no PROGRESSO MENSAL
function selectMetaMes(key, mesIdx) {
  metaMesSelecionado[key] = mesIdx;
  renderMetas(); // re-renderiza apenas os cards
}

// Variáveis de estado para o modal de remover metas
let _deletarMetaCentro = null;
let _deletarMetaAno    = null;

function abrirModalDeletarMetaCentro(centro, ano) {
  _deletarMetaCentro = centro;
  _deletarMetaAno    = ano;
  document.getElementById('deletar-meta-centro-label').textContent =
    `${centro} · ${ano}`;
  openModal('deletar-meta-centro-modal');
}

// =============================================
// PERSISTÊNCIA CENTRALIZADA DE METAS
// =============================================
function persistMetas(novasMetas) {
  STATE.metas = novasMetas;
  localStorage.setItem('metas', JSON.stringify(novasMetas));
  invalidatePages('dashboard', 'metas', 'analytics');
}

async function confirmarDeletarMetaCentro() {
  closeModal('deletar-meta-centro-modal');

  const centro = _deletarMetaCentro;
  const ano    = _deletarMetaAno;
  _deletarMetaCentro = null;
  _deletarMetaAno    = null;

  if (STATE.supabaseOk) {
    try {
      const { error } = await sb.from('metas').delete()
        .eq('centro', centro)
        .eq('ano', ano);
      if (error) throw error;
      const { data } = await sb.from('metas').select();
      if (data) STATE.metas = data;
    } catch(e) {
      toast('Erro ao deletar: ' + e.message, 'error');
      return;
    }
  } else {
    // ✅ mantém cobertura de m.centro e m.centro_fabril (igual à sua versão original)
    STATE.metas = STATE.metas.filter(m =>
      !((m.centro || m.centro_fabril) === centro && parseInt(m.ano) === ano)
    );
  }

  toast('Metas removidas!', 'success');
  addLog('Metas removidas', `${centro} · ${ano}`);
  renderMetas();
  renderDashboard();
}

// Chamada via onclick="deleteCentroMeta(...)" — mantém compatibilidade total
async function deleteCentroMeta(centro, ano) {
  abrirModalDeletarMetaCentro(centro, ano);
}

async function deleteMeta(idx) {
  if (!podeAudit()) return;
  const meta = STATE.metas[idx];
  if (!confirm(`Excluir meta de ${meta.centro || meta.centro_fabril}?`)) return;

  if (STATE.supabaseOk && meta.id) {
    const { error } = await sb.from('metas').delete().eq('id', meta.id);
    if (error) { toast('Erro ao excluir: ' + error.message, 'error'); return; }
    const { data } = await sb.from('metas').select('*');
    persistMetas(data ?? STATE.metas);
  } else {
    persistMetas(STATE.metas.filter((_, i) => i !== idx));
  }

  toast('Meta excluída.', 'info');
  addLog('Meta excluída', meta.centro || meta.centro_fabril);
  renderMetas();
  renderDashboard();
}

// ============================================================
// RANKING
// ============================================================
function getLevel(pts) {
  if (pts >= 500) return { name:'Diamante', cls:'level-diamond', icon:'💎' };
  if (pts >= 300) return { name:'Platina',  cls:'level-platinum', icon:'🔷' };
  if (pts >= 150) return { name:'Ouro',     cls:'level-gold',     icon:'🥇' };
  if (pts >= 75)  return { name:'Prata',    cls:'level-silver',   icon:'🥈' };
  return             { name:'Bronze',   cls:'level-bronze',   icon:'🥉' };
}

// ── Estado de paginação ──────────────────────────────────────
let _rankingTodos       = [];
let _rankingPagAtual    = 1;
const _RANK_POR_PAG     = 20;

function renderRanking() {
  const filtro      = document.getElementById('rank-filter-centro').value;
  const filtroAno   = document.getElementById('rank-filter-ano')?.value || '';
  const filtroMes   = document.getElementById('rank-filter-mes')?.value;
  const filtroNivel = document.getElementById('rank-filter-nivel')?.value;

  const dadosFiltrados = STATE.data.filter(d => {
    if (filtro && d.centro !== filtro) return false;
    if (filtroAno && d.data?.getFullYear() != filtroAno) return false;
    if (filtroMes !== '' && filtroMes != null && d.data?.getMonth() != parseInt(filtroMes)) return false;
    return true;
  });

  let ranked;
  if (STATE.pontosData.length && !filtroAno && !filtroMes) {
    ranked = STATE.pontosData
      .filter(p => !filtro || STATE.data.some(d => d.autor === p.autor && d.centro === filtro))
      .sort((a, b) => b.total - a.total);
  } else {
    const map = {};
    dadosFiltrados.forEach(d => {
      if (!d.autor) return;
      if (!map[d.autor]) map[d.autor] = {
        autor: d.autor, total: 0, qtd: 0,
        pontosMelhorias: 0, pontosAnoAnt: 0, pontosExtras: 0, pontosResgatados: 0
      };
      map[d.autor].qtd++;
      if (String(d.status || '').toUpperCase() === 'APROVADO') {
        const pts = Number(d.pontos || 0);
        map[d.autor].total           += pts;
        map[d.autor].pontosMelhorias += pts;
      }
    });
    ranked = Object.values(map).sort((a, b) => b.total - a.total);
  }

  // ✅ Remove colaboradores excluídos de toda a análise
  if (STATE.excluidos?.length) {
  const autoresExcluidos = STATE.excluidos.map(e => e.autor);
  ranked = ranked.filter(r => !autoresExcluidos.includes(r.autor));
  }

  if (filtroNivel) {
    ranked = ranked.filter(r => getLevel(r.total).name === filtroNivel);
  }

  document.getElementById('rank-total-colab').textContent = ranked.length;
  document.getElementById('ranking-sub').textContent =
    STATE.pontosData.length
      ? `Baseado na aba Pontos da planilha (${ranked.length} colaboradores)`
      : `Calculado a partir das melhorias (${ranked.length} colaboradores)`;

  const medals = ['🥇','🥈','🥉'];
  ['rank-1st','rank-2nd','rank-3rd'].forEach((id, i) => {
    const r = ranked[i];
    document.getElementById(id).textContent = r ? r.autor : '—';
    document.getElementById(id + '-pts').textContent = r ? `${fmtNum(r.total)} pontos` : '';
  });

  _rankingTodos    = ranked;
  _rankingPagAtual = 1;

  _renderRankingPagina();

  // ── Gráfico Distribuição de Níveis ──────────────────────────
  const ordem       = ['Bronze','Prata','Ouro','Platina','Diamante'];
  const lvColors    = { Bronze:'#cd7f32', Prata:'#c0c0c0', Ouro:'#ffd700', Platina:'#50e3c2', Diamante:'#0078d4' };
  const lvIcons     = { Bronze:'🥉', Prata:'🥈', Ouro:'🥇', Platina:'💎', Diamante:'💠' };
  const levelCounts = { Bronze:0, Prata:0, Ouro:0, Platina:0, Diamante:0 };
  ranked.forEach(r => levelCounts[getLevel(r.total).name]++);

  const total          = ranked.length;
  const mediaGeral     = total > 0 ? Math.round(ranked.reduce((s,r) => s + r.total, 0) / total) : 0;
  const nivelMaisComum = ordem.reduce((a,b) => levelCounts[a] >= levelCounts[b] ? a : b);
  const elite          = (levelCounts['Platina'] || 0) + (levelCounts['Diamante'] || 0);

  const bdr = getComputedStyle(document.documentElement).getPropertyValue('--border').trim();
  getOrCreateChart('chart-niveis', {
    type: 'bar',
    data: {
      labels: ordem,
      datasets: [{
        data: ordem.map(n => levelCounts[n] || 0),
        backgroundColor: ordem.map(n => lvColors[n] + 'cc'),
        borderColor:     ordem.map(n => lvColors[n]),
        borderWidth: 2, borderRadius: 6, borderSkipped: false
      }]
    },
    options: {
      indexAxis: 'y', responsive: true, maintainAspectRatio: false,
      scales: {
        x: {
          grid: { color: bdr },
          ticks: {
            color: getComputedStyle(document.documentElement).getPropertyValue('--text2').trim(),
            callback: v => fmtNum(v)
          },
          beginAtZero: true
        },
        y: {
          grid: { display: false },
          ticks: {
            color: getComputedStyle(document.documentElement).getPropertyValue('--text2').trim(),
            font: { size: 12, weight: 'bold' },
            callback: (_, i) => `${lvIcons[ordem[i]]} ${ordem[i]}`
          }
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: 'rgba(0,0,0,0.85)', padding: 12, cornerRadius: 8,
          callbacks: {
            label: item => {
              const n   = item.label;
              const qtd = levelCounts[n] || 0;
              const pct = total > 0 ? (qtd / total * 100).toFixed(1) : '0.0';
              return ` ${lvIcons[n]} ${qtd} colaboradores (${pct}%)`;
            }
          }
        },
        datalabels: {
          display: true, anchor: 'end', align: 'end',
          color: getComputedStyle(document.documentElement).getPropertyValue('--text').trim(),
          font: { weight: 'bold', size: 11 },
          formatter: (val, ctx) => {
            const n   = ordem[ctx.dataIndex];
            const pct = total > 0 ? (val / total * 100).toFixed(1) : '0.0';
            return val > 0 ? `${fmtNum(val)} (${pct}%)` : '';
          }
        }
      }
    }
  });

  renderChartTopColab(ranked);

  // ── Legenda: cards + critérios de qualificação ───────────────
  const criterios = {
    Bronze:   { pts: '10 – 99',   desc: 'Primeiros passos na melhoria contínua' },
    Prata:    { pts: '100 – 299', desc: 'Contribuidor regular com histórico consistente' },
    Ouro:     { pts: '300 – 599', desc: 'Referência de engajamento no setor' },
    Platina:  { pts: '600 – 999', desc: 'Alto impacto, melhorias de destaque' },
    Diamante: { pts: '1.000+',    desc: 'Elite — excelência e maior geração de valor' }
  };

  document.getElementById('level-legend').innerHTML = `
  <div style="width:100%;border-top:1px solid var(--border);padding-top:14px">
    <div style="font-size:11px;font-weight:700;color:var(--text2);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:10px">
      Critérios de Qualificação
    </div>

    <div class="level-crit-grid">
      ${ordem.map(n => {
        const qtd = levelCounts[n] || 0;
        const pct = total > 0 ? (qtd/total*100).toFixed(1) : '0.0';
        return `
          <div class="level-crit-card" style="background:var(--bg3);border:1px solid ${lvColors[n]}44;border-top:3px solid ${lvColors[n]};">
            <span class="level-crit-bgicon">${lvIcons[n]}</span>

            <div class="level-crit-head">
              <span class="level-crit-icon">${lvIcons[n]}</span>
              <span class="level-crit-name" style="color:${lvColors[n]}">${n}</span>
              <span class="level-crit-pct" style="color:${lvColors[n]}">${pct}%</span>
            </div>

            <div class="level-crit-qtd">
              <span class="level-crit-qtd-num">${qtd}</span>
              <span class="level-crit-qtd-label">colaboradores</span>
            </div>

            <div class="level-crit-bar">
              <div class="level-crit-bar-fill" style="width:${pct}%;background:${lvColors[n]}"></div>
            </div>

            <div class="level-crit-pts">
              <span style="color:var(--text)">${criterios[n].pts} pts</span>
            </div>

            <div class="level-crit-desc">
              ${criterios[n].desc}
            </div>
          </div>
        `;
      }).join('')}
    </div>

    <div style="width:100%;display:flex;flex-wrap:wrap;justify-content:center;gap:16px;padding:12px 0;border-top:1px solid var(--border);font-size:11px;color:var(--text2);margin-top:8px">
      ${ordem.map(n => `<span style="display:flex;align-items:center;gap:5px"><span style="width:9px;height:9px;border-radius:50%;background:${lvColors[n]};display:inline-block"></span>${n}</span>`).join('')}
    </div>
  </div>
    <div style="width:100%;display:flex;flex-wrap:wrap;justify-content:center;
      gap:16px;padding:12px 0;border-top:1px solid var(--border);
      font-size:11px;color:var(--text2);margin-top:8px">
      <span>👥 <strong style="color:var(--text)">${total}</strong> colaboradores</span>
      <span>📊 Média: <strong style="color:var(--accent)">${fmtNum(mediaGeral)} pts</strong></span>
      <span>🏆 Mais comum: <strong style="color:var(--accent3)">${nivelMaisComum}</strong></span>
      <span>💎 Elite (Platina+Diamante): <strong style="color:var(--success)">${elite}</strong></span>
    </div>`;
}

// ── Renderiza apenas a página atual da lista ─────────────────
function _renderRankingPagina() {
  const busca  = (document.getElementById('rank-search-nome')?.value || '').toLowerCase().trim();
  const lista  = busca
    ? _rankingTodos.filter(r => r.autor.toLowerCase().includes(busca))
    : _rankingTodos;

  const total    = lista.length;
  const totPags  = Math.max(1, Math.ceil(total / _RANK_POR_PAG));
  if (_rankingPagAtual > totPags) _rankingPagAtual = totPags;

  const inicio   = (_rankingPagAtual - 1) * _RANK_POR_PAG;
  const fim      = inicio + _RANK_POR_PAG;
  const pagina   = lista.slice(inicio, fim);
  const maxPts   = _rankingTodos[0]?.total || 1;

  document.getElementById('ranking-sub').textContent = busca
    ? `${total} resultado(s) para "${busca}"`
    : STATE.pontosData.length
      ? `Baseado na aba Pontos da planilha (${_rankingTodos.length} colaboradores)`
      : `Calculado a partir das melhorias (${_rankingTodos.length} colaboradores)`;

  const medals = ['🥇','🥈','🥉'];
  const podiumStyle = [
    { bg: 'linear-gradient(135deg,#fffbea 0%,#fff8d6 100%)', border: 'ffd700', text: 'b8860b' },
    { bg: 'linear-gradient(135deg,#f5f6f8 0%,#eceef2 100%)', border: 'c0c0c0', text: '707080' },
    { bg: 'linear-gradient(135deg,#fff5eb 0%,#ffecd4 100%)', border: 'cd7f32', text: 'a0522d' },
  ];

  document.getElementById('ranking-list').innerHTML = pagina.length
    ? pagina.map((r, iLocal) => {
        const i             = inicio + iLocal;
        const lv            = getLevel(r.total);
        const ptsMelhorias  = r.pontosMelhorias  || 0;
        const ptsAnoAnt     = r.pontosAnoAnt     || 0;
        const ptsExtras     = r.pontosExtras     || 0;
        const ptsResgatados = r.pontosResgatados || 0;
        const qtdMelhorias  = r.qtd || STATE.data.filter(d => d.autor === r.autor).length;
        const ecoColab      = STATE.data.filter(d => d.autor === r.autor).reduce((s,d) => s + (d.economia||0), 0);
        const centroColab   = STATE.data.find(d => d.autor === r.autor)?.centro || '';
        const centroLabel   = centroColab ? (centroColab.split(' - ')[1] || centroColab) : '';
        const autorEscapado = r.autor.replace(/'/g, '&apos;');

        const isPodium  = i < 3;
        const pd        = podiumStyle[i] || null;
        const lvColor   = lv.color || '94A3B8';
        const itemStyle = isPodium
          ? `background:${pd.bg};border:1px solid #${pd.border}44;border-left:4px solid #${pd.border};box-shadow:0 4px 16px #${pd.border}18;`
          : `background:var(--bg3);border:1px solid var(--border);border-left:4px solid #${lvColor}44;`;
        const hoverOut  = isPodium ? `0 4px 16px #${pd.border}18` : 'none';

        return `
          <div class="rank-item" style="
            position:relative;overflow:hidden;
            border-radius:var(--radius);
            padding:12px 16px;margin-bottom:8px;
            display:flex;align-items:center;gap:14px;
            ${itemStyle}
            transition:transform .2s,box-shadow .2s;cursor:pointer"
            onmouseover="this.style.transform='translateY(-2px)';this.style.boxShadow='0 8px 24px rgba(0,0,0,0.15)'"
            onmouseout="this.style.transform='';this.style.boxShadow='${hoverOut}'"
            onclick="ddColaborador('${autorEscapado}')">

            ${isPodium ? `<span style="position:absolute;right:-4px;bottom:-10px;font-size:52px;
              opacity:0.06;pointer-events:none;line-height:1">${medals[i]}</span>` : ''}

            <div style="min-width:32px;text-align:center;flex-shrink:0">
              ${isPodium
                ? `<div style="font-size:20px">${medals[i]}</div>`
                : `<div style="font-size:12px;font-weight:800;color:var(--text2)">#${i+1}</div>`}
            </div>

            <div style="width:36px;height:36px;border-radius:50%;flex-shrink:0;
              background:linear-gradient(135deg,#${isPodium ? pd.border : '0078d4'},#${isPodium ? pd.border+'88' : '50e3c2'});
              display:flex;align-items:center;justify-content:center;
              font-size:14px;font-weight:800;color:${isPodium ? '#'+pd.text : '#fff'}">
              ${r.autor.trim()[0].toUpperCase()}
            </div>

            <div style="flex:1;min-width:0">
              <div class="rank-name" style="font-size:13px;font-weight:700;
                color:${isPodium ? '#'+pd.text : 'var(--text)'};
                white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
                ${r.autor}
              </div>
              <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:3px">
                <span class="level-badge ${lv.cls}">${lv.icon} ${lv.name}</span>
                ${centroLabel   ? `<span style="font-size:10px;color:var(--text2);background:var(--bg);padding:2px 7px;border-radius:10px;border:1px solid var(--border);white-space:nowrap">📍 ${centroLabel}</span>` : ''}
                ${ecoColab > 0  ? `<span style="font-size:10px;color:var(--success);background:var(--bg);padding:2px 7px;border-radius:10px;border:1px solid var(--border);white-space:nowrap">💰 ${fmtMoney(ecoColab)}</span>` : ''}
                ${qtdMelhorias > 0  ? `<span style="font-size:10px;color:var(--text2);background:var(--bg);padding:2px 7px;border-radius:10px;border:1px solid var(--border);white-space:nowrap">🔧 ${qtdMelhorias} melhoria${qtdMelhorias !== 1 ? 's' : ''}</span>` : ''}
                ${ptsMelhorias > 0  ? `<span style="font-size:10px;color:var(--accent);background:var(--bg);padding:2px 7px;border-radius:10px;border:1px solid var(--border);white-space:nowrap">📋 ${fmtNum(ptsMelhorias)} pontos ano atual</span>` : ''}
                ${ptsAnoAnt > 0     ? `<span style="font-size:10px;color:var(--warning);background:var(--bg);padding:2px 7px;border-radius:10px;border:1px solid var(--border);white-space:nowrap">📅 ${fmtNum(ptsAnoAnt)} pontos ano anterior</span>` : ''}
                ${ptsExtras > 0     ? `<span style="font-size:10px;color:var(--success);background:var(--bg);padding:2px 7px;border-radius:10px;border:1px solid var(--border);white-space:nowrap">⭐ ${fmtNum(ptsExtras)} pontos extras</span>` : ''}
                ${ptsResgatados > 0 ? `<span style="font-size:10px;color:var(--danger);background:var(--bg);padding:2px 7px;border-radius:10px;border:1px solid var(--border);white-space:nowrap">🎁 -${fmtNum(ptsResgatados)} pontos resgatados</span>` : ''}
              </div>
            </div>

            <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
              <div class="rank-bar-wrap">
                <div class="rank-bar" style="width:${(r.total / maxPts * 100).toFixed(0)}%;
                  background:${isPodium ? '#'+pd.border : 'var(--accent)'}"></div>
              </div>
              <div style="text-align:right;min-width:75px;flex-shrink:0">
                <div class="rank-pts" style="color:${isPodium ? '#'+pd.text : 'var(--accent)'}">
                  ${fmtNum(r.total)}
                </div>
                <div style="font-size:10px;color:var(--text2);white-space:nowrap">pontos total</div>
              </div>
            </div>
          </div>`;
      }).join('')
    : '<div class="empty-state"><div class="empty-icon">🏆</div><div class="empty-title">Nenhum resultado encontrado</div></div>';

  // ── Paginação com reticências ────────────────────────────────
  const pgWrap = document.getElementById('ranking-pagination');
  if (!pgWrap) return;

  if (total === 0 || totPags <= 1) { pgWrap.innerHTML = ''; return; }

  const infoInicio = inicio + 1;
  const infoFim    = Math.min(fim, total);

  function buildPages(cur, tot) {
    if (tot <= 7) return Array.from({ length: tot }, (_, i) => i + 1);
    const pages = [];
    pages.push(1);
    if (cur > 3) pages.push('...');
    for (let p = Math.max(2, cur - 1); p <= Math.min(tot - 1, cur + 1); p++) pages.push(p);
    if (cur < tot - 2) pages.push('...');
    pages.push(tot);
    return pages;
  }

  const pages = buildPages(_rankingPagAtual, totPags);
  const btns  = pages.map(p =>
    p === '...'
      ? `<span style="padding:0 4px;color:var(--text2);font-size:12px;display:inline-flex;align-items:center">…</span>`
      : `<button class="pg-btn${p === _rankingPagAtual ? ' active' : ''}" onclick="_goRankPag(${p})">${p}</button>`
  ).join('');

  pgWrap.innerHTML = `
    <div class="pagination-info">Exibindo ${infoInicio}–${infoFim} de ${total} colaboradores</div>
    <div class="pagination-btns">
      <button class="pg-btn${_rankingPagAtual === 1 ? ' disabled' : ''}"
        onclick="_goRankPag(${_rankingPagAtual - 1})" ${_rankingPagAtual === 1 ? 'disabled' : ''}>‹</button>
      ${btns}
      <button class="pg-btn${_rankingPagAtual === totPags ? ' disabled' : ''}"
        onclick="_goRankPag(${_rankingPagAtual + 1})" ${_rankingPagAtual === totPags ? 'disabled' : ''}>›</button>
    </div>`;
}

function _goRankPag(p) {
  const busca   = (document.getElementById('rank-search-nome')?.value || '').toLowerCase().trim();
  const lista   = busca ? _rankingTodos.filter(r => r.autor.toLowerCase().includes(busca)) : _rankingTodos;
  const totPags = Math.max(1, Math.ceil(lista.length / _RANK_POR_PAG));
  if (p < 1 || p > totPags) return;
  _rankingPagAtual = p;
  _renderRankingPagina();
}

document.getElementById('rank-filter-centro').addEventListener('change', renderRanking);
document.getElementById('rank-filter-ano')?.addEventListener('change', renderRanking);
document.getElementById('rank-filter-mes')?.addEventListener('change', renderRanking);
document.getElementById('rank-filter-nivel')?.addEventListener('change', renderRanking);

// Filtra apenas a lista, SEM recriar gráficos
function filterRankingLista() {
  _rankingPagAtual = 1;
  _renderRankingPagina();
}

// ============================================================
// ANALYTICS
// ============================================================
function renderAnalytics() {
  if (!STATE.data.length) return;

  // Aguarda o DOM estar pronto antes de instanciar os charts
  const page = document.getElementById('page-analytics');
  if (!page || !page.classList.contains('active')) return;

  renderPareto();
  renderABC();
  renderAcumulado();
  renderSecundaria();
  renderProdutividade();
  renderDiaSemana();
  renderTopVolume();
  renderKpisAnalytics(STATE.data);
  // ── Painel ROI expandido ──
  renderRoiFaixa(STATE.data);
  renderRoiTop10(STATE.data);
  renderRoiAcumulado(STATE.data);
  renderConversao(STATE.data);
  renderRoiClasse(STATE.data);
  renderEficienciaColab(STATE.data);
}

function renderKpisAnalytics(data) {
  const comEco = data.filter(d => d.economia > 0 && String(d.status || '').toUpperCase() === 'APROVADO');
  const roiMedio = comEco.length > 0 ? comEco.reduce((s, d) => s + d.economia, 0) / comEco.length : 0;

  const roiEl    = document.getElementById('kpi-roi-medio');
  const roiSubEl = document.getElementById('kpi-roi-medio-sub');
  if (roiEl)    roiEl.textContent    = fmtMoney(roiMedio);
  if (roiSubEl) roiSubEl.textContent = `${comEco.length} melhorias com economia`;
}  

function renderPareto(data = STATE.data) {
  const ctxEl = document.getElementById('chart-pareto');
  if (!ctxEl) return;

  destroyChart('pareto');
  const eco = {};
  data.forEach(d => {
    if (d.autor && d.economia > 0 && String(d.status || '').toUpperCase() === 'APROVADO')
      eco[d.autor] = (eco[d.autor] || 0) + d.economia;
  });
  const sorted = Object.entries(eco).sort((a,b) => b[1]-a[1]).slice(0,20);
  const total  = sorted.reduce((s,[,v]) => s+v, 0);
  let acc = 0;
  const cumulative = sorted.map(([,v]) => { acc += v; return +((acc/total)*100).toFixed(1); });

  const st   = getComputedStyle(document.documentElement);
  const txt  = st.getPropertyValue('--text').trim();
  const txt2 = st.getPropertyValue('--text2').trim();
  const bdr  = st.getPropertyValue('--border').trim();

  getOrCreateChart('chart-pareto', {
    data: {
      labels: sorted.map(([k]) => k.split(' ')[0]),
      datasets: [
        {
          type:'bar', label:'Economia (R$)',
          data: sorted.map(([,v]) => v),
          backgroundColor:'rgba(0,120,212,0.7)', borderRadius:4, yAxisID:'y'
        },
        {
          type:'line', label:'% Acumulado',
          data: cumulative,
          borderColor:'#f7c948', borderWidth:2, pointRadius:3, tension:0.3, yAxisID:'y1'
        }
      ]
    },
    options: {
      responsive:true, maintainAspectRatio:false,
      scales: {
        y:  { position:'left',  ticks:{ color:txt2, callback:v=>fmtMoney(v) }, grid:{ color:bdr } },
        y1: { position:'right', ticks:{ color:'#f7c948', callback:v=>v+'%' }, grid:{display:false}, min:0, max:100 },
        x:  { ticks:{ color:txt2, font:{size:10}, maxRotation:45 }, grid:{ color:bdr } }
      },
      plugins: {
        legend: { labels: { color: txt, font: { size: 11 } } },
        tooltip: {
          backgroundColor: 'rgba(0,0,0,0.8)',
          padding: 10,
          callbacks: {
            title: items => sorted[items[0].dataIndex][0]
          }
        }
      }
    }
  });
}

function renderABC(data = STATE.data) {
  const eco = {};
  data.forEach(d => {
    if (String(d.status || '').toUpperCase() === 'APROVADO')
      eco[d.centro] = (eco[d.centro] || 0) + d.economia;
  });
  const sorted = Object.entries(eco).sort((a,b)=>b[1]-a[1]);
  const total  = sorted.reduce((s,[,v])=>s+v,0);
  const isSingle = sorted.length === 1; // ← apenas 1 centro = filtro individual

  let acc=0; const colors=[];
  const labels=[],values=[];
  sorted.forEach(([k,v]) => {
    acc+=v; const pct=acc/total;
    if (isSingle) {
      colors.push('#0078d4'); // cor neutra — sem classificação A/B/C
    } else {
      colors.push(pct<=0.8?'#0078d4':pct<=0.95?'#f7c948':'#e74c3c');
    }
    labels.push(k.split(' - ')[1]||k);
    values.push(v);
  });

  getOrCreateChart('chart-abc', {
    type:'bar',
    data:{ labels, datasets:[{ label:'Economia R$', data:values, backgroundColor:colors, borderRadius:4 }] },
    options:{
      ...chartDefaults('bar'),
      indexAxis:'y',
      plugins:{
        ...chartDefaults('bar').plugins,
        legend:{ display: false },
        tooltip:{
          callbacks:{
            label: c => isSingle
              ? `${fmtMoney(c.parsed.x)}`  // ← sem "Classe X" no individual
              : `${fmtMoney(c.parsed.x)} — Classe ${colors[c.dataIndex]==='#0078d4'?'A':colors[c.dataIndex]==='#f7c948'?'B':'C'}`
          }
        }
      }
    }
  });
}

function renderAcumulado() {
  const data = STATE.data;
  const byMonth = {};

  data.forEach(d => {
    if (!d.data) return;
    if (String(d.status || '').toUpperCase() !== 'APROVADO') return;
    const k = `${d.data.getFullYear()}-${String(d.data.getMonth() + 1).padStart(2, '0')}`;
    byMonth[k] = (byMonth[k] || 0) + (parseFloat(d.economia) || 0);
  });

  const sorted = Object.keys(byMonth).sort();
  let acc = 0;
  const cumData = sorted.map(k => {
    acc += byMonth[k];
    return acc;
  });

  getOrCreateChart('chart-acumulado', {
    type: 'line',
    data: {
      labels: sorted.map(k => {
        const [y, m] = k.split('-');
        return `${MESES_ABR[parseInt(m) - 1]}/${y.slice(2)}`;
      }),
      datasets: [{
        label: 'Economia Acumulada',
        data: cumData,
        borderColor: '#50e3c2',
        backgroundColor: 'rgba(80,227,194,0.1)',
        borderWidth: 2,
        fill: true,
        tension: 0.4
      }]
    },
    options: {
      ...chartDefaults('line'),
      plugins: {
        ...chartDefaults('line').plugins,
        legend: { display: false },
        tooltip: { callbacks: { label: c => fmtMoney(c.parsed.y) } }
      }
    }
  });
}

function renderSecundaria(data = STATE.data) {
  const cls = {};
  data.forEach(d => { if (d.classeSecundaria) cls[d.classeSecundaria] = (cls[d.classeSecundaria] || 0) + 1; });
  const sorted = Object.entries(cls).sort((a, b) => b[1] - a[1]).slice(0, 10);

  getOrCreateChart('chart-secundaria', {
    type: 'bar',
    data: {
      labels: sorted.map(([k]) => k),
      datasets: [{ data: sorted.map(([, v]) => v), backgroundColor: COLORS.slice(0, sorted.length), borderRadius: 4 }]
    },
    options: {
      ...chartDefaults('bar'),
      indexAxis: 'y',
      plugins: { ...chartDefaults('bar').plugins, legend: { display: false } }
    }
  });
}

function renderProdutividade(data = STATE.data) {
  const eco = {};
  data.forEach(d => {
    if (d.autor && d.economia > 0 && String(d.status || '').toUpperCase() === 'APROVADO')
      eco[d.autor] = (eco[d.autor] || 0) + d.economia;
  });
  const sorted = Object.entries(eco).sort((a, b) => b[1] - a[1]).slice(0, 10);
  getOrCreateChart('chart-produtividade', {
    type: 'bar',
    data: {
      labels: sorted.map(([k]) => k.split(' ')[0]),
      datasets: [{ label: 'Economia (R$)', data: sorted.map(([, v]) => v), backgroundColor: 'rgba(247,201,72,0.8)', borderRadius: 4 }]
    },
    options: {
      ...chartDefaults('bar'),
      plugins: {
        ...chartDefaults('bar').plugins,
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: items => sorted[items[0].dataIndex][0], // ✅ nome completo no hover
            label: c => fmtMoney(c.parsed.y)
          }
        }
      }
    }
  });
}

// ============================================================
// CENTROS FABRIS
// ============================================================
function renderCentros() {
  if (!STATE.data.length) return;
  const centros = [...new Set(STATE.data.map(d => d.centro))].sort();
  const stats   = centros.map(c => {
    const items = STATE.data.filter(d => d.centro === c);
    const eco = items
    .filter(d => String(d.status || '').toUpperCase() === 'APROVADO')
    .reduce((s, d) => s + (d.economia || 0), 0);
    const pts   = items.reduce((s,d) => s + d.pontos, 0);
    const apr   = items.filter(d => d.status === 'APROVADO').length;
    const score = Math.round((apr/items.length)*40 + Math.min(eco/100000,1)*40 + Math.min(items.length/50,1)*20);
    return { centro:c, short:c.split(' - ')[1]||c, total:items.length, eco, pts, apr, score };
  }).sort((a,b) => b.score - a.score);

  // Cards por centro
  document.getElementById('centros-cards').innerHTML = stats.map(s => {
  const pct      = s.total > 0 ? Math.round(s.apr / s.total * 100) : 0;
  const scoreHex = s.score >= 70 ? '#10B981' : s.score >= 40 ? '#F59E0B' : '#EF4444';
  const icon     = s.score >= 70 ? '🟢' : s.score >= 40 ? '🟡' : '🔴';
  const shortName = s.short || s.centro.split(' - ').pop();

  return `<div class="centro-card" style="--cc:${scoreHex}"
    onclick="ddCardCentro('${s.centro.replace(/'/g, "\\'")}')"
    title="Ver melhorias de ${shortName}">
    <div class="centro-card-inner">

      <!-- Frente -->
      <div class="cc-front">
        <div style="font-size:10px;font-family:Inter,sans-serif;font-weight:600;text-transform:uppercase;letter-spacing:1px;color:var(--text2)">Unidade</div>
        <div style="font-size:16px;font-family:Inter,sans-serif;font-weight:800;color:var(--text);line-height:1.2;letter-spacing:-0.3px">${shortName}</div>
        <div style="display:flex;align-items:center;gap:6px;margin-top:2px">
          <span style="font-size:11px;color:var(--text2);font-family:Inter,sans-serif">${s.total} melhorias</span>
          <span class="cc-score-pill">${icon} ${s.score}/100</span>
        </div>
      </div>

      <!-- Verso -->
      <div class="cc-back">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <span style="font-size:12px;font-family:Inter,sans-serif;font-weight:700;color:var(--text)">${shortName}</span>
          <span class="cc-score-pill" style="font-size:11px">${icon} Score ${s.score}/100</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:5px">
          <div class="cc-row">
            <span style="color:var(--text2)">✅ Aprovadas</span>
            <span style="font-weight:700;color:#10B981">${pct}%</span>
          </div>
          <div class="cc-row">
            <span style="color:var(--text2)">💰 Economia</span>
            <span style="font-weight:700;color:var(--text)">${fmtMoney(s.eco)}</span>
          </div>
          <div class="cc-row">
            <span style="color:var(--text2)">⭐ Pontos</span>
            <span style="font-weight:700;color:#F59E0B">${fmtNum(s.pts)}</span>
          </div>
        </div>
        <div class="cc-bar-bg">
          <div class="cc-bar-fill" style="width:${s.score}%"></div>
        </div>
      </div>

    </div>
  </div>`;
}).join('');

  // Dentro de renderCentros(), SUBSTITUA os dois blocos "new Chart" por:
  // Gráfico score — lê tema atual
  const st1  = getComputedStyle(document.documentElement);
  const txt1 = st1.getPropertyValue('--text').trim();
  const t2_1 = st1.getPropertyValue('--text2').trim();
  const bdr1 = st1.getPropertyValue('--border').trim();

  getOrCreateChart('chart-score-centro', {
    type:'bar',
    data:{
      labels: stats.map(s => s.short),
      datasets:[
        { label:'Score', data:stats.map(s=>s.score), backgroundColor:stats.map(s=>s.score>=70?'rgba(39,174,96,0.7)':s.score>=40?'rgba(243,156,18,0.7)':'rgba(231,76,60,0.7)'), borderRadius:6 },
        { label:'Qtd Melhorias', data:stats.map(s=>s.total), backgroundColor:'rgba(0,120,212,0.4)', borderRadius:6 }
      ]
    },
    options:{
      responsive:true, maintainAspectRatio:false,
      scales:{ x:{ ticks:{color:t2_1}, grid:{color:bdr1} }, y:{ ticks:{color:t2_1}, grid:{color:bdr1} } },
      plugins:{ legend:{ labels:{ color:txt1, font:{size:11} } }, tooltip:{ backgroundColor:'rgba(0,0,0,0.8)' } }
    }
  });

  // SUBSTITUA o bloco "Gráfico benchmark radar" em renderCentros():
const st2   = getComputedStyle(document.documentElement);
const txt2b = st2.getPropertyValue('--text').trim();
const t2b   = st2.getPropertyValue('--text2').trim();
const bdr2  = st2.getPropertyValue('--border').trim();

// Normaliza cada métrica de 0–100 para comparação justa
const maxTot = Math.max(...stats.map(x => x.total), 1);
const maxEco = Math.max(...stats.map(x => x.eco), 1);
const maxPts = Math.max(...stats.map(x => x.pts), 1);

getOrCreateChart('chart-benchmark', {
  type: 'bar',
  data: {
    labels: stats.map(s => s.short),
    datasets: [
      {
        label: 'Qtd Melhorias (%)',
        data: stats.map(s => +(s.total / maxTot * 100).toFixed(1)),
        backgroundColor: 'rgba(0,120,212,0.75)', borderRadius: 4
      },
      {
        label: 'Economia (%)',
        data: stats.map(s => +(s.eco / maxEco * 100).toFixed(1)),
        backgroundColor: 'rgba(80,227,194,0.75)', borderRadius: 4
      },
      {
        label: '% Aprovadas',
        data: stats.map(s => s.total > 0 ? +(s.apr / s.total * 100).toFixed(1) : 0),
        backgroundColor: 'rgba(39,174,96,0.75)', borderRadius: 4
      },
      {
        label: 'Score',
        data: stats.map(s => s.score),
        backgroundColor: 'rgba(247,201,72,0.75)', borderRadius: 4
      }
    ]
  },
  options: {
    responsive: true, maintainAspectRatio: false,
    plugins: {
      legend: { labels: { color: txt2b, font: { size: 11 } } },
      tooltip: {
        backgroundColor: 'rgba(0,0,0,0.8)',
        callbacks: {
          label: c => `${c.dataset.label}: ${c.parsed.y.toFixed(1)}%`
        }
      }
    },
    scales: {
      x: { ticks: { color: t2b, font: { size: 10 } }, grid: { color: bdr2 } },
      y: {
        ticks: { color: t2b, font: { size: 10 }, callback: v => v + '%' },
        grid: { color: bdr2 }, min: 0, max: 100
      }
    }
  }
});
}

function setBenchMode(mode) {
  benchMode = mode;
  document.getElementById('bench-mode-grouped').style.background   = mode === 'grouped'    ? 'var(--accent)' : 'var(--bg3)';
  document.getElementById('bench-mode-grouped').style.color        = mode === 'grouped'    ? '#fff'          : 'var(--text)';
  document.getElementById('bench-mode-individual').style.background = mode === 'individual' ? 'var(--accent)' : 'var(--bg3)';
  document.getElementById('bench-mode-individual').style.color      = mode === 'individual' ? '#fff'          : 'var(--text)';
  document.getElementById('benchmark-grouped-wrap').style.display   = mode === 'grouped'    ? 'block' : 'none';
  document.getElementById('benchmark-individual-wrap').style.display = mode === 'individual' ? 'block' : 'none';

  if (mode === 'individual') renderBenchIndividual();
}

function renderBenchIndividual() {
  const centros = [...new Set(STATE.data.map(d => d.centro))].sort();
  const wrap = document.getElementById('benchmark-individual-wrap');
  wrap.innerHTML = '';

  // Destrói charts individuais anteriores via destroyChart centralizado
  Object.keys(STATE.charts)
    .filter(k => k.startsWith('bench-ind-'))
    .forEach(k => destroyChart(k));

  const grid = document.createElement('div');
  grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px;margin-top:8px';

  centros.forEach(centro => {
    const items   = STATE.data.filter(d => d.centro === centro);
    const short   = centro.split(' - ')[1] || centro;
    const apr     = items.filter(d => d.status === 'APROVADO').length;
    const implant = items.filter(d => d.status === 'Em implantação').length;
    const aguard  = items.filter(d => d.status === 'Aguardando aprovação').length;
    const reprov  = items.filter(d => d.status === 'REPROVADO').length;
    const eco     = items.reduce((s,d) => s+d.economia, 0);

    const card = document.createElement('div');
    card.className = 'chart-card';
    card.style.padding = '14px';
    const canvasId = `bench-ind-${centro.replace(/\s/g,'-').replace(/[^a-z0-9-]/gi,'').toLowerCase()}`;
    card.innerHTML = `
      <div style="font-size:12px;font-weight:700;margin-bottom:4px">${short}</div>
      <div style="font-size:11px;color:var(--text2);margin-bottom:10px">
        ${items.length} melhorias · ${fmtMoney(eco)}
      </div>
      <div style="position:relative;height:140px">
        <canvas id="${canvasId}"></canvas>
      </div>`;
    grid.appendChild(card);

    // Renderiza após inserir no DOM
    requestAnimationFrame(() => {
      const st  = getComputedStyle(document.documentElement);
      const txt = st.getPropertyValue('--text').trim();
      const bdr = st.getPropertyValue('--border').trim();

      getOrCreateChart(canvasId, {
        type: 'bar',
        data: {
          labels: ['Aprovadas', 'Em implant.', 'Aguardando', 'Reprovadas'],
          datasets: [{
            data: [apr, implant, aguard, reprov],
            backgroundColor: ['#27ae60','#f39c12','#0078d4','#e74c3c'],
            borderRadius: 6
          }]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { display: false }, tooltip: { backgroundColor: 'rgba(0,0,0,0.8)' } },
          scales: {
            x: { ticks: { color: txt, font: { size: 10 } }, grid: { color: bdr } },
            y: { ticks: { color: txt, font: { size: 10 } }, grid: { color: bdr }, beginAtZero: true }
          }
        }
      });
    });
  });
  wrap.appendChild(grid);
}

// ============================================================
// EXPORT
// ============================================================
function exportCSV() {
  const data = getTableFiltered();
  if (!data.length) { toast('Nenhum dado para exportar.','warning'); return; }
  const headers = ['Nr','Data','Centro','Título','Setor','Autor','Classe Primária','Economia/Ano','Pontos','Status','Status Eficácia'];
  const rows = data.map(d => [
    d.nr, d.data?.toLocaleDateString('pt-BR')||'', d.centro, `"${d.titulo}"`,
    d.setor, d.autor, d.classePrimaria, d.economia, d.pontos, d.status, d.statusEficacia
  ]);
  const csv = [headers.join(';'), ...rows.map(r => r.join(';'))].join('\n');
  const blob = new Blob(['\uFEFF'+csv], { type:'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `melhorias_${new Date().toISOString().slice(0,10)}.csv`;
  a.click();
  toast('Melhorias exportadas!', 'success'); // ← ADICIONADO
  addLog('Exportou CSV', `${data.length} registros`);
}

function exportRanking() {
  const el = document.getElementById('ranking-list');
  if (!STATE.pontosData.length && !STATE.data.length) { toast('Nenhum dado de ranking.','warning'); return; }
  const src = STATE.pontosData.length ? STATE.pontosData : Object.values(
    STATE.data.reduce((m,d) => {
      if (!d.autor) return m;
      if (!m[d.autor]) m[d.autor]={ autor:d.autor, total:0 };
      m[d.autor].total += d.pontos; return m;
    }, {})).sort((a,b)=>b.total-a.total);
  const headers = ['Posição','Autor','Pontos Melhorias','Pontos Ant.','Extras','Resgatados','Total','Nível'];
  const rows = src.slice(0,100).map((r,i) => [i+1, r.autor, r.pontosMelhorias||0, r.pontosAnoAnt||0, r.pontosExtras||0, r.pontosResgatados||0, r.total, getLevel(r.total).name]);
  const csv = [headers.join(';'), ...rows.map(r=>r.join(';'))].join('\n');
  const blob = new Blob(['\uFEFF'+csv], { type:'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `ranking_${new Date().toISOString().slice(0,10)}.csv`;
  a.click();
  addLog('Exportou Ranking', `${src.length} colaboradores`);
}

function clearUploadHistory() {
  if (!podeAudit()) {
    toast('Acesso restrito. Apenas o Gerente de Auditoria pode limpar o histórico.', 'warning');
    return;
  }

  // ✅ Verifica se há histórico antes de abrir o modal
  if (!STATE.uploadHistory.length) {
    toast('Nenhum histórico de upload para limpar.', 'info');
    return;
  }

  openModal('clear-upload-modal');
}

async function confirmClearUpload() {
  if (!podeAudit()) {
    toast('Acesso restrito. Apenas o Gerente de Auditoria pode limpar o histórico.', 'warning');
    closeModal('clear-upload-modal');
    return;
  }

  // ✅ Bloqueia duplo clique
  const btnConfirm = document.querySelector('#clear-upload-modal .btn-danger');
  if (btnConfirm) {
    btnConfirm.disabled = true;
    btnConfirm.textContent = 'Limpando...';
  }

  try {
    if (STATE.supabaseOk) {
      const { error } = await sb.from('uploads').delete().not('id', 'is', null);
      if (error) throw new Error(error.message);
    } else {
      toast('Modo offline: histórico local limpo, mas o banco não foi alterado.', 'warning');
    }

    // 2 — Limpa localmente
    STATE.uploadHistory = [];
    localStorage.removeItem('uploadHistory');
    closeModal('clear-upload-modal');
    renderUploadHistory();
    toast('Histórico de uploads limpo com sucesso.', 'success');

  } catch (e) {
    toast('Erro ao limpar histórico no banco: ' + e.message, 'error');
    closeModal('clear-upload-modal');
  } finally {
    // ✅ Reabilita o botão independente do resultado
    if (btnConfirm) {
      btnConfirm.disabled = false;
      btnConfirm.textContent = 'Confirmar';
    }
  }
}

function toggleScoreInfo() {
  const box = document.getElementById('score-info-box');
  box.style.display = box.style.display === 'none' ? 'block' : 'none';
}

function renderPagination(total) {
  const totalPages = Math.ceil(total / STATE.rowsPerPage);
  const info = document.getElementById('pagination-info');
  const btns = document.getElementById('pagination-btns');

  const start = (STATE.currentPage - 1) * STATE.rowsPerPage + 1;
  const end   = Math.min(STATE.currentPage * STATE.rowsPerPage, total);
  info.textContent = total > 0
    ? `Exibindo ${start}–${end} de ${total} registros`
    : 'Nenhum registro';

  btns.innerHTML = '';
  if (totalPages <= 1) return;

  // Botão anterior
  const prev = document.createElement('button');
  prev.className = 'pg-btn';
  prev.textContent = '‹';
  prev.disabled = STATE.currentPage === 1;
  prev.onclick = () => { STATE.currentPage--; renderTableMelhorias(); };
  btns.appendChild(prev);

  // Páginas numeradas (mostra até 5 ao redor da atual)
  const range = [];
  for (let i = 1; i <= totalPages; i++) {
    if (i === 1 || i === totalPages ||
        (i >= STATE.currentPage - 2 && i <= STATE.currentPage + 2)) {
      range.push(i);
    }
  }
  let lastPushed = 0;
  range.forEach(i => {
    if (lastPushed && i - lastPushed > 1) {
      const dots = document.createElement('button');
      dots.className = 'pg-btn';
      dots.textContent = '…';
      dots.disabled = true;
      btns.appendChild(dots);
    }
    const btn = document.createElement('button');
    btn.className = 'pg-btn' + (i === STATE.currentPage ? ' active' : '');
    btn.textContent = i;
    btn.onclick = () => { STATE.currentPage = i; renderTableMelhorias(); };
    btns.appendChild(btn);
    lastPushed = i;
  });

  // Botão próximo
  const next = document.createElement('button');
  next.className = 'pg-btn';
  next.textContent = '›';
  next.disabled = STATE.currentPage === totalPages;
  next.onclick = () => { STATE.currentPage++; renderTableMelhorias(); };
  btns.appendChild(next);
}

// ============================================================
// DRILL-DOWN ENGINE
// ============================================================
function applyFixedDrillModal() {
  const modal = document.getElementById('drilldown-modal');
  const box = document.getElementById('drilldown-modal-box');
  if (!box) return;

  const isSpecial = modal?.classList.contains('meta-expanded') || modal?.classList.contains('retencao-expanded');

  if (!isSpecial) {
    box.style.width = '95vw';
    box.style.maxWidth = '95vw';
    box.style.minWidth = '95vw';
    box.style.height = '92vh';
    box.style.maxHeight = '92vh';
    box.style.minHeight = '92vh';
  }

  const tableWrap = box.querySelector('.table-wrap') || document.getElementById('dd-tbody')?.closest('table')?.parentElement;
  if (tableWrap) {
    tableWrap.style.overflowX = 'auto';
    tableWrap.style.overflowY = 'auto';
    tableWrap.style.webkitOverflowScrolling = 'touch';
    tableWrap.style.touchAction = 'pan-x pan-y';
    tableWrap.style.flex = '1';
    tableWrap.style.minHeight = '0';
    tableWrap.style.maxHeight = isSpecial
      ? (window.innerWidth <= 768 ? '52vh' : '60vh')
      : 'unset';
  }
}

function autosizeDrillModal() {
  applyFixedDrillModal();
}

function buildDrillKpis(rows) {
  const total = rows.length;
  const apr = rows.filter(r => r.status === 'APROVADO').length;

  const eco = rows
    .filter(r => r.status === 'APROVADO')
    .reduce((s, r) => s + Number(r.economia || 0), 0);

  const pts = rows
    .filter(r => r.status === 'APROVADO')
    .reduce((s, r) => s + Number(r.pontos || 0), 0);

  const pct = total > 0 ? Math.round((apr / total) * 100) : 0;

  const kpiRoot = document.getElementById('dd-kpis');
  if (!kpiRoot) return;

  kpiRoot.innerHTML = `
    <div class="kpi-card" style="--kpi-color:#0078d4">
      <div class="kpi-icon">📋</div>
      <div class="kpi-label">Total</div>
      <div class="kpi-value">${fmtNum(total)}</div>
      <div class="kpi-sub">melhorias no período</div>
    </div>

    <div class="kpi-card" style="--kpi-color:#27ae60">
      <div class="kpi-icon">✅</div>
      <div class="kpi-label">Aprovadas</div>
      <div class="kpi-value">${fmtNum(apr)}</div>
      <div class="kpi-sub">${pct}% do total</div>
    </div>

    <div class="kpi-card" style="--kpi-color:#50e3c2">
      <div class="kpi-icon">💰</div>
      <div class="kpi-label">Economia</div>
      <div class="kpi-value">${fmtMoney(eco)}</div>
      <div class="kpi-sub">somente aprovadas</div>
    </div>

    <div class="kpi-card" style="--kpi-color:#f7c948">
      <div class="kpi-icon">🏆</div>
      <div class="kpi-label">Pontos gerados</div>
      <div class="kpi-value">${fmtNum(pts)}</div>
      <div class="kpi-sub">somente aprovadas</div>
    </div>
  `;
}

function openDrilldown(title, sub, rows, mode) {
  document.getElementById('dd-title').textContent = title;
  document.getElementById('dd-sub').textContent = sub;

  buildDrillTable(rows, mode);
  buildDrillKpis(rows);

  const modal = document.getElementById('drilldown-modal');
  modal.classList.add('open');

  applyFixedDrillModal();
  addLog('Drill-down', title);
}

function closeDrilldown() {
  const overlay = document.getElementById('drilldown-modal');
  const box = document.getElementById('drilldown-modal-box');

  overlay.classList.remove('open', 'meta-expanded', 'retencao-expanded');

  if (box) {
    box.style.width = '';
    box.style.maxWidth = '';
    box.style.minWidth = '';
    box.style.height = '';
    box.style.maxHeight = '';
    box.style.minHeight = '';
  }
}

function buildDrillTable(rows, mode) {
  const sc = {
    'APROVADO': 'success',
    'Em implantação': 'warning',
    'Aguardando aprovação': 'info',
    'REPROVADO': 'danger'
  };

  const heads = {
    melhorias: 'NR,Data,Centro,Título,Setor,Autor,Classe,Economia,Pontos,Status,Eficácia,Link',
    economia: 'NR,Data,Centro,Título,Setor,Autor,Classe,Economia,Pontos,Status,Eficácia,Link',
    centro: 'NR,Data,Título,Setor,Autor,Classe,Economia,Pontos,Status,Eficácia,Link',
    colaborador: 'NR,Data,Centro,Título,Setor,Classe,Economia,Pontos,Status,Eficácia,Link'
  };

  const cols = (heads[mode] || heads.melhorias).split(',');

  document.getElementById('dd-thead').innerHTML = `<tr>${cols.map(c =>
    `<th style="padding:8px 12px;text-align:left;font-size:11px;
                font-weight:700;text-transform:uppercase;letter-spacing:.5px;
                color:var(--text2);background:var(--bg3);white-space:nowrap">${c}</th>`
  ).join('')}</tr>`;

  if (!rows.length) {
    document.getElementById('dd-empty').style.display = 'block';
    document.getElementById('dd-tbody').innerHTML = '';
    applyFixedDrillModal();
    return;
  }

  document.getElementById('dd-empty').style.display = 'none';

  const safeJsString = (value) =>
    String(value || '')
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/\r?\n/g, ' ');

  const linkCell = r => {
    const fichaBtn = `
      <button
        onclick="event.stopPropagation();gerarFichaPDF('${safeJsString(r.id)}')"
        style="display:inline-flex;align-items:center;gap:4px;padding:4px 8px;
               border-radius:6px;cursor:pointer;background:rgba(245,158,11,0.15);
               color:var(--accent);font-size:10px;font-weight:600;
               border:1px solid rgba(245,158,11,0.3);transition:background .2s;white-space:nowrap"
        onmouseover="this.style.background='rgba(245,158,11,0.3)'"
        onmouseout="this.style.background='rgba(245,158,11,0.15)'"
        title="Gerar Ficha PDF">📄 Ficha</button>`;

    const copyBtn = r.link
      ? `<button
           onclick="event.stopPropagation();copyLink('${safeJsString(r.link)}')"
           style="display:inline-flex;align-items:center;gap:4px;padding:4px 8px;
                  border-radius:6px;cursor:pointer;background:rgba(0,120,212,0.15);
                  color:var(--accent);font-size:10px;font-weight:600;
                  border:1px solid rgba(0,120,212,0.3);transition:background .2s"
           onmouseover="this.style.background='rgba(0,120,212,0.3)'"
           onmouseout="this.style.background='rgba(0,120,212,0.15)'"
           title="${escapeHtml(r.link)}">📋</button>`
      : '';

    return `<td style="white-space:nowrap;text-align:center">
      <div style="display:flex;gap:4px;justify-content:center;align-items:center">
        ${fichaBtn}${copyBtn}
      </div>
    </td>`;
  };

  const ec = {
    'No prazo': 'success',
    'Pendente': 'warning',
    'EM USO': 'info',
    'DESATIVADO': 'neutral',
    'Não Verificado': 'neutral',
    'No Verificado': 'neutral'
  };

  const statusCellDrill = r => {
    const motivo = r.motivoStatus || STATUS_MOTIVOS_PADRAO?.[r.status] || '';
    const motivoSafe = escapeHtml(motivo);
    return `<td style="min-width:120px;">
      <div style="display:flex;flex-direction:column;gap:3px;">
        <span class="badge badge-${sc[r.status] || 'neutral'}">${escapeHtml(r.status || '—')}</span>
        ${motivo
          ? `<span style="font-size:10px;color:var(--text2);font-style:italic;
                          line-height:1.3;max-width:150px;overflow:hidden;
                          text-overflow:ellipsis;white-space:nowrap;
                          display:block;" title="${motivoSafe}">${motivoSafe}</span>`
          : ''}
      </div>
    </td>`;
  };

  const centroCell = r => {
    const parts = String(r.centro || '').split(' - ');
    const nome = escapeHtml(parts[1] || r.centro || '—');
    const prefix = parts.length > 1 ? escapeHtml(parts[0]) : null;
    return `<td style="font-size:11px;min-width:80px;max-width:90px;">
      <div style="display:flex;flex-direction:column;gap:1px;">
        <span style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${nome}</span>
        ${prefix ? `<span style="font-size:10px;color:var(--text2);white-space:nowrap;">${prefix}</span>` : ''}
      </div>
    </td>`;
  };

  const rowMap = {
    melhorias: r => `
      <td style="font-weight:700;white-space:nowrap">${escapeHtml(r.nr)}</td>
      <td style="white-space:nowrap">${r.data ? r.data.toLocaleDateString('pt-BR') : ''}</td>
      ${centroCell(r)}
      <td style="min-width:180px;white-space:normal;word-break:break-word;line-height:1.4">${escapeHtml(r.titulo || '—')}</td>
      <td style="font-size:11px;white-space:nowrap">${escapeHtml(r.setor)}</td>
      <td style="min-width:140px">${authorChips(r.autor)}</td>
      <td><span class="badge badge-info">${escapeHtml(r.classePrimaria)}</span></td>
      <td style="font-weight:600;color:${Number(r.economia || 0) > 0 ? 'var(--success)' : 'var(--text2)'};white-space:nowrap">${Number(r.economia || 0) > 0 ? fmtMoney(Number(r.economia || 0)) : '—'}</td>
      <td style="font-weight:700;color:var(--accent3);white-space:nowrap">${fmtNum(Number(r.pontos || 0))}</td>
      ${statusCellDrill(r)}
      <td><span class="badge badge-ec-${r.statusEficacia || 'neutral'}">${escapeHtml(r.statusEficacia)}</span></td>
      ${linkCell(r)}`,

    economia: r => `
      <td style="font-weight:700;white-space:nowrap">${escapeHtml(r.nr)}</td>
      <td style="white-space:nowrap">${r.data ? r.data.toLocaleDateString('pt-BR') : ''}</td>
      ${centroCell(r)}
      <td style="min-width:180px;white-space:normal;word-break:break-word;line-height:1.4">${escapeHtml(r.titulo || '—')}</td>
      <td style="font-size:11px;white-space:nowrap">${escapeHtml(r.setor)}</td>
      <td style="min-width:140px">${authorChips(r.autor)}</td>
      <td><span class="badge badge-info">${escapeHtml(r.classePrimaria)}</span></td>
      <td style="font-weight:700;color:var(--success);white-space:nowrap">${fmtMoney(Number(r.economia || 0))}</td>
      <td style="font-weight:700;color:var(--accent3);white-space:nowrap">${fmtNum(Number(r.pontos || 0))}</td>
      ${statusCellDrill(r)}
      <td><span class="badge badge-ec-${r.statusEficacia || 'neutral'}">${escapeHtml(r.statusEficacia)}</span></td>
      ${linkCell(r)}`,

    centro: r => `
      <td style="font-weight:700;white-space:nowrap">${escapeHtml(r.nr)}</td>
      <td style="white-space:nowrap">${r.data ? r.data.toLocaleDateString('pt-BR') : ''}</td>
      <td style="min-width:180px;white-space:normal;word-break:break-word;line-height:1.4">${escapeHtml(r.titulo || '—')}</td>
      <td style="font-size:11px;white-space:nowrap">${escapeHtml(r.setor)}</td>
      <td style="min-width:140px">${authorChips(r.autor)}</td>
      <td><span class="badge badge-info">${escapeHtml(r.classePrimaria)}</span></td>
      <td style="font-weight:600;white-space:nowrap;min-width:120px;color:${Number(r.economia || 0) > 0 ? 'var(--success)' : 'var(--text2)'}">${Number(r.economia || 0) > 0 ? fmtMoney(Number(r.economia || 0)) : '—'}</td>
      <td style="font-weight:700;color:var(--accent3);white-space:nowrap">${fmtNum(Number(r.pontos || 0))}</td>
      <td><span class="badge badge-sc-${r.status || 'neutral'}">${escapeHtml(r.status)}</span></td>
      <td><span class="badge badge-ec-${r.statusEficacia || 'neutral'}">${escapeHtml(r.statusEficacia)}</span></td>
      ${linkCell(r)}
    `,

    colaborador: r => `
      <td style="font-weight:700;white-space:nowrap">${escapeHtml(r.nr)}</td>
      <td style="white-space:nowrap">${r.data ? r.data.toLocaleDateString('pt-BR') : ''}</td>
      ${centroCell(r)}
      <td style="min-width:180px;white-space:normal;word-break:break-word;line-height:1.4">${escapeHtml(r.titulo || '—')}</td>
      <td style="font-size:11px;white-space:nowrap">${escapeHtml(r.setor)}</td>
      <td><span class="badge badge-info">${escapeHtml(r.classePrimaria)}</span></td>
      <td style="font-weight:600;color:${Number(r.economia || 0) > 0 ? 'var(--success)' : 'var(--text2)'};white-space:nowrap">${Number(r.economia || 0) > 0 ? fmtMoney(Number(r.economia || 0)) : '—'}</td>
      <td style="font-weight:700;color:var(--accent3);white-space:nowrap">${fmtNum(Number(r.pontos || 0))}</td>
      ${statusCellDrill(r)}
      <td><span class="badge badge-ec-${r.statusEficacia || 'neutral'}">${escapeHtml(r.statusEficacia)}</span></td>
      ${linkCell(r)}
    `,
  };

  const fn = rowMap[mode] || rowMap.melhorias;

  document.getElementById('dd-tbody').innerHTML = rows
    .map(r => `
      <tr style="border-bottom:1px solid var(--border);cursor:pointer;transition:background 0.15s"
          onmouseover="this.style.background='var(--bg3)'"
          onmouseout="this.style.background=''"
          onclick="if(!event.target.closest('button') && !event.target.closest('select')) gerarFichaPDF('${safeJsString(r.id)}')">
        ${fn(r)}
      </tr>`)
    .join('');

  applyFixedDrillModal();
}

function authorChips(autorStr) {
  if (!autorStr) return '<span style="color:var(--text2)">—</span>';
  const separadores = / - | · |, /;
  const autores = autorStr.split(separadores).map(a => a.trim()).filter(Boolean);

  return autores.map((nome, i) => {
    const partes   = nome.split(' ').filter(Boolean);
    const iniciais = partes.length >= 2
      ? (partes[0][0] + partes[partes.length - 1][0]).toUpperCase()
      : nome.substring(0, 2).toUpperCase();
    const cores = [
      '#0078d4','#27ae60','#f39c12','#9b59b6',
      '#e74c3c','#1abc9c','#e67e22','#2980b9'
    ];
    const cor = cores[i % cores.length];
    const nomeSafe = escapeHtml(nome);

    return `
      <div style="display:flex;align-items:center;gap:5px;margin-bottom:3px" title="${nomeSafe}">
        <div style="width:24px;height:24px;border-radius:50%;background:${cor};color:#fff;
                    font-size:9px;font-weight:700;display:flex;align-items:center;
                    justify-content:center;flex-shrink:0">${iniciais}</div>
        <span style="font-size:11px;line-height:1.3">${nomeSafe}</span>
      </div>`;
  }).join('');
}

// ── Triggers de Alta Prioridade ─────────────────────────────
// ── Helper: retorna dados já filtrados pelo dashboard ─────────
function getDashRows() {
  return getFilteredDash();
}

function ddKpiTotal() {
  const rows = getDashRows();
  openDrilldown('Total de Melhorias', `${rows.length} registros no período filtrado`, rows, 'melhorias');
}

function ddKpiEconomia() {
  const rows = getDashRows()
    .filter(r => r.status === 'APROVADO' && Number(r.economia || 0) > 0)
    .sort((a, b) => Number(b.economia || 0) - Number(a.economia || 0));

  const totalEco = rows.reduce((s, r) => s + Number(r.economia || 0), 0);

  openDrilldown(
    'Economia por Melhoria',
    `${fmtMoney(totalEco)} de economia em melhorias aprovadas no período`,
    rows,
    'economia'
  );
}

function closeRetencao() {
  document.getElementById('retencao-modal').classList.remove('open', 'retencao-expanded');
  window.retencaoData = null;
}

function switchRetencaoTab(tab) {
  var d = window._retencaoData;
  if (!d) return;
  var emUso = d.emUso, semUso = d.semUso, naoVerif = d.naoVerif;
  var content = document.getElementById('ret-tab-content');
  if (!content) return;

  ['overview','semuso','aguardando'].forEach(function(t) {
    var btn = document.getElementById('tab-btn-' + t);
    if (!btn) return;
    var active = t === tab;
    btn.style.color      = active ? 'var(--accent)' : 'var(--text2)';
    btn.style.fontWeight = active ? '700' : '600';
    btn.style.borderBottom = active ? '2px solid var(--accent)' : '2px solid transparent';
  });

  if (tab === 'overview') {
    var verificadas = emUso.length + semUso.length;
    var taxa = verificadas > 0 ? (emUso.length / verificadas * 100).toFixed(1) : 0;
    var corTaxa = taxa >= 70 ? '#10B981' : taxa >= 50 ? '#F59E0B' : '#EF4444';
    var pctEmUso  = verificadas > 0 ? (emUso.length  / verificadas * 100).toFixed(1) : 0;
    var pctSemUso = verificadas > 0 ? (semUso.length / verificadas * 100).toFixed(1) : 0;

    content.innerHTML =
      '<div style="background:var(--bg3);border-radius:12px;padding:16px;display:flex;gap:24px;flex-wrap:wrap;align-items:center;margin-bottom:20px">'
      + '<div style="flex:1;min-width:180px">'
      + '<div style="font-size:11px;color:var(--text2);text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px">Retenção Geral</div>'
      + '<div style="font-size:32px;font-weight:800;color:' + corTaxa + '">' + taxa + '%</div>'
      + '<div style="font-size:12px;color:var(--text2)">' + emUso.length + ' de ' + verificadas + ' melhorias verificadas em uso</div>'
      + '</div>'
      + '<div style="flex:2;min-width:200px">'
      + '<div style="font-size:11px;color:var(--text2);margin-bottom:6px">Distribuição</div>'
      + '<div style="background:var(--bg);border-radius:8px;height:12px;overflow:hidden;display:flex">'
      + '<div style="width:' + pctEmUso + '%;background:#10B981;transition:width 1s ease"></div>'
      + '<div style="width:' + pctSemUso + '%;background:#EF4444;transition:width 1s ease"></div>'
      + '</div>'
      + '<div style="display:flex;gap:16px;margin-top:6px;font-size:11px">'
      + '<span style="color:#10B981">● Em Uso: ' + emUso.length + '</span>'
      + '<span style="color:#EF4444">● Sem Uso: ' + semUso.length + '</span>'
      + '<span style="color:#F59E0B">● Aguardando: ' + naoVerif.length + '</span>'
      + '</div></div></div>'
      + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">'
      + '<div class="chart-card" style="padding:16px"><div class="chart-title">Distribuição de Status</div>'
      + '<div style="position:relative;height:200px"><canvas id="chart-ret-donut"></canvas></div></div>'
      + '<div class="chart-card" style="padding:16px"><div class="chart-title">Evolução da Taxa <span>últimos 12 meses</span></div>'
      + '<div style="position:relative;height:200px"><canvas id="chart-ret-evo"></canvas></div></div>'
      + '</div>';

    requestAnimationFrame(function() {
      var st = getComputedStyle(document.documentElement);
      var txt = st.getPropertyValue('--text').trim();

      getOrCreateChart('chart-ret-donut', {
        type: 'doughnut',
        data: { labels: ['Em Uso','Sem Uso','Aguardando'],
          datasets: [{ data: [emUso.length, semUso.length, naoVerif.length],
            backgroundColor: ['#10B981','#EF4444','#F59E0B'], borderWidth: 2 }] },
        options: { responsive: true, maintainAspectRatio: false,
          plugins: { legend: { position: 'bottom', labels: { color: txt, font: { size: 11 } } } } }
      });

      var meses = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
      var porMes = {};
      STATE.data.forEach(function(d) {
        if (!d.data) return;
        var key = d.data.getFullYear() + '-' + String(d.data.getMonth()+1).padStart(2,'0');
        if (!porMes[key]) porMes[key] = { emUso: 0, semUso: 0 };
        if (d.statusEficacia === 'EM USO')  porMes[key].emUso++;
        if (d.statusEficacia === 'SEM USO') porMes[key].semUso++;
      });
      var sortedKeys = Object.keys(porMes).sort().slice(-12);
      var labelsEvo = sortedKeys.map(function(k) {
        var p = k.split('-'); return meses[parseInt(p[1])-1] + '/' + p[0].slice(2);
      });
      var taxasEvo = sortedKeys.map(function(k) {
        var v = porMes[k]; var tot = v.emUso + v.semUso;
        return tot > 0 ? parseFloat((v.emUso / tot * 100).toFixed(1)) : null;
      });

      getOrCreateChart('chart-ret-evo', {
        type: 'line',
        data: { labels: labelsEvo, datasets: [{ label: 'Taxa de Retenção %', data: taxasEvo,
          borderColor: '#10B981', backgroundColor: 'rgba(16,185,129,0.1)',
          borderWidth: 2, pointBackgroundColor: '#10B981', pointRadius: 4,
          fill: true, tension: 0.4, spanGaps: true }] },
        options: { responsive: true, maintainAspectRatio: false,
          scales: {
            y: { min: 0, max: 100, ticks: { callback: function(v) { return v+'%'; }, color:'#94A3B8', font:{size:10} }, grid:{color:'rgba(148,163,184,0.1)'} },
            x: { ticks: { color:'#94A3B8', font:{size:10} }, grid:{display:false} }
          },
          plugins: { legend: { display: false }, tooltip: { callbacks: { label: function(c) { return c.parsed.y+'% de retenção'; } } } }
        }
      });
    });

  } else if (tab === 'semuso') {
    var sorted = semUso.slice().sort(function(a, b) {
      var dA = a.data ? (new Date() - a.data) / 86400000 : 9999;
      var dB = b.data ? (new Date() - b.data) / 86400000 : 9999;
      return dA - dB;
    });
    var rows = '';
    sorted.forEach(function(r) {
      var dias   = r.data ? Math.round((new Date() - r.data) / 86400000) : '—';
      var centro = r.centro ? r.centro.split(' - ').pop() : r.centro;
      var data   = r.data ? r.data.toLocaleDateString('pt-BR') : '—';
      rows += '<tr onmouseover="this.style.background=\'var(--bg3)\'" onmouseout="this.style.background=\'\'">'
        + '<td style="padding:8px 12px;font-weight:700;white-space:nowrap">' + r.nr + '</td>'
        + '<td style="padding:8px 12px;min-width:180px;line-height:1.4">' + r.titulo + '</td>'
        + '<td style="padding:8px 12px;font-size:11px;white-space:nowrap">' + centro + '</td>'
        + '<td style="padding:8px 12px;font-size:12px">' + r.autor + '</td>'
        + '<td style="padding:8px 12px;white-space:nowrap;font-size:12px">' + data + '</td>'
        + '<td style="padding:8px 12px;font-weight:800;color:#EF4444;text-align:center">' + dias + '</td>'
        + '</tr>';
    });
    content.innerHTML = '<div style="margin-bottom:12px;padding:10px 14px;background:rgba(239,68,68,0.08);border:1px solid rgba(239,68,68,0.2);border-radius:8px;font-size:12px;color:var(--text2)">⚠️ <strong style="color:var(--text)">' + semUso.length + ' melhorias</strong> foram descartadas ou saíram de uso após verificação dos 90 dias.</div>'
      + '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse">'
      + '<thead><tr style="background:var(--bg3)">'
      + '<th style="padding:8px 12px;text-align:left;font-size:11px;font-weight:700;text-transform:uppercase;color:var(--text2)">NR</th>'
      + '<th style="padding:8px 12px;text-align:left;font-size:11px;font-weight:700;text-transform:uppercase;color:var(--text2)">Título</th>'
      + '<th style="padding:8px 12px;text-align:left;font-size:11px;font-weight:700;text-transform:uppercase;color:var(--text2)">Centro</th>'
      + '<th style="padding:8px 12px;text-align:left;font-size:11px;font-weight:700;text-transform:uppercase;color:var(--text2)">Responsável</th>'
      + '<th style="padding:8px 12px;text-align:left;font-size:11px;font-weight:700;text-transform:uppercase;color:var(--text2)">Registrado</th>'
      + '<th style="padding:8px 12px;text-align:center;font-size:11px;font-weight:700;text-transform:uppercase;color:var(--text2)">Dias em vigor</th>'
      + '</tr></thead><tbody>' + rows + '</tbody></table></div>';

  } else if (tab === 'aguardando') {
    var hoje = new Date();
    var sorted2 = naoVerif.filter(function(d) { return d.data; }).map(function(d) {
      return Object.assign({}, d, { diasRestantes: 90 - Math.round((hoje - d.data) / 86400000) });
    }).sort(function(a, b) { return a.diasRestantes - b.diasRestantes; });

    var urgentesCount = sorted2.filter(function(d) { return d.diasRestantes <= 15; }).length;
    var rows2 = '';
    sorted2.forEach(function(r) {
      var vencido = r.diasRestantes <= 0;
      var urgente = r.diasRestantes <= 15;
      var cor     = vencido ? '#EF4444' : urgente ? '#F59E0B' : '#10B981';
      var label   = vencido ? 'Vencido'  : urgente ? 'Urgente'  : 'No prazo';
      var badge   = vencido ? 'danger'   : urgente ? 'warning'  : 'success';
      var diasTxt = vencido ? 'Vencido' : (r.diasRestantes + ' dias');
      var centro  = r.centro ? r.centro.split(' - ').pop() : r.centro;
      var borda   = urgente ? 'border-left:3px solid ' + cor + ';' : '';
      rows2 += '<tr onmouseover="this.style.background=\'var(--bg3)\'" onmouseout="this.style.background=\'\'" style="' + borda + '">'
        + '<td style="padding:8px 12px;font-weight:700;white-space:nowrap">' + r.nr + '</td>'
        + '<td style="padding:8px 12px;min-width:180px;line-height:1.4">' + r.titulo + '</td>'
        + '<td style="padding:8px 12px;font-size:11px;white-space:nowrap">' + centro + '</td>'
        + '<td style="padding:8px 12px;font-size:12px">' + r.autor + '</td>'
        + '<td style="padding:8px 12px;white-space:nowrap;font-size:12px">' + r.data.toLocaleDateString('pt-BR') + '</td>'
        + '<td style="padding:8px 12px;font-weight:800;color:' + cor + ';text-align:center">' + diasTxt + '</td>'
        + '<td style="padding:8px 12px"><span class="badge badge-' + badge + '">' + label + '</span></td>'
        + '</tr>';
    });
    content.innerHTML = '<div style="margin-bottom:12px;padding:10px 14px;background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.2);border-radius:8px;font-size:12px;color:var(--text2)">⏳ <strong style="color:var(--text)">' + urgentesCount + ' melhorias</strong> vencem a verificação em ≤15 dias — ação necessária.</div>'
      + '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse">'
      + '<thead><tr style="background:var(--bg3)">'
      + '<th style="padding:8px 12px;text-align:left;font-size:11px;font-weight:700;text-transform:uppercase;color:var(--text2)">NR</th>'
      + '<th style="padding:8px 12px;text-align:left;font-size:11px;font-weight:700;text-transform:uppercase;color:var(--text2)">Título</th>'
      + '<th style="padding:8px 12px;text-align:left;font-size:11px;font-weight:700;text-transform:uppercase;color:var(--text2)">Centro</th>'
      + '<th style="padding:8px 12px;text-align:left;font-size:11px;font-weight:700;text-transform:uppercase;color:var(--text2)">Responsável</th>'
      + '<th style="padding:8px 12px;text-align:left;font-size:11px;font-weight:700;text-transform:uppercase;color:var(--text2)">Registrado</th>'
      + '<th style="padding:8px 12px;text-align:center;font-size:11px;font-weight:700;text-transform:uppercase;color:var(--text2)">Dias restantes</th>'
      + '<th style="padding:8px 12px;text-align:left;font-size:11px;font-weight:700;text-transform:uppercase;color:var(--text2)">Status</th>'
      + '</tr></thead><tbody>' + rows2 + '</tbody></table></div>';
  }
}

function ddKpiCentros() {
  const rows = getDashRows();
  openDrilldown('Melhorias por Centro', `${[...new Set(rows.map(r => r.centro))].length} centros ativos`, rows, 'melhorias');
}

function ddKpiPontos() {
  const rows = getDashRows().filter(r => r.status === 'APROVADO' && Number(r.pontos || 0) > 0);
  const totalPontos = rows.reduce((s, r) => s + Number(r.pontos || 0), 0);

  openDrilldown(
    'Melhorias com Pontos',
    `${fmtNum(totalPontos)} pontos gerados por melhorias aprovadas no período`,
    rows,
    'melhorias'
  );
}

// Chamado pelo clique no gráfico de barras (centro)
function ddChartCentro(centro) {
  const rows = STATE.data.filter(r => r.centro === centro || r.centro.includes(centro));
  const short = centro.split(' - ')[1] || centro;
  openDrilldown(`Centro: ${short}`, `${rows.length} melhorias`, rows, 'centro');
}

function ddChartClasse(classe) {
  const data = getFilteredDash();
  const rows = data.filter(r => (r.classePrimaria || '').trim() === classe.trim());
  openDrilldown(
    `Classe: ${classe}`,
    `${rows.length} melhorias nesta classe primária`,
    rows,
    'melhorias'
  );
}

// Chamado pelo clique no gráfico de pizza (status)
function ddChartStatus(status) {
  const data = getFilteredDash();
  const rows = data.filter(r => {
    let s = (r.status || 'Sem Status').trim();
    if (s.toLowerCase() === 'em implantação') s = 'Em Implantação';
    return s === status;
  });

  openDrilldown(
    `Status: ${status}`,
    `${rows.length} melhorias com este status`,
    rows,
    'melhorias'
  );

  // Sobrescreve os KPIs com contexto do status
  const eco = rows.reduce((s, r) => s + (Number(r.economia) || 0), 0);
  const pts = rows.reduce((s, r) => s + (Number(r.pontos) || 0), 0);
  const centros = new Set(rows.map(r => r.centro).filter(Boolean)).size;
  const autores = new Set(rows.map(r => r.autor).filter(Boolean)).size;

  const isPossivel =
    status === 'Em Implantação' ||
    status === 'Aguardando aprovação' ||
    status === 'Aguardando aprovao';

  const labelEconomia = isPossivel
    ? 'Economia Possivelmente Gerada'
    : 'Economia';

  const labelPontos = isPossivel
    ? 'Pontos Possivelmente Gerados'
    : 'Pontos Gerados';

  document.getElementById('dd-kpis').innerHTML = `
    <div class="kpi-card" style="--kpi-color:#0078d4">
      <div class="kpi-icon"></div>
      <div class="kpi-label">Total</div>
      <div class="kpi-value">${rows.length}</div>
      <div class="kpi-sub">melhorias com este status</div>
    </div>
    <div class="kpi-card" style="--kpi-color:#50e3c2">
      <div class="kpi-icon"></div>
      <div class="kpi-label">${labelEconomia}</div>
      <div class="kpi-value">${fmtMoney(eco)}</div>
      <div class="kpi-sub">retorno financeiro</div>
    </div>
    <div class="kpi-card" style="--kpi-color:#f7c948">
      <div class="kpi-icon"></div>
      <div class="kpi-label">${labelPontos}</div>
      <div class="kpi-value">${fmtNum(pts)}</div>
      <div class="kpi-sub">total acumulado</div>
    </div>
    <div class="kpi-card" style="--kpi-color:#9b59b6">
      <div class="kpi-icon"></div>
      <div class="kpi-label">Centros</div>
      <div class="kpi-value">${centros}</div>
      <div class="kpi-sub">${autores} colaboradores</div>
    </div>`;
}

// ── Triggers de Média Prioridade ───────────────────────────
// Clique no card de centro (página Centros)
function ddCardCentro(centro) {
  const rows = STATE.data.filter(r => r.centro === centro);
  const short = centro.split(' - ')[1] || centro;
  openDrilldown(`Melhorias — ${short}`, `${rows.length} melhorias neste centro`, rows, 'centro');
}

function ddColaborador(autor) {
  const rows = STATE.data.filter(r => r.autor === autor || r.autor.includes(autor));
  const pontos = STATE.pontosData.find(p => p.autor === autor);
  const subPts = pontos ? [
    pontos.pontosMelhorias && `${pontos.pontosMelhorias} pontos ano atual`,
    pontos.pontosAnoAnt && `${pontos.pontosAnoAnt} pontos ano anterior`,
    pontos.pontosExtras > 0 ? `${pontos.pontosExtras} extras` : null,
    pontos.pontosResgatados > 0 ? `-${pontos.pontosResgatados} resgatados` : null,
    `Total: ${pontos.total} pts`
  ].filter(Boolean).join(' • ') : `${rows.length} melhorias registradas`;

  // Força tamanho fixo igual ao drill-down de Metas
  document.getElementById('drilldown-modal').classList.add('meta-expanded');

  openDrilldown(autor, subPts, rows, 'colaborador');
}

// Clique no heatmap (mês/ano)
function ddHeatmap(mes, ano) {
  const rows = STATE.data.filter(r =>
    r.data && r.data.getMonth() === mes && r.data.getFullYear() === ano
  );
  const nomeMes = new Date(ano, mes).toLocaleDateString('pt-BR',{month:'long',year:'numeric'});
  openDrilldown(`Heatmap — ${nomeMes}`, `${rows.length} melhorias neste período`, rows, 'melhorias');
}

// Clique no Pareto (autor)
function ddPareto(autor) {
  const rows = [...STATE.data]
    .filter(r => r.autor && r.autor.includes(autor) && r.economia > 0)
    .sort((a, b) => b.economia - a.economia);
  openDrilldown(`Pareto — ${autor}`, `${rows.length} melhorias com economia`, rows, 'economia');
}

function renderDiaSemana(data = STATE.data) {
  const dias = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']; // ✅ nomes completos
  const counts = [0, 0, 0, 0, 0, 0, 0];
  data.forEach(d => { if (d.data) counts[d.data.getDay()]++; });
  getOrCreateChart('chart-diasemana', {
    type: 'bar',
    data: {
      labels: dias,
      datasets: [{
        label: 'Melhorias',
        data: counts,
        backgroundColor: counts.map((v, i) =>
          i === 0 || i === 6
            ? 'rgba(231,76,60,0.6)'
            : 'rgba(0,120,212,0.7)'
        ),
        borderRadius: 6
      }]
    },
    options: {
      ...chartDefaults('bar'),
      plugins: { ...chartDefaults('bar').plugins, legend: { display: false } }
    }
  });
}

function renderTopVolume(data = STATE.data) {
  const map = {};
  data.forEach(d => {
    if (!d.autor) return;
    map[d.autor] = (map[d.autor] || 0) + 1;
  });
  const sorted = Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, 10);
  getOrCreateChart('chart-top-volume', {
    type: 'bar',
    data: {
      labels: sorted.map(([k]) => k.split(' ')[0]),
      datasets: [{
        label: 'Melhorias',
        data: sorted.map(([, v]) => v),
        backgroundColor: 'rgba(80,227,194,0.75)',
        borderRadius: 6
      }]
    },
    options: {
      ...chartDefaults('bar'),
      indexAxis: 'y',
      plugins: {
        ...chartDefaults('bar').plugins,
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: items => sorted[items[0].dataIndex][0], // ✅ nome completo no hover
            label: c => ` ${c.parsed.x} melhorias`
          }
        }
      }
    }
  });
}

function ddKpiMeta() {
  if (!STATE.metas.length) {
    toast('Nenhuma meta cadastrada ainda.', 'warning');
    return;
  }

  const fCentro = document.getElementById('dash-filter-centro')?.value || '';
  const fAno = document.getElementById('dash-filter-ano')?.value || '';
  const fMes = document.getElementById('dash-filter-mes')?.value;

  const hoje = new Date();
  const MESES_NOME = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
  ];

  const metasFiltradas = STATE.metas.filter(m => {
    const centro = (m.centro || m.centro_fabril || 'GLOBAL').trim();
    const ano = parseInt(m.ano ?? hoje.getFullYear());
    const periodo = (m.periodo || '').toLowerCase();
    const mesMeta = m.mes != null ? parseInt(m.mes) : null;
    const mesFiltro = fMes ? parseInt(fMes) : null;

    if (fCentro && centro !== fCentro && centro !== 'GLOBAL') return false;
    if (fAno && ano !== parseInt(fAno)) return false;

    if (mesFiltro != null) {
      if (periodo === 'mensal') {
        if (mesMeta == null || mesMeta - 1 !== mesFiltro) return false;
      } else {
        return false;
      }
    }

    return true;
  });

  const totalMetas = metasFiltradas.length;

  if (!totalMetas) {
    toast('Nenhuma meta para o filtro selecionado.', 'warning');
    return;
  }

  const avaliacoes = metasFiltradas
    .map(m => {
      const metaVal = parseFloat(m.valor || m.meta_economia || 0);
      const metaQtd = parseInt(m.qtd || m.meta_quantidade || 0);
      const centro = m.centro || m.centro_fabril || 'GLOBAL';
      const periodo = (m.periodo || 'anual').toLowerCase();
      const ano = m.ano || hoje.getFullYear();
      const mMes = m.mes != null ? parseInt(m.mes) - 1 : null;

      let periodoLabel;
      if (periodo === 'mensal' && mMes != null) periodoLabel = MESES_NOME[mMes];
      else periodoLabel = periodo.charAt(0).toUpperCase() + periodo.slice(1);

      let mesesValidos = null;
      if (periodo === 'mensal') {
        mesesValidos = [mMes ?? hoje.getMonth()];
      } else if (periodo === 'trimestral') {
        const tri = Math.floor((mMes ?? hoje.getMonth()) / 3);
        mesesValidos = [tri * 3, tri * 3 + 1, tri * 3 + 2];
      }

      const filtro = d => d.data
        && (centro === 'GLOBAL' || d.centro === centro)
        && d.data.getFullYear() == ano
        && (mesesValidos === null || mesesValidos.includes(d.data.getMonth()))
        && !(STATE.excludedCollabs || []).includes(d.autor || '')
        && (!fCentro || d.centro === fCentro)
        && (!fMes || fMes === '' || d.data.getMonth() == parseInt(fMes));

      const dadosFiltrados = STATE.data.filter(filtro);
      const realEco = dadosFiltrados.reduce((s, d) => s + d.economia, 0);
      const realQtd = dadosFiltrados.length;

      const ecoOk = metaVal <= 0 || realEco >= metaVal;
      const qtdOk = metaQtd <= 0 || realQtd >= metaQtd;
      const temCriterio = metaVal > 0 || metaQtd > 0;

      const atingida = temCriterio && ecoOk && qtdOk;
      const parcial = temCriterio && !atingida && (ecoOk || qtdOk);

      const pct = metaVal > 0 ? Math.min((realEco / metaVal) * 100, 100) : 0;
      const color = atingida ? 'success' : parcial ? 'warning' : 'danger';

      return {
        metaVal,
        metaQtd,
        centro,
        periodo,
        periodoLabel,
        ano,
        mesIndex: mMes,
        realEco,
        realQtd,
        pct,
        color,
        atingida,
        parcial,
        ecoOk,
        qtdOk
      };
    })
    .sort((a, b) => {
      if (a.ano !== b.ano) return a.ano - b.ano;

      if (a.periodo === 'mensal' && b.periodo === 'mensal') {
        return (a.mesIndex ?? 99) - (b.mesIndex ?? 99);
      }

      if (a.periodo === 'mensal') return -1;
      if (b.periodo === 'mensal') return 1;

      return a.periodoLabel.localeCompare(b.periodoLabel, 'pt-BR');
    });

  const atingidas = avaliacoes.filter(a => a.atingida).length;
  const parciais = avaliacoes.filter(a => a.parcial).length;
  const abaixo = totalMetas - atingidas - parciais;

  const kpisHtml = `
    <div class="kpi-card" style="--kpi-color:#f7c948">
      <div class="kpi-icon">🎯</div>
      <div class="kpi-label">Total</div>
      <div class="kpi-value">${totalMetas}</div>
      <div class="kpi-sub">metas no período</div>
    </div>
    <div class="kpi-card" style="--kpi-color:#27ae60">
      <div class="kpi-icon">✅</div>
      <div class="kpi-label">Metas Atingidas</div>
      <div class="kpi-value" style="color:#27ae60">${atingidas}</div>
      <div class="kpi-sub">economia e quantidade cumpridas</div>
    </div>
    <div class="kpi-card" style="--kpi-color:#f39c12">
      <div class="kpi-icon">⚡</div>
      <div class="kpi-label">Parcialmente Atingidas</div>
      <div class="kpi-value" style="color:#f39c12">${parciais}</div>
      <div class="kpi-sub">economia ou quantidade parcialmente cumpridas</div>
    </div>
    <div class="kpi-card" style="--kpi-color:#e74c3c">
      <div class="kpi-icon">❌</div>
      <div class="kpi-label">Abaixo da Meta</div>
      <div class="kpi-value" style="color:#e74c3c">${abaixo}</div>
      <div class="kpi-sub">economia e quantidade não cumpridas</div>
    </div>
  `;

  const linhas = avaliacoes.map(({
    metaVal, metaQtd, centro, periodoLabel, ano,
    realEco, realQtd, pct, color,
    atingida, parcial, ecoOk, qtdOk
  }) => {
    const statusLabel = atingida ? '✅ Atingida' : parcial ? '⚡ Parcial' : '❌ Abaixo';
    const ecoIcon = metaVal > 0 ? (ecoOk ? '✅' : '❌') : '—';
    const qtdIcon = metaQtd > 0 ? (qtdOk ? '✅' : '❌') : '—';

    return `
      <tr style="border-bottom:1px solid var(--border)"
          onmouseover="this.style.background='var(--bg3)'"
          onmouseout="this.style.background=''">
        <td style="font-weight:700">${centro}</td>
        <td>${periodoLabel}</td>
        <td>${ano}</td>
        <td>${metaVal > 0 ? fmtMoney(metaVal) : '—'}</td>
        <td>${metaQtd > 0 ? metaQtd : '—'}</td>
        <td style="color:var(--success);font-weight:600">${fmtMoney(realEco)}</td>
        <td>${realQtd}</td>
        <td style="text-align:center">${ecoIcon}</td>
        <td style="text-align:center">${qtdIcon}</td>
        <td>
          <div style="display:flex;align-items:center;gap:8px">
            <div style="background:var(--bg3);border-radius:4px;height:6px;width:80px;overflow:hidden">
              <div style="height:100%;width:${pct.toFixed(0)}%;background:var(--${color});border-radius:4px"></div>
            </div>
            <span style="font-size:11px;font-weight:600">${pct.toFixed(0)}%</span>
          </div>
        </td>
        <td><span class="badge badge-${color}">${statusLabel}</span></td>
      </tr>
    `;
  }).join('');

  document.getElementById('dd-title').textContent = 'Visão Geral das Metas';
  document.getElementById('dd-sub').textContent =
    `${totalMetas} meta(s) — ${atingidas} atingida(s) • ${parciais} parcial(is) • ${abaixo} abaixo`;
  document.getElementById('dd-kpis').innerHTML = kpisHtml;
  document.getElementById('dd-empty').style.display = 'none';

  document.getElementById('dd-thead').innerHTML = `
    <tr>
      ${['Centro', 'Período', 'Ano', 'Meta R$', 'Meta Qtd', 'Realizado R$', 'Realizado Qtd', 'Economia ✓', 'Quantidade ✓', '% Meta', 'Status']
        .map(c => `<th style="padding:8px 12px;text-align:left;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--text2);background:var(--bg3);white-space:nowrap">${c}</th>`)
        .join('')}
    </tr>
  `;

  document.getElementById('dd-tbody').innerHTML = linhas;
  document.getElementById('drilldown-modal').classList.add('open', 'meta-expanded');
}

// ============================================================
// KPI META no header da página Metas
// ============================================================
document.querySelector('.nav-item[data-page="metas"]')
  .addEventListener('click', () => setTimeout(renderMetas, 50));

function ddMetaCentro(centro, ano) {
  const meses = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho',
                 'Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];

  const mesSel = metaMesSelecionado[`${centro}|${ano}`];

  const melhoriasCentro = STATE.data.filter(d =>
    (centro === 'GLOBAL' || d.centro === centro) &&
    d.data?.getFullYear() == ano &&
    String(d.status).toUpperCase() === 'APROVADO' &&
    (mesSel == null || d.data?.getMonth() === mesSel)
  );

  const melhoriasCentroTotal = STATE.data.filter(d =>
    (centro === 'GLOBAL' || d.centro === centro) &&
    d.data?.getFullYear() == ano &&
    (mesSel == null || d.data?.getMonth() === mesSel)
  );

  const totalEco = melhoriasCentro.reduce((s, d) => s + (parseFloat(d.economia) || 0), 0);
  const totalQtd = melhoriasCentro.length;
  const aprovadas = melhoriasCentro.length;

  const metasCentro = STATE.metas.filter(m =>
    (m.centro || m.centro_fabril) === centro &&
    parseInt(m.ano) === ano &&
    (m.periodo || '').toLowerCase() === 'mensal' &&
    (mesSel == null || parseInt(m.mes) === mesSel + 1)
  );

  const metaEcoTotal = metasCentro.reduce((s, m) => s + (parseFloat(m.meta_economia || m.valor || 0) || 0), 0);
  const metaQtdTotal = metasCentro.reduce((s, m) => s + (parseInt(m.meta_quantidade || m.qtd || 0) || 0), 0);

  const pctEcoTotal = metaEcoTotal > 0 ? Math.min((totalEco / metaEcoTotal) * 100, 100) : 0;
  const pctQtdTotal = metaQtdTotal > 0 ? Math.min((totalQtd / metaQtdTotal) * 100, 100) : 0;
  const pctColor = pctEcoTotal >= 100 ? '#27ae60' : pctEcoTotal >= 70 ? '#f39c12' : '#e74c3c';

  const now = new Date();

  const linhasMeses = meses
    .map((nomeMes, idx) => {
      const mesNum = idx + 1;
      const meta = metasCentro.find(m => parseInt(m.mes) === mesNum);
      if (!meta) return '';

      const metaEco = parseFloat(meta.meta_economia || meta.valor || 0) || 0;
      const metaQtd = parseInt(meta.meta_quantidade || meta.qtd || 0) || 0;

      const melhoriasMes = STATE.data.filter(d =>
        (centro === 'GLOBAL' || d.centro === centro) &&
        d.data?.getFullYear() == ano &&
        d.data?.getMonth() === idx &&
        String(d.status).toUpperCase() === 'APROVADO'
      );
      const melhoriasMesTotal = STATE.data.filter(d =>
        (centro === 'GLOBAL' || d.centro === centro) &&
        d.data?.getFullYear() == ano &&
        d.data?.getMonth() === idx
      );

      const realEco = melhoriasMes.reduce((s, d) => s + (parseFloat(d.economia) || 0), 0);
      const realQtd = melhoriasMesTotal.length;

      const pct = metaEco > 0 ? Math.min((realEco / metaEco) * 100, 100) : 0;
      const cor = pct >= 100 ? '#27ae60' : pct >= 70 ? '#f39c12' : metaEco > 0 ? '#e74c3c' : 'var(--accent)';
      const status = pct >= 100 ? '✅ Atingida' : pct >= 70 ? '⚠️ Quase' : metaEco > 0 ? '❌ Abaixo' : '—';
      const isMesAtual = mesNum === now.getMonth() + 1 && ano === now.getFullYear();

      return `
        <tr style="${isMesAtual ? 'background:rgba(0,120,212,0.07);' : ''}cursor:default;height:calc(100%/12)">
          <td>
            <strong>${nomeMes}</strong>
            ${isMesAtual ? '<span style="font-size:10px;color:var(--accent);margin-left:4px">← atual</span>' : ''}
          </td>
          <td>${metaEco > 0 ? fmtMoney(metaEco) : '—'}</td>
          <td>${metaQtd > 0 ? metaQtd : '—'}</td>
          <td style="color:var(--success);font-weight:600">${fmtMoney(realEco)}</td>
          <td>${realQtd}</td>
          <td>
            ${metaEco > 0 ? `
              <div style="display:flex;align-items:center;gap:6px">
                <div style="background:var(--bg3);border-radius:4px;height:6px;width:56px;overflow:hidden">
                  <div style="height:100%;width:${pct.toFixed(0)}%;background:${cor};border-radius:4px"></div>
                </div>
                <span style="font-size:11px;color:${cor};font-weight:700">${pct.toFixed(0)}%</span>
                <span style="font-size:10px;color:var(--text2)">${status}</span>
              </div>` : '<span style="color:var(--text2)">Sem meta</span>'}
          </td>
        </tr>`;
    })
    .filter(Boolean)
    .join('');

  const modal = document.getElementById('drilldown-modal');
  modal.classList.remove('retencao-expanded');
  modal.classList.add('meta-expanded');

  document.getElementById('dd-title').textContent = `${centro} — ${ano}`;
  document.getElementById('dd-sub').textContent = `Desempenho anual · ${totalQtd} melhorias · ${aprovadas} aprovadas`;
  document.getElementById('dd-kpis').innerHTML = `
    <div class="kpi-card" style="--kpi-color:#0078d4">
      <div class="kpi-icon">💰</div>
      <div class="kpi-label">Economia Aprovada</div>
      <div class="kpi-value" style="font-size:18px">${fmtMoney(totalEco)}</div>
      <div class="kpi-sub">${pctEcoTotal.toFixed(1)}% da meta anual</div>
    </div>
    <div class="kpi-card" style="--kpi-color:#50e3c2">
      <div class="kpi-icon">🎯</div>
      <div class="kpi-label">Meta Economia Anual</div>
      <div class="kpi-value" style="font-size:18px">${fmtMoney(metaEcoTotal)}</div>
      <div class="kpi-sub">Soma das metas mensais</div>
    </div>
    <div class="kpi-card" style="--kpi-color:#27ae60">
      <div class="kpi-icon">📋</div>
      <div class="kpi-label">Melhorias Aprovadas</div>
      <div class="kpi-value" style="font-size:18px">${totalQtd}</div>
      <div class="kpi-sub">${pctQtdTotal.toFixed(1)}% da meta anual</div>
    </div>
    <div class="kpi-card" style="--kpi-color:#111111">
      <div class="kpi-icon">📊</div>
      <div class="kpi-label">Meta Quantidade Anual</div>
      <div class="kpi-value" style="font-size:18px;color:#111111">${metaQtdTotal}</div>
      <div class="kpi-sub">Soma das metas mensais</div>
    </div>
  `;

  document.getElementById('dd-thead').innerHTML = `
    <tr>
      <th>Mês</th>
      <th>Meta R$</th>
      <th>Meta Qtd</th>
      <th>Realizado R$</th>
      <th>Realizado Qtd</th>
      <th>Progresso</th>
    </tr>`;

  document.getElementById('dd-tbody').innerHTML = linhasMeses;
  document.getElementById('dd-empty').style.display = 'none';

  requestAnimationFrame(() => {
    const table = document.getElementById('dd-tbody').closest('table');
    const wrap = table?.parentElement;
    if (wrap) { wrap.style.flex = '1'; wrap.style.overflow = 'hidden'; }
    if (table) { table.style.height = '100%'; table.style.width = '100%'; }
    const tbody = document.getElementById('dd-tbody');
    if (tbody) tbody.style.height = '100%';
    autosizeDrillModal();
  });

  openModal('drilldown-modal');
}

// ============================================================
// TEMA ESCURO / CLARO
// ============================================================
document.getElementById('theme-toggle-checkbox').addEventListener('click', function () {
  const overlay    = document.getElementById('theme-freeze-overlay');
  const iconEl     = document.getElementById('theme-icon');
  const labelEl    = document.getElementById('theme-label-text');
  const melhoriaEl = document.getElementById('theme-freeze-titulo');

  const bgAtual = getComputedStyle(document.documentElement)
    .getPropertyValue('--bg').trim();

  // Cor do texto baseada no tema ATUAL (antes de trocar)
  // darkTheme=false → tela clara agora → texto preto
  // darkTheme=true  → tela escura agora → texto branco
  if (melhoriaEl) {
    melhoriaEl.style.color = STATE.darkTheme ? '#FFFFFF' : '#0F172A';
  }

  if (overlay) {
    overlay.style.background = bgAtual;
    overlay.style.display    = 'flex';
  }

  // Dispara a barra de progresso
  setTimeout(() => {
    const bar = document.getElementById('theme-freeze-bar');
    if (bar) bar.style.width = '100%';
  }, 30);

  setTimeout(() => {
    STATE.darkTheme = !STATE.darkTheme;
    document.documentElement.setAttribute('data-theme', STATE.darkTheme ? 'dark' : 'light');

    if (iconEl)  iconEl.textContent  = STATE.darkTheme ? '☀️' : '🌙';
    if (labelEl) labelEl.textContent = STATE.darkTheme ? 'Modo Claro' : 'Modo Escuro';

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const gridColor  = STATE.darkTheme ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
        const labelColor = STATE.darkTheme ? '#94A3B8' : '#64748B';

        Object.values(STATE.charts).forEach(chart => {
          if (!chart || !chart.canvas || !document.body.contains(chart.canvas)) return;
          try {
            if (chart.options.scales) {
              Object.values(chart.options.scales).forEach(scale => {
                if (scale.ticks) scale.ticks.color = labelColor;
                if (scale.grid)  scale.grid.color  = gridColor;
              });
            }
            if (chart.options.plugins?.legend?.labels) {
              chart.options.plugins.legend.labels.color = labelColor;
            }
            chart.update('none');
          } catch (e) {
            const key = Object.keys(STATE.charts).find(k => STATE.charts[k] === chart);
            if (key) delete STATE.charts[key];
          }
        });

        // Some direto — sem fade no pai para não sumir os textos
        setTimeout(() => {
          if (overlay) {
            overlay.style.display = 'none';
            const bar = document.getElementById('theme-freeze-bar');
            if (bar) bar.style.width = '0%';
          }
        }, 1200);
      });
    });
  }, 30);

  addLog('Tema alterado', STATE.darkTheme ? 'Escuro' : 'Claro');
});

document.addEventListener('keydown', function(e) {
  if (e.key !== 'Enter') return;

  var tag = document.activeElement ? document.activeElement.tagName : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  // Se o modal de login estiver aberto, clica no botão Analista
  var loginModal = document.getElementById('login-modal');
  if (loginModal && loginModal.classList.contains('open')) {
    var btnAnalista = loginModal.querySelector('.login-role-btn[data-role="analista"]');
    // Tenta pelo data-role, senão procura pelo texto
    if (!btnAnalista) {
      var btns = loginModal.querySelectorAll('.login-role-btn');
      btns.forEach(function(btn) {
        if (btn.textContent.toLowerCase().indexOf('analista') !== -1) {
          btnAnalista = btn;
        }
      });
    }
    if (btnAnalista) btnAnalista.click();

    // Depois clica no botão de confirmar/entrar do modal
    setTimeout(function() {
      var btnEntrar = loginModal.querySelector('.btn-primary');
      if (btnEntrar) btnEntrar.click();
    }, 100);
    return;
  }

  // Se não estiver logado e modal fechado, abre o modal e seleciona analista automaticamente
  if (!STATE.currentProfile) {
  setTimeout(function() {
    var modal = document.getElementById('login-modal');
    if (!modal) return;
    var btns = modal.querySelectorAll('.login-role-btn');
    btns.forEach(function(btn) {
      if (btn.textContent.toLowerCase().indexOf('analista') !== -1) {
        btn.click();
      }
    });
    setTimeout(function() {
      var btnEntrar = modal.querySelector('.btn-primary');
      if (btnEntrar) btnEntrar.click();
    }, 100);
  }, 150);
}
});

function ddRetencao() {
  const data = STATE.data.length ? getFilteredDash() : [];
  const emUso  = data.filter(d => d.statusEficacia === 'EM USO');
  const semUso = data.filter(d => d.statusEficacia === 'SEM USO');
  const aguard = data.filter(d => !d.statusEficacia || d.statusEficacia === 'Não Verificado');
  const total  = emUso.length + semUso.length;
  const taxa   = total > 0 ? (emUso.length / total * 100).toFixed(1) : null;

  // Ordena: SEM USO primeiro, EM USO depois, Aguardando por último
  const ordem = { 'SEM USO': 0, 'EM USO': 1 };
  const rows = [...data]
    .filter(d => d.statusEficacia)
    .sort((a, b) => (ordem[a.statusEficacia] ?? 2) - (ordem[b.statusEficacia] ?? 2));

  // Abre o drill-down padrão
  openDrilldown(
    'Taxa de Retenção',
    taxa !== null ? `${taxa}% de retenção — ${emUso.length} em uso · ${semUso.length} sem uso · ${aguard.length} aguardando` : 'Nenhuma melhoria verificada ainda',
    rows,
    'melhorias'
  );

  // Sobrescreve KPIs com contexto de retenção
  const corTaxa = taxa === null ? 'var(--text)' : taxa >= 70 ? '#10B981' : taxa >= 50 ? '#F59E0B' : '#EF4444';
  document.getElementById('dd-kpis').innerHTML = `
    <div class="kpi-card" style="--kpi-color:#10B981">
      <div class="kpi-icon"></div>
      <div class="kpi-label">Taxa de Retenção</div>
      <div class="kpi-value" style="color:${corTaxa}">${taxa !== null ? taxa + '%' : '—'}</div>
      <div class="kpi-sub">${total} melhorias verificadas</div>
    </div>
    <div class="kpi-card" style="--kpi-color:#10B981">
      <div class="kpi-icon"></div>
      <div class="kpi-label">Em Uso</div>
      <div class="kpi-value" style="color:#10B981">${emUso.length}</div>
      <div class="kpi-sub">${total > 0 ? (emUso.length / total * 100).toFixed(1) : 0}% do verificado</div>
    </div>
    <div class="kpi-card" style="--kpi-color:#EF4444">
      <div class="kpi-icon"></div>
      <div class="kpi-label">Sem Uso</div>
      <div class="kpi-value" style="color:#EF4444">${semUso.length}</div>
      <div class="kpi-sub">${total > 0 ? (semUso.length / total * 100).toFixed(1) : 0}% do verificado</div>
    </div>
    <div class="kpi-card" style="--kpi-color:#F59E0B">
      <div class="kpi-icon"></div>
      <div class="kpi-label">Aguardando</div>
      <div class="kpi-value" style="color:#F59E0B">${aguard.length}</div>
      <div class="kpi-sub">${data.length > 0 ? (aguard.length / data.length * 100).toFixed(1) : 0}% do total</div>
    </div>`;

  addLog('Drill-down', 'Taxa de Retenção');
}

// ═══════════════════════════════════════════════
// ANALYTICS — Modal de Grupo
// ═══════════════════════════════════════════════
const AG_CONFIG = {
  roi: {
    icon: '💹',
    title: 'ROI & Economia',
    sub: 'Retorno financeiro, distribuição de valor e eficiência por colaborador',
    color: '#10B981',
    render(body) {
      const data = getAgFilteredData();
      body.innerHTML = `
        <!-- SEÇÃO 1: Visão Macro -->
        <div class="ag-section">
          <div class="ag-section-header" style="border-left-color:#10B981">
            <span class="ag-section-icon">📈</span>
            <div>
              <div class="ag-section-title">Visão Macro do Programa</div>
              <div class="ag-section-sub">Evolução do patrimônio gerado e as iniciativas de maior impacto</div>
            </div>
          </div>
          <div class="ag-charts-grid ag-grid-2" style="grid-template-columns:2fr 1fr">
            <div class="chart-card">
              <div class="chart-title">ROI Acumulado no Tempo <span>patrimônio total gerado</span></div>
              <div class="chart-wrap" style="height:220px"><canvas id="chart-roi-acumulado"></canvas></div>
            </div>
            <div class="chart-card">
              <div class="chart-title">🏆 Top 10 Maiores Economias <span>maiores retornos individuais</span></div>
              <div class="chart-wrap" style="height:220px"><canvas id="chart-roi-top10"></canvas></div>
            </div>
          </div>
        </div>

        <div class="ag-divider"></div>

        <!-- SEÇÃO 2: Eficiência por Centro -->
        <div class="ag-section">
          <div class="ag-section-header" style="border-left-color:#0078d4">
            <span class="ag-section-icon">🏭</span>
            <div>
              <div class="ag-section-title">Eficiência por Centro Fabril</div>
              <div class="ag-section-sub">Volume de melhorias vs. economia gerada — revela quem trabalha mais e quem gera mais valor</div>
            </div>
          </div>
          <div class="ag-charts-grid ag-grid-1">
            <div class="chart-card">
              <div class="chart-title">Scatter: Volume × Economia por Centro <span>bolhas maiores = mais melhorias</span></div>
              <div class="chart-wrap" style="height:390px"><canvas id="chart-scatter-centro"></canvas></div>
            </div>
          </div>
        </div>

        <div class="ag-divider"></div>

        <!-- SEÇÃO 3: Perfil e Categorias -->
        <div class="ag-section">
          <div class="ag-section-header" style="border-left-color:#F59E0B">
            <span class="ag-section-icon">🎯</span>
            <div>
              <div class="ag-section-title">Perfil Financeiro & Categorias</div>
              <div class="ag-section-sub">Como o valor está distribuído e quais tipos de melhoria geram mais retorno</div>
            </div>
          </div>
          <div class="ag-charts-grid ag-grid-2">
            <div class="chart-card">
              <div class="chart-title">Distribuição por Faixa de ROI <span>perfil financeiro do programa</span></div>
              <div class="chart-wrap" style="height:220px"><canvas id="chart-roi-faixa"></canvas></div>
            </div>
            <div class="chart-card">
              <div class="chart-title">ROI Médio por Classe Primária <span>onde focar os próximos esforços</span></div>
              <div class="chart-wrap" style="height:220px"><canvas id="chart-roi-classe"></canvas></div>
            </div>
          </div>
        </div>

        <div class="ag-divider"></div>

        <!-- SEÇÃO 4: Pessoas -->
        <div class="ag-section">
          <div class="ag-section-header" style="border-left-color:#9b59b6">
            <span class="ag-section-icon">👤</span>
            <div>
              <div class="ag-section-title">Capital Humano</div>
              <div class="ag-section-sub">Os colaboradores que mais geram valor financeiro para o programa</div>
            </div>
          </div>
          <div class="ag-charts-grid ag-grid-1">
            <div class="chart-card">
              <div class="chart-title">Eficiência por Colaborador — Top 10 <span>economia média por melhoria submetida</span></div>
              <div class="chart-wrap" style="height:220px"><canvas id="chart-eficiencia-colab"></canvas></div>
            </div>
          </div>
        </div>`;

      requestAnimationFrame(() => {
        renderRoiAcumulado(data);
        renderRoiTop10(data);
        renderScatterCentro(data);
        renderRoiFaixa(data);
        renderRoiClasse(data);
        renderEficienciaColab(data);
      });
    }
  },

  processo: {
    icon: '📊',
    title: 'Processo & Qualidade',
    sub: 'Eficiência do programa: Pareto, conversão, ABC e distribuição por classe',
    color: '#0078d4',
    render(body) {
      const data = getAgFilteredData();
      body.innerHTML = `
        <!-- SEÇÃO 1: Concentração de Valor -->
        <div class="ag-section">
          <div class="ag-section-header" style="border-left-color:#0078d4">
            <span class="ag-section-icon">📊</span>
            <div>
              <div class="ag-section-title">Concentração de Valor</div>
              <div class="ag-section-sub">Quais melhorias concentram a maior parte da economia gerada</div>
            </div>
          </div>
          <div class="ag-charts-grid ag-grid-1">
            <div class="chart-card">
              <div class="chart-title">Análise de Pareto <span>top 20% gerando 80% da economia</span></div>
              <div class="chart-wrap-tall"><canvas id="chart-pareto"></canvas></div>
            </div>
          </div>
        </div>

        <div class="ag-divider"></div>

        <!-- SEÇÃO 2: Funil de Aprovação -->
        <div class="ag-section">
          <div class="ag-section-header" style="border-left-color:#10B981">
            <span class="ag-section-icon">⚙️</span>
            <div>
              <div class="ag-section-title">Funil de Aprovação</div>
              <div class="ag-section-sub">Eficiência do processo de aprovação e classificação dos centros</div>
            </div>
          </div>
          <div class="ag-charts-grid ag-grid-2" style="grid-template-columns:2fr 1fr">
            <div class="chart-card">
              <div class="chart-title">Taxa de Conversão Mensal <span>submetidas vs aprovadas</span></div>
              <div class="chart-wrap" style="height:220px"><canvas id="chart-conversao"></canvas></div>
            </div>
            <div class="chart-card">
              <div class="chart-title">Curva ABC por Centro Fabril</div>
              <div class="chart-wrap" style="height:220px"><canvas id="chart-abc"></canvas></div>
            </div>
          </div>
        </div>

        <div class="ag-divider"></div>

        <!-- SEÇÃO 3: Categorização -->
        <div class="ag-section">
          <div class="ag-section-header" style="border-left-color:#9b59b6">
            <span class="ag-section-icon">🔬</span>
            <div>
              <div class="ag-section-title">Categorização Secundária</div>
              <div class="ag-section-sub">Distribuição pelas classes secundárias mais recorrentes</div>
            </div>
          </div>
          <div class="ag-charts-grid ag-grid-1">
            <div class="chart-card">
              <div class="chart-title">Melhorias por Classe Secundária <span>top 10 categorias</span></div>
              <div class="chart-wrap" style="height:220px"><canvas id="chart-secundaria"></canvas></div>
            </div>
          </div>
        </div>`;

      requestAnimationFrame(() => {
        renderPareto(data);
        renderConversao(data);
        renderABC(data);
        renderSecundaria(data);
      });
    }
  },

  pessoas: {
    icon: '👥',
    title: 'Pessoas & Engajamento',
    sub: 'Contribuições individuais, produtividade e dias de maior engajamento',
    color: '#F59E0B',
    render(body) {
      const data = getAgFilteredData();
      body.innerHTML = `
        <!-- SEÇÃO 1: Desempenho Individual -->
        <div class="ag-section">
          <div class="ag-section-header" style="border-left-color:#F59E0B">
            <span class="ag-section-icon">👤</span>
            <div>
              <div class="ag-section-title">Desempenho Individual</div>
              <div class="ag-section-sub">Qualidade vs. quantidade — quem gera mais valor e quem mais contribui</div>
            </div>
          </div>
          <div class="ag-charts-grid ag-grid-2">
            <div class="chart-card">
              <div class="chart-title">Produtividade por Colaborador <span>economia média — top 10</span></div>
              <div class="chart-wrap" style="height:260px"><canvas id="chart-produtividade"></canvas></div>
            </div>
            <div class="chart-card">
              <div class="chart-title">🏅 Top 10 por Volume de Melhorias</div>
              <div class="chart-wrap" style="height:260px"><canvas id="chart-top-volume"></canvas></div>
            </div>
          </div>
        </div>

        <div class="ag-divider"></div>

        <!-- SEÇÃO 2: Padrão de Engajamento -->
        <div class="ag-section">
          <div class="ag-section-header" style="border-left-color:#e74c3c">
            <span class="ag-section-icon">📆</span>
            <div>
              <div class="ag-section-title">Padrão de Engajamento</div>
              <div class="ag-section-sub">Em quais dias da semana o time mais submete melhorias</div>
            </div>
          </div>
          <div class="ag-charts-grid ag-grid-1">
            <div class="chart-card">
              <div class="chart-title">Melhorias por Dia da Semana <span>distribuição semanal</span></div>
              <div class="chart-wrap" style="height:220px"><canvas id="chart-diasemana"></canvas></div>
            </div>
          </div>
        </div>`;

      requestAnimationFrame(() => {
        renderProdutividade(data);
        renderTopVolume(data);
        renderDiaSemana(data);
      });
    }
  }
};

function closeAgModal() {
  document.getElementById('ag-modal-overlay').classList.remove('open');
  document.body.style.overflow = '';

  const tip = document.getElementById('ag-logic-tooltip');
  if (tip) tip.classList.remove('visible');
}

function getAgCurrentGrupo() {
  const overlay = document.getElementById('ag-modal-overlay');
  return overlay?.dataset?.grupo || '';
}

// Retorna os dados filtrados pelos filtros do modal de analytics
function getAgFilteredData() {
  const { centro, ano, mes } = STATE.agFilters;
  return STATE.data.filter(d => {
    if (centro && d.centro !== centro) return false;
    if (ano && d.data?.getFullYear() !== parseInt(ano)) return false;
    if (mes !== '' && mes !== null && d.data?.getMonth() !== parseInt(mes)) return false;
    return true;
  });
}

// Popula os selects do filtro com os dados disponíveis
function populateAgFilters() {
  const centros = [...new Set(STATE.data.map(d => d.centro))].sort();
  const anos = [...new Set(STATE.data.map(d => d.data?.getFullYear()).filter(Boolean))].sort((a, b) => b - a);

  const selCentro = document.getElementById('ag-filter-centro');
  const selAno = document.getElementById('ag-filter-ano');
  const selMes = document.getElementById('ag-filter-mes');

  if (!selCentro || !selAno || !selMes) return;

  const { centro, ano, mes } = STATE.agFilters;

  selCentro.innerHTML = `<option value="">Todos os Centros</option>` +
    centros.map(c => `<option value="${c}" ${c === centro ? 'selected' : ''}>${c.split(' - ').pop()}</option>`).join('');

  selAno.innerHTML = `<option value="">Todos os Anos</option>` +
    anos.map(a => `<option value="${a}" ${String(a) === String(ano) ? 'selected' : ''}>${a}</option>`).join('');

  selMes.value = mes ?? '';
}

// Tooltip de lógica de análise
const AG_LOGIC = {
  roi: [
    'ROI Acumulado — visão macro do patrimônio gerado',
    'Top 10 Economias — as iniciativas mais valiosas',
    'Scatter Centro — eficiência vs. esforço por unidade',
    'Faixas de ROI — perfil financeiro do programa',
    'ROI por Classe — onde focar os próximos esforços',
    'Eficiência por Colaborador — quem mais gera valor',
  ],
  processo: [
    'Pareto — 20% das melhorias que geram 80% do valor',
    'Conversão Mensal — funil de submissão → aprovação',
    'Curva ABC — classificação estratégica dos centros',
    'Classe Secundária — detalhamento por categoria',
  ],
  pessoas: [
    'Produtividade — economia média por colaborador',
    'Volume — quem mais contribui em quantidade',
    'Dia da Semana — quando o time mais engaja',
  ],
};

function showAgLogic(grupo, btnEl) {
  if (!btnEl) return;

  let tip = document.getElementById('ag-logic-tooltip');
  if (!tip) {
    tip = document.createElement('div');
    tip.id = 'ag-logic-tooltip';
    tip.className = 'ag-logic-tooltip';
    document.body.appendChild(tip);
  }

  if (tip.classList.contains('visible') && tip.dataset.grupo === grupo) {
    tip.classList.remove('visible');
    return;
  }

  const steps = AG_LOGIC[grupo] || [];
  tip.dataset.grupo = grupo;
  tip.innerHTML = `
    <div class="ag-logic-tooltip-title">📐 Lógica de Análise</div>
    ${steps.map((s, i) => `
      <div class="ag-logic-step">
        <div class="ag-logic-step-num">${i + 1}</div>
        <div>${s}</div>
      </div>
    `).join('')}
  `;

  const rect = btnEl.getBoundingClientRect();
  const tipWidth = 320;
  const left = Math.max(12, Math.min(rect.right - tipWidth, window.innerWidth - tipWidth - 12));
  const top = rect.bottom + 8;

  tip.style.left = left + 'px';
  tip.style.top = top + 'px';
  tip.classList.add('visible');

  setTimeout(() => {
    document.addEventListener('click', function handler(e) {
      if (!tip.contains(e.target) && e.target !== btnEl) {
        tip.classList.remove('visible');
        document.removeEventListener('click', handler);
      }
    });
  }, 10);
}

function bindAgLogicButton(grupo) {
  const btn = document.getElementById('ag-logic-info-btn');
  if (!btn) return;

  btn.onclick = function (e) {
    e.stopPropagation();
    showAgLogic(grupo, btn);
  };
}

function bindAgExportButton() {
  const btn = document.querySelector('.ag-btn-export');
  if (!btn) return;

  btn.onclick = exportarAgAnalise;
}

function syncAgModalBindings(grupo) {
  bindAgLogicButton(grupo);
  bindAgExportButton();
}

function openAgModal(grupo) {
  if (!STATE.data.length) {
    toast('Carregue os dados antes de explorar as análises.', 'warning');
    return;
  }

  const cfg = AG_CONFIG[grupo];
  if (!cfg) return;

  if (!STATE.agDataSnapshot || typeof STATE.agDataSnapshot !== 'object') {
    STATE.agDataSnapshot = {};
  }

  document.getElementById('ag-modal-icon').textContent = cfg.icon;
  document.getElementById('ag-modal-title').textContent = cfg.title;
  document.getElementById('ag-modal-sub').textContent = cfg.sub;
  document.getElementById('ag-modal-header').style.borderBottomColor = cfg.color;
  document.getElementById('ag-modal-overlay').dataset.grupo = grupo;

  populateAgFilters();

  const snapshot = `${STATE.data.length}-${STATE.data[0]?.nr}-${STATE.agFilters.centro}-${STATE.agFilters.ano}-${STATE.agFilters.mes}`;
  const jaRenderizado = STATE.agRendered.has(grupo);
  const dadosMudaram = STATE.agDataSnapshot[grupo] !== snapshot;
  const modalBody = document.getElementById('ag-modal-body');

  destroyAnalyticsCharts();
  cfg.render(modalBody);

  if (!jaRenderizado || dadosMudaram) {
    STATE.agRendered.add(grupo);
    STATE.agDataSnapshot[grupo] = snapshot;
  }

  syncAgModalBindings(grupo);

  document.getElementById('ag-modal-overlay').classList.add('open');
  document.body.style.overflow = '';
  if (modalBody) modalBody.scrollTop = 0;

  addLog('Drill-down', `Analytics · ${cfg.title}`);
}

function reRenderAgModal() {
  const overlay = document.getElementById('ag-modal-overlay');
  if (!overlay.classList.contains('open')) return;

  const grupo = overlay.dataset.grupo;
  if (!grupo) return;

  const cfg = AG_CONFIG[grupo];
  if (!cfg) return;

  const modalBody = document.getElementById('ag-modal-body');
  destroyAnalyticsCharts();
  cfg.render(modalBody);

  const snapshot = `${STATE.data.length}-${STATE.data[0]?.nr}-${STATE.agFilters.centro}-${STATE.agFilters.ano}-${STATE.agFilters.mes}`;
  STATE.agRendered.add(grupo);
  STATE.agDataSnapshot[grupo] = snapshot;

  syncAgModalBindings(grupo);
}

function renderScatterCentro(data) {
  // Agrupa por centro: volume e economia
  const byCentro = {};
  data.forEach(d => {
    if (!byCentro[d.centro]) byCentro[d.centro] = { volume: 0, economia: 0 };
    byCentro[d.centro].volume++;
    byCentro[d.centro].economia += d.economia || 0;
  });

  const pontos = Object.entries(byCentro).map(([centro, v], i) => ({
    x: v.volume,
    y: v.economia,
    label: centro.split(' - ').pop(),
    cor: COLORS[i % COLORS.length]
  }));

  getOrCreateChart('chart-scatter-centro', {
    type: 'scatter',
    data: {
      datasets: pontos.map(p => ({
        label: p.label,
        data: [{ x: p.x, y: p.y }],
        backgroundColor: p.cor + 'CC',
        borderColor: p.cor,
        borderWidth: 2,
        pointRadius: Math.max(8, Math.min(p.x / 3, 28)),
        pointHoverRadius: Math.max(10, Math.min(p.x / 3 + 3, 32)),
      }))
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: 'rgba(0,0,0,0.85)',
          padding: 12,
          cornerRadius: 8,
          callbacks: {
            title: items => items[0].dataset.label,
            label: item => [
              `Volume: ${item.parsed.x} melhorias`,
              `Economia: ${fmtMoney(item.parsed.y)}`
            ]
          }
        },
        // Labels dos centros nos pontos
        datalabels: {
          display: true,
          align: 'top',
          offset: 6,
          color: '#94A3B8',
          font: { size: 9, weight: '600' },
          formatter: (_, ctx) => ctx.dataset.label
        }
      },
      scales: {
        x: {
          title: { display: true, text: 'Volume de Melhorias', color: '#94A3B8', font: { size: 10 } },
          ticks: { color: '#94A3B8', font: { size: 10 } },
          grid: { color: 'rgba(148,163,184,0.1)' }
        },
        y: {
          title: { display: true, text: 'Economia Gerada (R$)', color: '#94A3B8', font: { size: 10 } },
          ticks: { callback: v => fmtMoney(v), color: '#94A3B8', font: { size: 10 } },
          grid: { color: 'rgba(148,163,184,0.1)' }
        }
      },
      plugins: [ChartDataLabels]
    }
  });
}

function abrirModalMesCompleto(ano, mes) {
  const rows = STATE.data.filter(r =>
    r.data?.getFullYear() === ano &&
    r.data?.getMonth() === mes
  );

  if (!rows.length) {
    toast('Nenhuma melhoria registrada neste mês.', 'info');
    return;
  }

  openDrilldown(
    `${MESES_ABR[mes]} de ${ano}`,
    `${rows.length} melhoria${rows.length !== 1 ? 's' : ''} neste mês`,
    rows,
    'melhorias'
  );
}

function renderHeatmapAnos() {
  heatmapNivel = "anos";
  atualizarBotaoHeatmap();

  if (!document.getElementById('heatmap-tooltip')) {
    const tip = document.createElement('div');
    tip.id = 'heatmap-tooltip';
    tip.style.cssText = `
      display:none; position:fixed; z-index:9999;
      background:var(--bg2); border:1px solid var(--border);
      border-radius:8px; padding:8px 12px;
      font-size:12px; color:var(--text1);
      pointer-events:none; white-space:nowrap;
      box-shadow:0 4px 16px rgba(0,0,0,0.35);`;
    document.body.appendChild(tip);
  }

  // Range 2025-2034
  const anos = Array.from({length: 10}, (_, i) => 2025 + i);
  const counts = anos.map(ano => 
    STATE.data.filter(r => r.data?.getFullYear() === ano).length
  );
  const maxCount = Math.max(...counts, 1);

  const labelsEl = document.getElementById('heatmap-labels');
  labelsEl.innerHTML = anos.map(a => `<div style="font-size:11px;font-weight:700">${a}</div>`).join('');

  const heatmapEl = document.getElementById('heatmap');
  heatmapEl.style.gridTemplateColumns = 'repeat(10, 1fr)';
  labelsEl.style.gridTemplateColumns = 'repeat(10, 1fr)';
  heatmapEl.innerHTML = '';

// ✅ Botão DRILL-DOWN anos (aparece abaixo do heatmap)
// ✅ Força exibição do container
const detailEl = document.getElementById('heatmap-month-detail');
detailEl.style.display = 'block !important';
detailEl.style.opacity = '1 !important';

// ✅ Botão VER TODAS (igual meses/dias)
detailEl.innerHTML = `
<div style="font-weight:600;font-size:13px;margin-bottom:6px">
      📅 Anos (2025-2034)
    </div>
    <button onclick="abrirModalAnosComMelhoria()" 
            style="background:linear-gradient(135deg,var(--accent),#5a67d8);color:white;border:none;padding:8px 16px;border-radius:20px;font-size:12px;font-weight:600;cursor:pointer;width:100%;margin-top:4px">
      📊 Ver TODAS ${totalAnosMelhorias()} melhorias dos anos
`;

  document.getElementById('heatmap-month-detail').style.display = 'block';  

  anos.forEach((ano, i) => {
    const count = counts[i];
    const opacity = count > 0 ? (0.15 + (count / maxCount * 0.85)).toFixed(2) : '0.08';

    const cell = document.createElement('div');
    cell.className = 'heatmap-cell heatmap-ano-cell';
    // ✅ Sem data-count
    cell.style.background = `rgba(0,120,212,${opacity})`;
    cell.style.border = '1px solid rgba(0,120,212,0.15)';
    cell.style.cursor = 'pointer';

    const countLabel = count === 0 ? 'Nenhuma melhoria' : `${count} melhoria${count !== 1 ? 's' : ''}`;

    cell.addEventListener('mouseenter', (e) => {
      const tip = document.getElementById('heatmap-tooltip');
      tip.innerHTML = `
        <div style="font-weight:700;margin-bottom:3px;color:var(--text1)">Ano de ${ano}</div>
        <div style="color:${count > 0 ? 'var(--accent)' : 'var(--text2)'}">
          ${count > 0 ? '✅' : '○'} ${countLabel}
        </div>
        ${count > 0 ? `<div style="font-size:10px;color:var(--text2);margin-top:4px">Clique para ver os meses</div>` : ''}`;
      tip.style.display = 'block';
      tip.style.left = (e.clientX + 14) + 'px';
      tip.style.top = (e.clientY - 48) + 'px';
    });

    cell.addEventListener('mousemove', (e) => {
      const tip = document.getElementById('heatmap-tooltip');
      tip.style.left = (e.clientX + 14) + 'px';
      tip.style.top = (e.clientY - 48) + 'px';
    });

    cell.addEventListener('mouseleave', () => {
      const tip = document.getElementById('heatmap-tooltip');
      if (tip) tip.style.display = 'none';
    });

    cell.onclick = () => navegarHeatmapAno(ano);

    heatmapEl.appendChild(cell);
  });

  document.getElementById('heatmap-month-detail').style.display = 'block';
}

function renderHeatmapMeses(ano) {
  heatmapNivel = 'meses';
  mesExpandido = ano;
  atualizarBotaoHeatmap();

  // ✅ Garantir tooltip no DOM
  if (!document.getElementById('heatmap-tooltip')) {
    const tip = document.createElement('div');
    tip.id = 'heatmap-tooltip';
    tip.style.cssText = `display:none;position:fixed;z-index:9999;
      background:var(--bg2);border:1px solid var(--border);border-radius:8px;
      padding:8px 12px;font-size:12px;color:var(--text1);pointer-events:none;
      white-space:nowrap;box-shadow:0 4px 16px rgba(0,0,0,0.35)`;
    document.body.appendChild(tip);
  }

  const heatmapEl = document.getElementById('heatmap');
  const labelsEl  = document.getElementById('heatmap-labels');

  heatmapEl.className = 'heatmap';
  labelsEl.className  = 'heatmap-labels';

  // ✅ DECLARADAS NO TOPO — acessíveis em todos os closures abaixo
  const MESES_ABR  = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  const MESES_NOME = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho',
                      'Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];

  labelsEl.style.gridTemplateColumns = 'repeat(12, 1fr)';
  heatmapEl.style.gridTemplateColumns = 'repeat(12, 1fr)';
  labelsEl.innerHTML = MESES_ABR.map(m => `<div>${m}</div>`).join('');
  heatmapEl.innerHTML = '';

  const counts   = MESES_ABR.map((_, i) =>
    STATE.data.filter(r => r.data?.getFullYear() === ano && r.data?.getMonth() === i).length
  );
  const maxCount = Math.max(...counts, 1);

  MESES_ABR.forEach((_, i) => {
    const count   = counts[i];
    const opacity = count > 0 ? (0.15 + (count / maxCount) * 0.85).toFixed(2) : 0.08;
    const cell    = document.createElement('div');
    cell.className    = 'heatmap-cell';
    cell.style.background = `rgba(0,120,212,${opacity})`;
    cell.style.border     = '1px solid rgba(0,120,212,0.15)';
    cell.style.cursor     = 'pointer';

    const label      = `${MESES_NOME[i]} de ${ano}`;
    const countLabel = count === 0 ? 'Nenhuma melhoria' : `${count} melhoria${count !== 1 ? 's' : ''}`;

    cell.addEventListener('mouseenter', e => {
      const tip = document.getElementById('heatmap-tooltip');
      tip.innerHTML = `
        <div style="font-weight:700;margin-bottom:3px;color:var(--text1)">${label}</div>
        <div style="color:${count > 0 ? 'var(--accent)' : 'var(--text2)'}">${countLabel}</div>
        ${count > 0 ? `<div style="font-size:10px;color:var(--text2);margin-top:4px">Clique para ver os dias</div>` : ''}`;
      tip.style.display = 'block';
      tip.style.left    = (e.clientX + 14) + 'px';
      tip.style.top     = (e.clientY - 48) + 'px';
    });
    cell.addEventListener('mousemove', e => {
      const tip = document.getElementById('heatmap-tooltip');
      tip.style.left = (e.clientX + 14) + 'px';
      tip.style.top  = (e.clientY - 48) + 'px';
    });
    cell.addEventListener('mouseleave', () => {
      document.getElementById('heatmap-tooltip').style.display = 'none';
    });

    // ✅ Usando helper global — sem depender de variável local no onclick
    cell.onclick = () => navegarHeatmapMes(i, ano);

    heatmapEl.appendChild(cell);
  });

  const totalAno = counts.reduce((a, b) => a + b, 0);
document.getElementById('heatmap-month-detail').innerHTML = `
  <div style="font-weight:600;font-size:13px;margin-bottom:6px">📅 Ano de ${ano}</div>
  ${totalAno > 0
    ? `<button onclick="abrirModalAnoCompleto(${ano})" style="background:linear-gradient(135deg,var(--accent),#5a67d8);color:white;border:none;padding:8px 16px;border-radius:20px;font-size:12px;font-weight:600;cursor:pointer;width:100%;margin-top:4px">
         📊 Ver TODAS ${totalAno} melhorias do ano
       </button>`
    : `<div style="font-size:12px;color:var(--text2);font-style:italic;text-align:center;padding:6px 0;margin-top:4px">
         🚫 Nenhuma melhoria neste ano
       </div>`
  }
`;
document.getElementById('heatmap-month-detail').style.display = 'block';
}

function atualizarBotaoHeatmap() {
  const btn = document.getElementById("heatmap-back-btn");
  if (!btn) return;

  // ✅ SEMPRE zera estado anterior
  btn.onclick = null;
  
  if (heatmapNivel === "anos") {
    btn.style.display = "none";
    return;
  }

  // ✅ CSS MODERNO só para os 2 botões desejados
  btn.style.display = "inline-flex";
  btn.style.alignItems = "center";
  btn.style.gap = "6px";
  btn.style.padding = "6px 12px";
  btn.style.background = "linear-gradient(135deg, var(--accent), #5a67d8)";
  btn.style.color = "white";
  btn.style.borderRadius = "20px";
  btn.style.fontSize = "11px";
  btn.style.fontWeight = "600";
  btn.style.cursor = "pointer";
  btn.style.boxShadow = "0 2px 8px rgba(0,120,212,0.3)";
  btn.style.transition = "all 0.2s ease";

  if (heatmapNivel === "meses") {
    btn.innerHTML = "← Voltar aos anos";
    btn.onclick = renderHeatmapAnos;
  }

  if (heatmapNivel === "dias") {
    // ✅ Corrige mesExpandido (suporta número ou objeto)
    const ano = mesExpandido.year || mesExpandido || new Date().getFullYear();
    btn.innerHTML = "← Voltar aos meses";
    btn.onclick = () => renderHeatmapMeses(ano);
  }
}

function abrirModalAnoCompleto(ano) {
  const rows = STATE.data.filter(r => r.data?.getFullYear() === ano);

  if (!rows.length) {
    toast('Nenhuma melhoria registrada neste ano.', 'info');
    return;
  }

  openDrilldown(
    `Ano de ${ano}`,
    `${rows.length} melhoria${rows.length !== 1 ? 's' : ''} registradas no ano`,
    rows,
    'melhorias'
  );
}

// HELPER 1: Para anos → meses
function navegarHeatmapAno(ano) {
  hideTooltip();
  renderHeatmapMeses(ano);
}

// HELPER 2: Para meses → dias  
function navegarHeatmapMes(mes, ano) {
  hideTooltip();
  renderHeatmapDias(mes, ano);
}

// HELPER 3: Tooltip (global)
function hideTooltip() {
  const tip = document.getElementById('heatmap-tooltip');
  if (tip) tip.style.display = 'none';
}

// Fecha ao clicar fora — apenas o click, SEM o keydown
document.getElementById('ag-modal-overlay').addEventListener('click', function(e) {
  if (e.target === this) closeAgModal();
});

// ESC — fecha em camadas (mais interno primeiro)
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;

  // 1ª prioridade: Analytics modal
  const agModal = document.getElementById('ag-modal-overlay');
  if (agModal?.classList.contains('open')) { closeAgModal(); return; }

  // 2ª prioridade: Ficha de Melhoria (usa display, não classList)
  const fichaPdf = document.getElementById('ficha-pdf-modal');
  if (fichaPdf && fichaPdf.style.display === 'flex') {
    fecharFichaPDF();
    return; // ← drilldown permanece aberto
  }

  // 3ª prioridade: demais modais
  const modais = [
    'drilldown-modal', 'login-modal', 'meta-mensal-modal',
    'retencao-modal', 'ranking-full-modal', 'logout-modal',
    'excluded-panel', 'clear-logs-modal', 'clear-upload-modal',
    'deletar-melhoria-modal', 'deletar-meta-centro-modal'
  ];
  modais.forEach(id => {
    const el = document.getElementById(id);
    if (el?.classList.contains('open')) el.classList.remove('open');
  });
});

function abrirModalAnosComMelhoria() {
  // ✅ Filtra ANOS com dados (ex: 2025, 2026)
  const anosComData = [...new Set(
    STATE.data.map(d => d.data?.getFullYear()).filter(Boolean)
  )].sort((a, b) => b - a); // ✅ Mais recente primeiro
  
  // ✅ Filtra TODAS melhorias desses anos
  const rows = STATE.data.filter(r => 
    anosComData.includes(r.data?.getFullYear())
  );
  
  // ✅ Drill-down com título dinâmico
  openDrilldown(
    `Melhorias por anos (${anosComData.join(', ')})`,
    `${rows.length} melhoria${rows.length !== 1 ? 's' : ''} nos anos ${anosComData.join(', ')}`,
    rows,
    'melhorias-anos'
  );
}

function totalAnosMelhorias() {
  const anosComData = [...new Set(
    STATE.data.map(d => d.data?.getFullYear()).filter(Boolean)
  )];
  return STATE.data.filter(r => anosComData.includes(r.data?.getFullYear())).length;
}

function handleUserCardClick() {
  if (isLogado()) openLogoutModal();
  else openModal('login-modal');
}

function openLogoutModal() {
  document.getElementById('logout-email').textContent = STATE.userEmail;
  document.getElementById('logout-modal').classList.add('open');
}

function closeLogoutModal() {
  document.getElementById('logout-modal').classList.remove('open');
}

async function confirmLogout() {
  closeLogoutModal();

  // ✅ Para o heartbeat e limpa flags de sessão
  stopHeartbeat();

  // Reseta estado da aplicação
  STATE.currentProfile = 'analista';
  STATE.userEmail = '';
  STATE.userName = '';
  STATE.userRole = '';
  STATE.profileReady = false;

  updateProfileUI();
  toast('Logout realizado', 'info');
  addLog('Logout', '');
  renderMetas();

  // Encerra sessão no Supabase
  await sb.auth.signOut();

  // ✅ Reseta botão de login para a próxima tentativa
  const btn = document.getElementById('btn-do-login');
  if (btn) {
    btn.disabled    = false;
    btn.textContent = 'Entrar';
  }

  // ✅ Limpa campos do formulário de login
  const emailInput = document.getElementById('gerencia-email');
  const pwdInput   = document.getElementById('gerencia-password');
  if (emailInput) emailInput.value = '';
  if (pwdInput)   pwdInput.value   = '';

  // ✅ Redireciona para o Dashboard se estiver em aba restrita
  const paginaAtual = document.querySelector('.page.active')?.id;
  if (paginaAtual === 'page-nova-melhoria') {
    navigateTo('dashboard');
  }

  // ✅ Abre modal de login para nova autenticação
  openModal('login-modal');
}

function renderChartTopColab(ranked) {
  if (STATE.charts['top-colab']) { STATE.charts['top-colab'].destroy(); delete STATE.charts['top-colab']; }
  const ctx = document.getElementById('chart-top-colab');
  if (!ctx) return;

  const top = ranked
    .filter(p => p.total > 0)
    .slice(0, 10);

  if (!top.length) return;

  const labels = top.map(p => p.autor.split(' ')[0]);
  const valores = top.map(p => p.total);
  const cores = top.map((_, i) => {
    if (i === 0) return 'rgba(255,215,0,0.85)';
    if (i === 1) return 'rgba(192,192,192,0.85)';
    if (i === 2) return 'rgba(205,127,50,0.85)';
    return `hsla(${210 + i * 10}, 70%, 55%, 0.8)`;
  });

  STATE.charts['top-colab'] = new Chart(ctx.getContext('2d'), {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        data: valores,
        backgroundColor: cores,
        borderRadius: 6,
        borderSkipped: false
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        datalabels: {
          anchor: 'end', align: 'end',
          color: '#94A3B8', font: { size: 9, weight: 700 },
          formatter: v => `${fmtNum(v)} pts`
        },
        tooltip: {
          callbacks: { title: items => top[items[0].dataIndex].autor, label: i => `${fmtNum(i.raw)} pontos` }
        }
      },
      scales: {
        x: {
          ticks: { color: '#94A3B8', font: { size: 9 } },
          grid: { color: 'rgba(148,163,184,0.1)' }
        },
        y: {
          ticks: { color: '#94A3B8', font: { size: 10 } },
          grid: { display: false }
        }
      }
    },
    plugins: [ChartDataLabels]
  });
}

// ════════════════════════════════════════════
// NOVA MELHORIA
// ════════════════════════════════════════════
const FOTO_PLACEHOLDER_HTML = `
  <div class="foto-placeholder foto-placeholder--camera-only" aria-label="Adicionar foto">
    <span class="foto-camera-icon">📷</span>
  </div>
`;

function getFotoEditHTML(id, tipo, titulo, previewId, hiddenId, inputId, imageValue = '') {
  const temImagemPersistida = !!imageValue;

  const onclickRemover = temImagemPersistida
    ? `event.stopPropagation(); excluirFotoMelhoria('${id}', '${tipo}')`
    : `event.stopPropagation(); removerFoto('${previewId}','${hiddenId}','${inputId}')`;

  const conteudo = imageValue
    ? `
      <img src="${imageValue}" alt="${titulo}" class="foto-preview-img">
      <button
        type="button"
        class="foto-remove-btn"
        onclick="${onclickRemover}"
      >×</button>
    `
    : `
      <div class="foto-placeholder foto-placeholder--grande">
        <span class="foto-camera-icon">📷</span>
      </div>
    `;

  return `
    <div class="foto-edit-card">
      <div class="foto-edit-header">${titulo}</div>
      <div id="${previewId}"
           class="foto-upload-zone foto-upload-zone--edit"
           onclick="document.getElementById('${inputId}').click()">
        ${conteudo}
      </div>
      <input
        type="file"
        id="${inputId}"
        accept="image/*"
        style="display:none"
        onchange="previewFotoEdicao(this,'${previewId}','${hiddenId}','${tipo}','${id}')"
      >
    </div>
  `;
}

function getFotoPlaceholderHTML(label) {
  return `
    <div class="foto-placeholder-wrap">
      <div class="foto-placeholder--camera-only">
        <div class="foto-placeholder">📷</div>
        <div class="foto-label">CLIQUE PARA ADICIONAR FOTO DO ${label}</div>
      </div>
    </div>
  `;
}

function setFotoPlaceholder(previewId) {
  const previewEl = document.getElementById(previewId);
  if (previewEl) {
    previewEl.innerHTML = FOTO_PLACEHOLDER_HTML;
  }
}

function initFormNovaMelhoria() {
  const centros = [...new Set(STATE.data.map(d => d.centro).filter(Boolean))].sort();
  const classesSec = [...new Set(STATE.data.map(d => d.classeSecundaria).filter(Boolean))].sort();

  const sel = (id, items, placeholder) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML =
      `<option value="">${placeholder}</option>` +
      items.map(c => `<option value="${c}">${c}</option>`).join('');
  };

  sel('nm-centro', centros, 'Selecione...');
  sel('nm-classe-sec', classesSec, 'Selecione...');

  const nmData = document.getElementById('nm-data');
  if (nmData && !nmData.value) {
    nmData.value = new Date().toISOString().split('T')[0];
  }

  setFotoPlaceholder('preview-antes');
  setFotoPlaceholder('preview-depois');
}

function limparFormNovaMelhoria() {
  [
    'nm-titulo',
    'nm-setor',
    'nm-autor',
    'nm-link',
    'nm-economia',
    'nm-pontos',
    'nm-desc-antes',
    'nm-desc-depois',
    'foto-antes-data',
    'foto-depois-data'
  ].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });

  document.getElementById('nm-status').value = 'Aguardando aprovação';
  document.getElementById('nm-analise').value = 'Não';
  document.getElementById('nm-data').value = new Date().toISOString().split('T')[0];

  const nmCentroEl = document.getElementById('nm-centro');
  if (nmCentroEl) {
    nmCentroEl.value = '';
  }

  populateFilters();

  const previewAntes = document.getElementById('preview-antes');
  const previewDepois = document.getElementById('preview-depois');

  if (previewAntes) previewAntes.innerHTML = getFotoPlaceholderHTML('ANTES');
  if (previewDepois) previewDepois.innerHTML = getFotoPlaceholderHTML('DEPOIS');

  const inputAntes = document.getElementById('input-foto-antes');
  const inputDepois = document.getElementById('input-foto-depois');

  if (inputAntes) inputAntes.value = '';
  if (inputDepois) inputDepois.value = '';
}

function previewFotoEdicao(input, previewId, hiddenId, tipo, id) {
  const file = input.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (e) => {
    const base64 = e.target.result;
    document.getElementById(hiddenId).value = base64;

    document.getElementById(previewId).innerHTML = `
      <img src="${base64}" alt="Preview da foto" class="foto-preview-img">
      <button
        type="button"
        class="foto-remove-btn"
        onclick="event.stopPropagation(); removerFoto('${previewId}','${hiddenId}','${input.id}')"
      >×</button>
    `;
  };
  reader.readAsDataURL(file);
}

function previewFoto(input, previewId, hiddenId) {
  const file = input?.files?.[0];
  if (!file) return;

  const previewEl = document.getElementById(previewId);
  const hiddenEl = document.getElementById(hiddenId);

  if (!previewEl || !hiddenEl) {
    console.error('[previewFoto] Elemento de preview/hidden não encontrado.', {
      previewId,
      hiddenId,
      previewExiste: !!previewEl,
      hiddenExiste: !!hiddenEl
    });
    toast('Os campos de foto da tela não foram encontrados. Verifique os IDs do HTML.', 'error');
    if (input) input.value = '';
    return;
  }

  if (!file.type.startsWith('image/')) {
    toast('Selecione um arquivo de imagem válido.', 'warning');
    input.value = '';
    return;
  }

  if (file.size > 8 * 1024 * 1024) {
    toast('A imagem deve ter no máximo 8MB.', 'warning');
    input.value = '';
    return;
  }

  const reader = new FileReader();

  reader.onload = e => {
    const base64 = e.target?.result;
    if (!base64 || typeof base64 !== 'string') {
      toast('Não foi possível ler a imagem selecionada.', 'error');
      input.value = '';
      return;
    }

    hiddenEl.value = base64;

    previewEl.innerHTML = `
      <div style="position:relative;width:100%;height:100%;min-height:74px;">
        <img
          src="${base64}"
          alt="Preview da foto"
          style="position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;border-radius:8px;"
        >
        <button
          type="button"
          onclick="event.preventDefault();event.stopPropagation();removerFoto('${previewId}','${hiddenId}','${input?.id || ''}')"
          style="position:absolute;top:6px;right:6px;width:26px;height:26px;border-radius:50%;border:none;background:rgba(0,0,0,.72);color:#fff;cursor:pointer;font-size:16px;font-weight:700;line-height:1;z-index:2;"
          aria-label="Remover foto"
          title="Remover foto"
        >×</button>
      </div>
    `;
  };

  reader.onerror = () => {
    toast('Erro ao processar a imagem.', 'error');
    input.value = '';
  };

  reader.readAsDataURL(file);
}

function removerFoto(previewId, hiddenId, inputId) {
  const tipo = previewId.includes('antes') ? 'ANTES' : 'DEPOIS';
  document.getElementById(previewId).innerHTML = getFotoPlaceholderHTML(tipo);
  document.getElementById(hiddenId).value = '';
  document.getElementById(inputId).value = '';
}

function resetPreviewFotoEdicao(tipo) {
  const isAntes = tipo === 'antes';

  const previewId = isAntes ? 'ei-preview-antes' : 'ei-preview-depois';
  const hiddenId  = isAntes ? 'ei-foto-antes-data' : 'ei-foto-depois-data';
  const inputId   = isAntes ? 'ei-input-foto-antes' : 'ei-input-foto-depois';
  const label     = isAntes ? 'ANTES' : 'DEPOIS';

  const preview = document.getElementById(previewId);
  const hidden  = document.getElementById(hiddenId);
  const input   = document.getElementById(inputId);

  if (preview) {
    preview.innerHTML = getFotoPlaceholderHTML(label);
  }
  if (hidden) hidden.value = '';
  if (input) input.value = '';
}

async function excluirFotoMelhoria(id, tipo) {
  const item = STATE.data.find(d => String(d.id) === String(id));
  if (!item) {
    toast('Melhoria não encontrada.', 'error');
    return;
  }

  const campoUrl = tipo === 'antes' ? 'fotoAntesUrl' : 'fotoDepoisUrl';
  const colunaDb = tipo === 'antes' ? 'foto_anter_url' : 'foto_depois_url';

  try {
    if (STATE.supabaseOk) {
      const { error } = await sb
        .from('melhorias')
        .update({ [colunaDb]: null })
        .eq('id', id);

      if (error) throw error;
    }

    item[campoUrl] = null;

    const previewId = tipo === 'antes' ? 'ei-preview-antes' : 'ei-preview-depois';
    const hiddenId = tipo === 'antes' ? 'ei-foto-antes-data' : 'ei-foto-depois-data';
    const inputId = tipo === 'antes' ? 'ei-input-foto-antes' : 'ei-input-foto-depois';
    const label = tipo === 'antes' ? 'ANTES' : 'DEPOIS';

    const previewEl = document.getElementById(previewId);
    const hiddenEl = document.getElementById(hiddenId);
    const inputEl = document.getElementById(inputId);

    if (previewEl) {
      previewEl.innerHTML = `
        <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;width:100%;min-height:74px;padding:8px 6px;text-align:center;">
          <div class="foto-placeholder" style="font-size:42px;line-height:1;margin:0 0 6px 0;">📷</div>
          <div class="foto-label" style="font-size:10px;color:var(--text2);font-weight:600;line-height:1.25;">
            CLIQUE PARA ADICIONAR FOTO DO ${label}
          </div>
        </div>
      `;
    }

    if (hiddenEl) hiddenEl.value = '';
    if (inputEl) inputEl.value = '';

    saveAppCache?.();

    toast(`Foto ${label} excluída!`, 'success');
  } catch (err) {
    toast(`Erro ao excluir foto: ${err.message}`, 'error');
  }
}

function sanitizeFileName(value = '') {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9-_]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase()
    .slice(0, 80);
}

async function uploadFotoSupabase(base64, nomeArquivo) {
  // Fotos salvas como base64 direto no banco — sem usar Supabase Storage
  // Evita o limite de 50MB do plano gratuito.
  if (!base64 || typeof base64 !== 'string' || !base64.startsWith('data:image/')) {
    console.warn('[UploadFoto] Base64 inválido ou vazio.');
    return null;
  }

  try {
    const res = await fetch(base64);
    const blob = await res.blob();

    if (!blob || !blob.size) throw new Error('Blob da imagem veio vazio.');
    if (!blob.type || !blob.type.startsWith('image/')) throw new Error(`Tipo inválido: ${blob.type || 'desconhecido'}`);
    if (blob.size > 8 * 1024 * 1024) throw new Error('Imagem maior que 8MB.');

    // Retorna a base64 diretamente — salva na coluna do banco
    return base64;
  } catch (e) {
    console.error('[UploadFoto] Falhou:', e);
    return null;
  }
}

async function salvarNovaMelhoria() {
  const obrigatorios = {
    'nm-data': 'Data',
    'nm-centro': 'Centro Fabril',
    'nm-setor': 'Setor',
    'nm-titulo': 'Título',
    'nm-autor': 'Autor',
    'nm-classe': 'Classe Primária',
    'nm-status': 'Status',
    'nm-eficacia': 'Status de Eficácia',
    'nm-desc-antes': 'Descrição ANTES',
    'nm-desc-depois': 'Descrição DEPOIS'
  };

  for (const [id, label] of Object.entries(obrigatorios)) {
    const el = document.getElementById(id);
    if (!el || !String(el.value).trim()) {
      toast(`Campo obrigatório: ${label}`, 'warning');
      el?.focus();
      return;
    }
  }

  const fotoAntesNovaBase64 = document.getElementById('foto-antes-data')?.value?.trim();
  const fotoDepoisNovaBase64 = document.getElementById('foto-depois-data')?.value?.trim();

  if (!fotoAntesNovaBase64) {
    toast('Campo obrigatório: Foto ANTES', 'warning');
    document.getElementById('zona-foto-antes')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }

  if (!fotoDepoisNovaBase64) {
    toast('Campo obrigatório: Foto DEPOIS', 'warning');
    document.getElementById('zona-foto-depois')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }

  const centroVal = document.getElementById('nm-centro').value;
  const dataRaw = document.getElementById('nm-data').value;
  const anoVal = dataRaw ? Number(dataRaw.split('-')[0]) : new Date().getFullYear();
  const centroEl = document.getElementById('nm-centro');
  const centroSelecionado = centroEl?.value?.trim();

if (!centroSelecionado) {
  toast('Campo obrigatório: Centro Fabril', 'warning');
  centroEl?.focus();
  return;
}

  const nrVal = (() => {
    const melhoriasDoCentroEAno = STATE.data.filter(d =>
      d.centro === centroVal &&
      d.data instanceof Date &&
      d.data.getFullYear() === anoVal &&
      Number.isFinite(parseInt(d.nr))
    );

    const nrs = melhoriasDoCentroEAno
      .map(d => parseInt(d.nr, 10))
      .filter(n => Number.isFinite(n) && n > 0);

    return String(nrs.length ? Math.max(...nrs) + 1 : 1);
  })();

  const btn = document.getElementById('btn-salvar-nm');
  btn.disabled = true;
  btn.textContent = 'Salvando...';

  try {
    const tituloSlug = sanitizeFileName(
      document.getElementById('nm-titulo').value.trim().slice(0, 30)
    );

    const uploadComTimeout = (base64, nome) => {
      if (!base64) return Promise.resolve(null);

      return Promise.race([
        uploadFotoSupabase(base64, nome),
        new Promise((_, rej) =>
          setTimeout(() => rej(new Error('Timeout no upload da foto')), 15000)
        )
      ]).catch(err => {
        console.warn('[NovaMelhoria] Upload foto ignorado:', err.message);
        return null;
      });
    };

    const fotoAntesUploadUrl = await uploadComTimeout(
      fotoAntesNovaBase64,
      `antes-${tituloSlug}`
    );

    const fotoDepoisUploadUrl = await uploadComTimeout(
      fotoDepoisNovaBase64,
      `depois-${tituloSlug}`
    );

    if (!fotoAntesUploadUrl) {
      throw new Error('Falha no upload da Foto ANTES.');
    }

    if (!fotoDepoisUploadUrl) {
      throw new Error('Falha no upload da Foto DEPOIS.');
    }

    let verifEficaciaIso = null;
    if (dataRaw) {
      const [yyyy, mm, dd] = dataRaw.split('-').map(Number);
      const base = new Date(yyyy, mm - 1, dd);
      base.setDate(base.getDate() + 90);
      verifEficaciaIso = base.toISOString().split('T')[0];
    }

    const payload = {
      centro_fabril: centroVal,
      nr: parseInt(nrVal, 10),
      ano: anoVal,
      data_melhoria: dataRaw || null,
      titulo: document.getElementById('nm-titulo').value.trim(),
      setor: document.getElementById('nm-setor').value.trim(),
      autor: document.getElementById('nm-autor').value.trim().toUpperCase(),
      matricula: '',
      classe_primaria: document.getElementById('nm-classe').value,
      classe_secundaria: document.getElementById('nm-classe-sec').value || null,
      status_melhoria: document.getElementById('nm-status').value,
      status_eficacia: document.getElementById('nm-eficacia').value,
      economia_ano: parseFloat(document.getElementById('nm-economia').value) || 0,
      analise_financeira: document.getElementById('nm-analise').value,
      pontos_gerados: parseInt(document.getElementById('nm-pontos').value, 10) || 0,
      link_arquivo: document.getElementById('nm-link').value.trim() || null,
      descricao_antes: document.getElementById('nm-desc-antes').value.trim(),
      descricao_depois: document.getElementById('nm-desc-depois').value.trim(),
      foto_antes_url: fotoAntesUploadUrl,
      foto_depois_url: fotoDepoisUploadUrl,
      verif_eficacia: verifEficaciaIso,
      lancado_por: (STATE.userName || '').trim(),
    };

    const { data, error } = await Promise.race([
      sb
        .from('melhorias')
        .upsert(payload, { onConflict: 'centro_fabril,nr,ano' })
        .select(),
      new Promise((_, rej) =>
        setTimeout(() => rej(new Error('Timeout: servidor demorou mais de 20s')), 20000)
      )
    ]);

    if (error) throw error;

    const row = data?.[0];
    if (!row) throw new Error('Nenhum registro foi retornado pelo Supabase.');

    const dataMelhoriaDate = dataRaw
      ? new Date(`${dataRaw}T00:00:00`)
      : (row.data_melhoria ? new Date(`${row.data_melhoria}T00:00:00`) : null);

    const verifEficaciaDate = row.verif_eficacia
      ? new Date(`${row.verif_eficacia}T00:00:00`)
      : (verifEficaciaIso ? new Date(`${verifEficaciaIso}T00:00:00`) : null);

    STATE.data.unshift({
      id: row.id,
      centro: row.centro_fabril,
      data: dataMelhoriaDate,
      nr: row.nr,
      titulo: row.titulo,
      setor: row.setor,
      autor: row.autor,
      matricula: row.matricula,
      classePrimaria: row.classe_primaria,
      classeSecundaria: row.classe_secundaria,
      analiseFinanceira: row.analise_financeira,
      economia: row.economia_ano ?? 0,
      pontos: row.pontos_gerados ?? 0,
      status: row.status_melhoria,
      motivoStatus: row.motivo_status || STATUS_MOTIVOS_PADRAO[row.status_melhoria] || '',
      verifEficacia: verifEficaciaDate,
      statusEficacia: row.status_eficacia,
      link: row.link_arquivo,
      descricaoAntes: row.descricao_antes,
      descricaoDepois: row.descricao_depois,
      fotoAntesUrl: row.foto_antes_url ?? fotoAntesUploadUrl,
      fotoDepoisUrl: row.foto_depois_url ?? fotoDepoisUploadUrl,
      lancadoPor: row.lancado_por || STATE.userEmail || ''
    });

    invalidatePages('dashboard', 'melhorias', 'analytics', 'centros', 'ranking');
    populateFilters();
    renderDashboard();
    refreshCharts?.();
    atualizarBadgePendentes();
    addLog('Nova melhoria criada', row.titulo);

    mostrarSucessoNovaMelhoria(row);
    limparFormNovaMelhoria();
  } catch (err) {
    console.error('[NovaMelhoria] ERRO:', err);
    addLog('Erro ao salvar melhoria', err.message);

    const isDuplicateNr =
      err.message?.includes('uq_melhorias_centro_fabril_nr') ||
      err.message?.includes('duplicate key') ||
      err.message?.includes('unique constraint');

    if (isDuplicateNr) {
      mostrarErroDuplicadoNr(nrVal, centroVal);
    } else {
      mostrarErroBanner(err.message);
    }
  } finally {
    btn.disabled = false;
    btn.textContent = 'Salvar Melhoria';
  }
}

// ── Injeta keyframe compartilhado entre todos os banners ──────────────────────
function garantirBannerStyle() {
  if (document.getElementById('nm-banner-style')) return;
  const style = document.createElement('style');
  style.id = 'nm-banner-style';
  style.textContent = `
    @keyframes nmBannerIn {
      from { opacity:0; transform: translateX(-50%) translateY(40px) scale(0.9); }
      to   { opacity:1; transform: translateX(-50%) translateY(0)   scale(1);   }
    }
  `;
  document.head.appendChild(style);
}

function mostrarSucessoNovaMelhoria(row) {
  garantirBannerStyle();
  document.getElementById('nm-success-banner')?.remove();

  const banner = document.createElement('div');
  banner.id = 'nm-success-banner';
  banner.style.cssText = `
    position:fixed; bottom:28px; left:50%; transform:translateX(-50%);
    z-index:9999; background:linear-gradient(135deg,#059669,#10b981);
    color:#fff; padding:18px 28px; border-radius:16px;
    box-shadow:0 8px 32px rgba(16,185,129,0.45);
    font-family:Inter,sans-serif; font-size:14px; font-weight:600;
    text-align:center; max-width:90vw; cursor:pointer;
    animation:nmBannerIn 0.35s cubic-bezier(0.34,1.56,0.64,1) both;
  `;
  banner.innerHTML = `
    <div style="font-size:30px;margin-bottom:6px;">✅</div>
    <div>Melhoria criada com sucesso!</div>
    <div style="font-size:12px;font-weight:400;margin-top:5px;opacity:0.9;">
      ${(row.titulo || '').slice(0, 50)}${row.nr ? ` · NR ${row.nr}` : ''}
    </div>
    <div style="font-size:11px;margin-top:8px;opacity:0.7;">Toque para fechar</div>
  `;
  banner.addEventListener('click', () => banner.remove());
  document.body.appendChild(banner);
  setTimeout(() => banner?.remove(), 5000);
}

function mostrarErroDuplicadoNr(nr, centro) {
  garantirBannerStyle();
  document.getElementById('nm-error-banner')?.remove();

  const centroShort = (centro || '').split(' - ').pop() || centro;

  const banner = document.createElement('div');
  banner.id = 'nm-error-banner';
  banner.style.cssText = `
    position:fixed; bottom:28px; left:50%; transform:translateX(-50%);
    z-index:9999; background:linear-gradient(135deg,#dc2626,#ef4444);
    color:#fff; padding:18px 28px; border-radius:16px;
    box-shadow:0 8px 32px rgba(239,68,68,0.45);
    font-family:Inter,sans-serif; font-size:14px; font-weight:600;
    text-align:center; max-width:90vw; cursor:pointer;
    animation:nmBannerIn 0.35s cubic-bezier(0.34,1.56,0.64,1) both;
  `;
  banner.innerHTML = `
    <div style="font-size:30px;margin-bottom:6px;">⚠️</div>
    <div>NR ${nr} já existe neste centro!</div>
    <div style="font-size:12px;font-weight:400;margin-top:5px;opacity:0.9;">
      ${centroShort} já possui uma melhoria com esta identificação.
    </div>
    <div style="font-size:12px;font-weight:600;margin-top:8px;">
      Escolha um número diferente e tente novamente.
    </div>
    <div style="font-size:11px;margin-top:8px;opacity:0.7;">Toque para fechar</div>
  `;
  banner.addEventListener('click', () => {
    banner.remove();
    document.getElementById('nm-nr')?.focus();
  });
  document.body.appendChild(banner);
  setTimeout(() => banner?.remove(), 7000);

  // Destaca campo NR em vermelho
  const nrInput = document.getElementById('nm-nr');
  if (nrInput) {
    nrInput.focus();
    nrInput.select();
    nrInput.style.outline = '2px solid #ef4444';
    nrInput.style.boxShadow = '0 0 0 3px rgba(239,68,68,0.25)';
    setTimeout(() => { nrInput.style.outline = ''; nrInput.style.boxShadow = ''; }, 4000);
  }
}

function mostrarErroBanner(mensagem) {
  garantirBannerStyle();
  document.getElementById('nm-error-banner')?.remove();

  const banner = document.createElement('div');
  banner.id = 'nm-error-banner';
  banner.style.cssText = `
    position:fixed; bottom:28px; left:50%; transform:translateX(-50%);
    z-index:9999; background:linear-gradient(135deg,#b45309,#d97706);
    color:#fff; padding:18px 28px; border-radius:16px;
    box-shadow:0 8px 32px rgba(217,119,6,0.45);
    font-family:Inter,sans-serif; font-size:14px; font-weight:600;
    text-align:center; max-width:90vw; cursor:pointer;
    animation:nmBannerIn 0.35s cubic-bezier(0.34,1.56,0.64,1) both;
  `;
  banner.innerHTML = `
    <div style="font-size:30px;margin-bottom:6px;">❌</div>
    <div>Erro ao salvar a melhoria</div>
    <div style="font-size:11px;font-weight:400;margin-top:6px;opacity:0.9;
      max-width:280px;line-height:1.5;word-break:break-word;">
      ${mensagem}
    </div>
    <div style="font-size:11px;margin-top:10px;opacity:0.7;">Toque para fechar</div>
  `;
  banner.addEventListener('click', () => banner.remove());
  document.body.appendChild(banner);
  setTimeout(() => banner?.remove(), 8000);
}

// ════════════════════════════════════════════
//  BADGE + BANNER DE PENDENTES
// ════════════════════════════════════════════

function atualizarBadgePendentes() {
  const pendentes = STATE.data.filter(d =>
    d.status === 'Aguardando aprovação' || d.status === 'Aguardando Aprovação'
  ).length;

  const badge = document.getElementById('badge-pendentes');
  const banner = document.getElementById('pendentes-banner');
  const bannerText = document.getElementById('pendentes-banner-text');

  if (badge) {
    badge.textContent = pendentes;
    badge.style.display = pendentes > 0 ? '' : 'none';
  }
  if (banner && bannerText) {
    if (pendentes > 0) {
      bannerText.textContent =
        `${pendentes} melhoria${pendentes>1?'s':''} aguardando aprovação`;
      banner.style.display = '';
    } else {
      banner.style.display = 'none';
    }
  }
}

// ════════════════════════════════════════════
//  EDIÇÃO INLINE DE STATUS na tabela Melhorias
// ════════════════════════════════════════════

async function saveInlineEdit(select) {
  const ALLOWED_FIELDS = ['status'];
  const id     = select.dataset.id;
  const field  = select.dataset.field;
  const newVal = select.value;

  if (!ALLOWED_FIELDS.includes(field)) {
    toast('Campo inválido.', 'error');
    return;
  }

  // Aplica motivo padrão do novo status automaticamente
  const item = STATE.data.find(d => String(d.id) === String(id));
  const motivoFinal = STATUS_MOTIVOS_PADRAO[newVal] || item?.motivoStatus || '';

  const colMap = { 'status': 'status_melhoria' };

  try {
    const { error } = await sb.from('melhorias')
      .update({
        [colMap[field]]: newVal,
        motivo_status: motivoFinal
      })
      .eq('id', id);

    if (error) throw error;

    if (item) {
      item.status       = newVal;
      item.motivoStatus = motivoFinal; // ← atualiza com padrão do novo status
    }

    atualizarBadgePendentes();
    renderDashboard();
    refreshCharts();
    addLog(`Status alterado → ${newVal} | Motivo: ${motivoFinal}`, `ID ${id}`);
    invalidatePages('dashboard', 'melhorias', 'analytics', 'centros');
    toast(`Status: ${newVal}`, 'success');

  } catch(err) {
    toast(`Erro: ${err.message}`, 'error');
  }
}

// ════════════════════════════════════════════
//  GERAR FICHA PDF
// ════════════════════════════════════════════
function gerarFichaPDF(id) {
  const d = STATE.data.find(x => String(x.id) === String(id));
  if (!d) { toast('Melhoria não encontrada.', 'error'); return; }

  const statusCor = {
    'APROVADO': '#16a34a',
    'Em Implantação': '#d97706',
    'Aguardando aprovação': '#dc2626',
    'REPROVADO': '#7f1d1d',
  };
  const cor = statusCor[d.status] || '#1a3a6b';

  const fotoAntesHtml = d.fotoAntesUrl
    ? `<img src="${d.fotoAntesUrl}" class="ficha-ad-foto" alt="Foto Antes">`
    : `<div class="ficha-ad-foto-placeholder">📷</div>`;

  const fotoDepoisHtml = d.fotoDepoisUrl
    ? `<img src="${d.fotoDepoisUrl}" class="ficha-ad-foto" alt="Foto Depois">`
    : `<div class="ficha-ad-foto-placeholder">📷</div>`;

  const dataFmt = d.data instanceof Date
    ? d.data.toLocaleDateString('pt-BR')
    : (d.data || '—');

  const dataVerif = d.verifEficacia instanceof Date
    ? d.verifEficacia.toLocaleDateString('pt-BR')
    : (
        d.data instanceof Date
          ? new Date(d.data.getTime() + 90 * 24 * 60 * 60 * 1000).toLocaleDateString('pt-BR')
          : '—'
      );

  const descAntes = (
    d.descricaoAntes ||
    d.descricaoantes ||
    d.descricao_antes ||
    ''
  ).trim() || 'Sem descrição registrada.';

  const descDepois = (
    d.descricaoDepois ||
    d.descricaodepois ||
    d.descricao_depois ||
    ''
  ).trim() || 'Sem descrição registrada.';

  const blocoEconomia = `
    <div class="ficha-economia-section">
      <div class="ficha-economia-title">💰 Análise Financeira / Resultado</div>
      <div class="ficha-eco-grid">
        <div class="ficha-field">
          <div class="ficha-field-label">Total Economia / Ano</div>
          <div class="ficha-field-value" style="color:${d.economia > 0 ? '#16a34a' : '#9aabbf'};font-size:${d.economia > 0 ? '16px' : '13px'};font-weight:900;">
            ${d.economia > 0 ? 'R$ ' + Number(d.economia).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '—'}
          </div>
        </div>
        <div class="ficha-field">
          <div class="ficha-field-label">Análise Financeira?</div>
          <div class="ficha-field-value">${d.analise_financeira || d.analiseFinanceira || 'Não'}</div>
        </div>
        <div class="ficha-field">
          <div class="ficha-field-label">Pontos Gerados</div>
          <div class="ficha-field-value" style="color:#d97706;font-weight:900;">${d.pontos || '—'}</div>
        </div>
      </div>
    </div>`;

  const html = `
    <!-- CABEÇALHO -->
    <div class="ficha-header-bar">
      <div>
        <div class="ficha-title-main">Ficha de Melhoria</div>
        <div class="ficha-header-sub">Programa de Melhorias Contínuas — Facchini</div>
      </div>
      <div class="ficha-status-badge" style="background:${cor};border-color:${cor};">
        ${d.status || 'S/STATUS'}
      </div>
    </div>

    <!-- IDENTIFICAÇÃO -->
    <div class="ficha-dados">
      <div class="ficha-section-label">Identificação</div>
      <div class="ficha-row">
        <div class="ficha-field" style="max-width:65px;">
          <div class="ficha-field-label">Nº</div>
          <div class="ficha-field-value">${d.nr || '—'}</div>
        </div>
        <div class="ficha-field" style="max-width:110px;">
          <div class="ficha-field-label">Data</div>
          <div class="ficha-field-value">${dataFmt}</div>
        </div>
        <div class="ficha-field ficha-col-2">
          <div class="ficha-field-label">Centro Fabril</div>
          <div class="ficha-field-value">${d.centro || '—'}</div>
        </div>
        <div class="ficha-field">
          <div class="ficha-field-label">Setor</div>
          <div class="ficha-field-value">${d.setor || '—'}</div>
        </div>
      </div>
      <div class="ficha-row">
        <div class="ficha-field ficha-col-3">
          <div class="ficha-field-label">Título</div>
          <div class="ficha-field-value titulo-val">${d.titulo || '—'}</div>
        </div>
      </div>
    </div>

    <!-- AUTOR E CLASSIFICAÇÃO -->
    <div class="ficha-dados" style="border-top:1px solid #e8edf3;">
      <div class="ficha-section-label">Autor & Classificação</div>
      <div class="ficha-row">
        <div class="ficha-field ficha-col-2">
          <div class="ficha-field-label">Autores</div>
          <div class="ficha-field-value">${escapeHtml(d.autor || '—')}</div>
        </div>

        <div class="ficha-field">
          <div class="ficha-field-label">Lançado por</div>
          <div class="ficha-field-value">${escapeHtml(d.lancadoPor || '—')}</div>
        </div>
      </div>
      <div class="ficha-row">
        <div class="ficha-field">
          <div class="ficha-field-label">Classe Primária</div>
          <div class="ficha-field-value">${d.classe_primaria || d.classePrimaria || '—'}</div>
        </div>
        <div class="ficha-field">
          <div class="ficha-field-label">Classe Secundária</div>
          <div class="ficha-field-value">${d.classe_secundaria || d.classeSecundaria || '—'}</div>
        </div>
        <div class="ficha-field">
          <div class="ficha-field-label">Status Eficácia</div>
          <div class="ficha-field-value">${d.status_eficacia || d.statusEficacia || '—'}</div>
        </div>
        <div class="ficha-field">
          <div class="ficha-field-label">Verificação eficácia</div>
          <div class="ficha-field-value">${dataVerif}</div>
        </div>
        <div class="ficha-field">
          <div class="ficha-field-label">Situação Prazo</div>
          <div class="ficha-field-value">${d.situacao || 'No prazo'}</div>
        </div>
      </div>
      <div class="ficha-row">
        <div class="ficha-field ficha-col-3">
          <div class="ficha-field-label">Motivo do Status</div>
          <div class="ficha-field-value" style="font-style:italic;color:#555;">
            ${d.motivoStatus || STATUS_MOTIVOS_PADRAO[d.status] || '—'}
          </div>
        </div>
      </div>
    </div>

    <!-- ANTES / DEPOIS — DESTAQUE PRINCIPAL -->
    <div class="ficha-antes-depois">
      <div class="ficha-ad-box">
        <div class="ficha-ad-header">◀ Situação ANTES</div>
        ${fotoAntesHtml}
        <div class="ficha-ad-body">
          <div class="ficha-ad-label">Descrição do problema / situação anterior</div>
          <div class="ficha-ad-desc">
            ${descAntes === 'Sem descrição registrada.'
              ? '<span style="color:#8b97a6;font-style:italic;">Sem descrição registrada.</span>'
              : descAntes}
          </div>
        </div>
      </div>
      <div class="ficha-ad-box">
        <div class="ficha-ad-header depois">Situação DEPOIS ▶</div>
        ${fotoDepoisHtml}
        <div class="ficha-ad-body">
          <div class="ficha-ad-label">Descrição da solução implementada</div>
          <div class="ficha-ad-desc">
            ${descDepois === 'Sem descrição registrada.'
              ? '<span style="color:#8b97a6;font-style:italic;">Sem descrição registrada.</span>'
              : descDepois}
          </div>
        </div>
      </div>
    </div>

    <!-- ECONOMIA -->
    ${blocoEconomia}

    <!-- RODAPÉ -->
    <div class="ficha-footer-bar">
      <div class="ficha-footer-info">Programa de Melhorias Contínuas — Facchini Group</div>
      <div class="ficha-footer-info">
        Gerado em ${new Date().toLocaleDateString('pt-BR')} às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
      </div>
    </div>
  `;

  STATE._ultimaFicha = { nr: d.nr, centro: d.centro, titulo: d.titulo };
  document.getElementById('ficha-pdf-content').innerHTML = html;
  document.getElementById('ficha-pdf-modal').style.display = 'flex';
  document.body.style.overflow = 'hidden';
  addLog('Ficha PDF gerada', d.titulo);
}

function fecharFichaPDF() {
  document.getElementById('ficha-pdf-modal').style.display = 'none';
  document.body.style.overflow = '';
}

function imprimirFicha() {
  const d = STATE.data.find(x => document.getElementById('ficha-pdf-content').innerHTML.includes(x.titulo));
  const conteudo = document.getElementById('ficha-pdf-content').innerHTML;

  // Nome dinâmico do arquivo
  const fichaEl = document.getElementById('ficha-pdf-content');
  const nrEl    = fichaEl.querySelector('.ficha-field-value[data-field="nr"]');
  // Busca os dados direto do STATE pela última ficha gerada
  const titulo  = STATE._ultimaFicha?.titulo  || 'Melhoria';
  const nr      = STATE._ultimaFicha?.nr      || '';
  const centro  = STATE._ultimaFicha?.centro  || '';
  const nomeArq = [nr, centro, titulo].filter(Boolean).join(' - ').replace(/[<>:"/\\|?*]/g, '');

  const janela = window.open('', '_blank', 'width=1000,height=800');

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <title>${nomeArq}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: #fff;
      font-family: Arial, sans-serif;
      font-size: 12px;
      padding: 0;
      color: #111;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    @page {
      size: A4;
      margin: 6mm 6mm 6mm 6mm;
    }

    .ficha-wrapper {
      width: 100%;
      background: #fff;
      overflow: hidden;
    }
    .ficha-no-print { display: none !important; }

    /* CABEÇALHO */
    .ficha-header-bar {
      background: linear-gradient(135deg, #1a3a6b 0%, #0f2548 100%);
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 14px 20px;
    }
    .ficha-header-bar .ficha-title-main {
      font-size: 18px; font-weight: 900; letter-spacing: 1.5px; text-transform: uppercase;
    }
    .ficha-header-bar .ficha-header-sub {
      font-size: 10px; opacity: 0.7; margin-top: 3px; letter-spacing: 0.5px;
    }
    .ficha-status-badge {
      font-size: 11px; font-weight: 800;
      padding: 7px 18px; border-radius: 20px;
      background: rgba(255,255,255,0.15);
      border: 1px solid rgba(255,255,255,0.35);
      letter-spacing: 1px; text-transform: uppercase;
      white-space: nowrap;
    }

    /* SEÇÕES */
    .ficha-section-title {
      background: #eef2f8;
      border-left: 4px solid #1a3a6b;
      padding: 7px 16px;
      font-size: 10px; font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 1px;
      color: #1a3a6b;
    }
    .ficha-section {
      padding: 12px 20px;
      border-bottom: 1px solid #e8edf3;
    }
    .ficha-row { display: flex; gap: 12px; margin-bottom: 10px; flex-wrap: wrap; }
    .ficha-field { display: flex; flex-direction: column; flex: 1; min-width: 0; }
    .ficha-field-label {
      font-size: 9px; font-weight: 800; text-transform: uppercase;
      letter-spacing: 0.8px; color: #7a8ba0; margin-bottom: 3px;
    }
    .ficha-field-value {
      font-size: 13px; font-weight: 600; color: #1a2940;
      border-bottom: 1px solid #dde3ec;
      padding-bottom: 5px; min-height: 22px;
      word-break: break-word; line-height: 1.5;
    }
    .ficha-col-2 { flex: 2; }
    .ficha-col-3 { flex: 3; }

    /* ANTES / DEPOIS */
    .ficha-antes-depois {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0;
      border-bottom: 1px solid #e8edf3;
    }
    .ficha-ad-box {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .ficha-ad-box:first-child {
      border-right: 1px solid #e8edf3;
    }
    .ficha-ad-header {
      background: #c0392b; color: #fff;
      font-size: 11px; font-weight: 900;
      letter-spacing: 1.5px; padding: 9px 14px;
      text-align: center; text-transform: uppercase;
    }
    .ficha-ad-header.depois { background: #16a34a; }

    .ficha-ad-foto {
      width: 100%; height: 360px;
      object-fit: cover; display: block;
      background: #f0f4f8;
    }
    .ficha-ad-foto-placeholder {
      width: 100%; height: 360px;
      background: #f0f4f8;
      display: flex; align-items: center;
      justify-content: center;
      font-size: 56px; color: #c0c8d4;
    }

    .ficha-ad-body {
      padding: 14px 16px;
      flex: 1;
      background: #fafbfd;
      min-width: 0;
    }
    .ficha-ad-label {
      font-size: 9px; font-weight: 800;
      text-transform: uppercase; letter-spacing: 0.8px;
      color: #7a8ba0; margin-bottom: 6px;
    }
    .ficha-ad-desc {
      font-size: 13px;
      line-height: 1.9;
      color: #2c3e50;
      min-height: 90px;
      white-space: normal;
      word-break: break-word;
      overflow-wrap: anywhere;
    }

    /* ECONOMIA */
    .ficha-economia-section {
      padding: 14px 20px;
      border-bottom: 1px solid #e8edf3;
      background: #f6fdf8;
    }
    .ficha-economia-title {
      font-size: 11px; font-weight: 900;
      text-transform: uppercase; letter-spacing: 1px;
      color: #16a34a; margin-bottom: 10px;
      display: flex; align-items: center; gap: 6px;
    }
    .ficha-eco-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 14px;
      margin-top: 8px;
    }
    .ficha-eco-item {
      background: #fff;
      border: 1px solid #d1fae5;
      border-radius: 6px;
      padding: 10px 14px;
    }
    .ficha-eco-label {
      font-size: 9px; font-weight: 800;
      text-transform: uppercase; letter-spacing: 0.8px;
      color: #7a8ba0; margin-bottom: 4px;
    }
    .ficha-eco-value {
      font-size: 15px; font-weight: 800;
      color: #15803d;
    }

    /* RODAPÉ */
    .ficha-footer-bar {
      padding: 10px 20px;
      display: flex; justify-content: space-between; align-items: center;
      background: #eef2f8;
      border-top: 2px solid #1a3a6b;
    }
    .ficha-footer-info { font-size: 9px; color: #7a8ba0; letter-spacing: 0.3px; }

    @media print {
      body { background: #fff; }
      .ficha-wrapper { box-shadow: none; border-radius: 0; width: 100%; }
      .ficha-ad-box,
      .ficha-ad-body,
      .ficha-ad-desc {
        min-width: 0 !important;
        max-width: 100% !important;
      }
      .ficha-ad-desc {
        white-space: normal !important;
        word-break: break-word !important;
        overflow-wrap: anywhere !important;
      }
    }
  </style>
</head>
<body>
  <div class="ficha-wrapper">
    ${conteudo}
  </div>
</body>
</html>`;

  janela.document.write(html);
  janela.document.close();
  janela.onload = () => {
    janela.focus();
    janela.print();
    janela.onafterprint = () => janela.close();
  };
}

// Abre modal de confirmação
let _deletarId = null;
function confirmarDeletar(id, titulo) {
  _deletarId = id;
  document.getElementById('deletar-melhoria-titulo').textContent = titulo;
  openModal('deletar-melhoria-modal');

  // ── Fecha com Escape ──────────────────────────────────────────
  function handleEsc(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeModal('deletar-melhoria-modal');
      document.removeEventListener('keydown', handleEsc);
    }
  }
  document.addEventListener('keydown', handleEsc);

  // Remove o listener se fechar pelo botão Cancelar
  document.querySelector('#deletar-melhoria-modal [onclick*="closeModal"]')
    ?.addEventListener('click', () => {
      document.removeEventListener('keydown', handleEsc);
    }, { once: true });
}

// Executa a deleção
async function confirmarDeletarExec() {
  if (!_deletarId) return;
  closeModal('deletar-melhoria-modal');

  try {
    // Captura o título ANTES de remover do STATE local
    const itemDeletado = STATE.data.find(d => d.id == _deletarId);
    const tituloDeletado = itemDeletado?.titulo || `ID: ${_deletarId}`;

    if (STATE.supabaseOk) {
      const { error } = await sb.from('melhorias').delete().eq('id', _deletarId);
      if (error) throw error;
    }

    // Remove do STATE local
    STATE.data = STATE.data.filter(d => d.id != _deletarId);

    invalidatePages('dashboard', 'melhorias', 'analytics', 'centros', 'ranking');
    populateFilters();
    renderDashboard();
    renderTableMelhorias();
    atualizarBadgePendentes();
    addLog('Melhoria deletada', tituloDeletado);
    toast('Melhoria deletada com sucesso.', 'success');
  } catch(e) {
    toast('Erro ao deletar: ' + e.message, 'error');
  } finally {
    _deletarId = null;
  }
}

// ✅ Converte Date para string ISO segura, retorna null se inválida
function safeISODate(d) {
  if (!d || !(d instanceof Date) || isNaN(d.getTime())) return null;
  return d.toISOString().split('T')[0];
}

// Adicione junto ao safeISODate
function safeYear(d) {
  return (d instanceof Date && !isNaN(d.getTime()))
    ? d.getFullYear()
    : new Date().getFullYear();
}

// ─── EXCLUÍDOS DO RANKING ─────────────────────────────────────────

async function carregarExcluidos() {
  try {
    if (STATE.supabaseOk) {
      const { data, error } = await sb.from('ranking_excluidos').select().order('created_at', { ascending: false });
      if (!error && data) {
        STATE.excluidos = data.map(r => ({ autor: r.autor, motivo: r.motivo || '' }));
        return;
      }
    }
  } catch(e) {
    console.warn('Erro ao carregar excluídos:', e.message);
  }
  if (!STATE.excluidos) STATE.excluidos = [];
}

async function abrirPainelExcluidos() {
  // Sempre busca do Supabase ao abrir para garantir dados atualizados
  await carregarExcluidos();
  renderExcluidos();
  const addWrap = document.getElementById('excluidos-add-wrap');
  if (addWrap) addWrap.style.display = podeAudit() ? 'block' : 'none';
  openModal('excluded-panel');
}

async function excluirColaborador() {
  if (!podeAudit()) { toast('Acesso restrito.', 'warning'); return; }
  const autor  = document.getElementById('excluidos-input-autor').value.trim();
  const motivo = document.getElementById('excluidos-input-motivo').value.trim();
  if (!autor) { toast('Informe o nome do colaborador.', 'warning'); return; }

  // ✅ Verifica pelo .autor
  if (STATE.excluidos.some(e => e.autor === autor)) {
    toast('Colaborador já está na lista.', 'warning'); return;
  }

  try {
    if (STATE.supabaseOk) {
      const { error } = await sb.from('ranking_excluidos').insert({ autor, motivo: motivo || null });
      if (error) throw error;
    }
    STATE.excluidos.push({ autor, motivo });
    document.getElementById('excluidos-input-autor').value  = '';
    document.getElementById('excluidos-input-motivo').value = '';
    atualizarBadgeExcluidos();
    renderExcluidos();
    renderRanking();
    invalidatePages('ranking');
    toast(`${autor} excluído do ranking.`, 'success');
    addLog('Excluído do Ranking', autor);
  } catch(e) {
    toast('Erro ao excluir: ' + e.message, 'error');
  }
}

async function removerExcluido(autor) {
  if (!podeAudit()) { toast('Acesso restrito.', 'warning'); return; }
  try {
    if (STATE.supabaseOk) {
      const { error } = await sb.from('ranking_excluidos').delete().eq('autor', autor);
      if (error) throw error;
    }
    STATE.excluidos = STATE.excluidos.filter(e => e.autor !== autor);
    atualizarBadgeExcluidos();
    renderExcluidos();
    renderRanking();
    invalidatePages('ranking');
    toast(`${autor} restaurado ao ranking.`, 'success');
    addLog('Restaurado ao Ranking', autor);
  } catch(e) {
    toast('Erro ao restaurar: ' + e.message, 'error');
  }
}

function renderExcluidos() {
  const lista = document.getElementById('excluidos-lista');
  if (!STATE.excluidos.length) {
    lista.innerHTML = `
      <div class="empty-state" style="padding:20px">
        <div class="empty-icon">✅</div>
        <div class="empty-title">Nenhum excluído</div>
        <div class="empty-sub">Todos os colaboradores estão visíveis no ranking</div>
      </div>`;
    atualizarBadgeExcluidos();
    return;
  }

  lista.innerHTML = STATE.excluidos.map(({ autor, motivo }) => `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;
                padding:10px 12px;background:var(--bg3);border-radius:10px;
                border-left:3px solid var(--danger)">
      <div style="display:flex;align-items:center;gap:10px;min-width:0">
        <span style="font-size:16px;flex-shrink:0">🚫</span>
        <div style="min-width:0">
          <div style="font-size:13px;font-weight:600;color:var(--text);
                      white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${autor}</div>
          ${motivo ? `
            <div style="font-size:11px;color:var(--text2);margin-top:2px;
                        white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
              💬 ${motivo}
            </div>` : ''}
        </div>
      </div>
      ${podeAudit() ? `
        <button class="btn btn-ghost"
          onclick="removerExcluido('${autor.replace(/'/g, "\\'")}')"
          style="font-size:11px;padding:4px 10px;white-space:nowrap;flex-shrink:0;
                 color:var(--success);border-color:rgba(16,185,129,0.3)">
          ✅ Restaurar
        </button>` : `
        <span style="font-size:11px;color:var(--text2);font-style:italic;
                     white-space:nowrap;flex-shrink:0">somente leitura</span>
      `}
    </div>
  `).join('');

  atualizarBadgeExcluidos();
}

function atualizarBadgeExcluidos() {
  const badge = document.getElementById('badge-excluidos');
  if (!badge) return;
  const qtd = STATE.excluidos?.length ?? 0;
  badge.textContent = qtd;
  badge.style.display = qtd > 0 ? 'inline-flex' : 'none';
}

function filtrarSugestoesExcluidos(valor) {
  const box = document.getElementById('excluidos-sugestoes');
  if (!valor || valor.length < 2) { box.style.display = 'none'; return; }

  // Monta lista única de autores a partir de STATE.pontosData e STATE.data
  const todos = new Set([
    ...STATE.pontosData.map(p => p.autor),
    ...STATE.data.map(d => d.autor)
  ]);

  const filtrados = [...todos]
    .filter(a => a && a.toLowerCase().includes(valor.toLowerCase()))
    .filter(a => !STATE.excluidos.some(e => e.autor === a)) // ✅ já excluídos não aparecem
    .slice(0, 8);

  if (!filtrados.length) { box.style.display = 'none'; return; }

  box.innerHTML = filtrados.map(a => `
    <div onclick="selecionarAutorExcluido('${a.replace(/'/g, "\\'")}')"
      style="padding:8px 12px;font-size:12px;cursor:pointer;color:var(--text);
             border-bottom:1px solid var(--border);transition:background 0.15s"
      onmouseover="this.style.background='var(--bg3)'"
      onmouseout="this.style.background=''">
      ${a}
    </div>
  `).join('');
  box.style.display = 'block';
}

function selecionarAutorExcluido(autor) {
  document.getElementById('excluidos-input-autor').value = autor;
  document.getElementById('excluidos-sugestoes').style.display = 'none';
  document.getElementById('excluidos-input-motivo').focus();
}

// Fecha sugestões ao clicar fora
document.addEventListener('click', e => {
  if (!e.target.closest('#excluidos-add-wrap')) {
    const box = document.getElementById('excluidos-sugestoes');
    if (box) box.style.display = 'none';
  }
});

async function exportarRelatorioPDF() {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const W = 210, MARGIN = 14, CW = W - MARGIN * 2;
  let y = 0;

  const C = {
    azul:    [0,   120, 212],
    verde:   [39,  174,  96],
    amarelo: [247, 201,  72],
    laranja: [243, 156,  18],
    cinza:   [100, 116, 139],
    bg:      [248, 250, 252],
    borda:   [226, 232, 240],
    preto:   [15,   23,  42],
    branco:  [255, 255, 255],
    status: {
      'APROVADO':             [39,  174,  96],
      'Em Implantação':       [243, 156,  18],
      'Aguardando aprovação': [0,   120, 212],
      'REPROVADO':            [231,  76,  60],
      'Sem Status':           [100, 116, 139],
    }
  };

  const PALETTE = [
    [0,120,212],[39,174,96],[243,156,18],[231,76,60],[155,89,182],
    [80,227,194],[247,201,72],[230,126,34],[26,188,156],[52,152,219]
  ];

  const nomeMeses = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho',
                     'Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  const mesesAbr  = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];

  const fCentro   = document.getElementById('dash-filter-centro')?.value || '';
  const fAno      = document.getElementById('dash-filter-ano')?.value    || '';
  const fMesVal   = document.getElementById('dash-filter-mes')?.value    || '';
  const fMesLabel = fMesVal !== '' && fMesVal != null ? nomeMeses[parseInt(fMesVal)] : '';
  const descFiltro = [
    fCentro   ? `Centro: ${fCentro}` : 'Centro: Todos',
    fAno      ? `Ano: ${fAno}`       : 'Ano: Todos',
    fMesLabel ? `Mês: ${fMesLabel}`  : 'Mês: Todos',
  ].join('   |   ');

  // ─── HELPERS ─────────────────────────────────────────────────────────────
  const sf = (style = 'normal', size = 9, color = C.preto) => {
    doc.setFont('helvetica', style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };

  const card = (cx, cy, cw, ch, r = 3) => {
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...C.borda);
    doc.setLineWidth(0.3);
    doc.roundedRect(cx, cy, cw, ch, r, r, 'FD');
  };

  const sectionTitle = (title, cy) => {
    doc.setFillColor(...C.azul);
    doc.roundedRect(MARGIN, cy, CW, 6.5, 1.5, 1.5, 'F');
    sf('bold', 9, C.branco);
    doc.text(title, MARGIN + 3, cy + 4.5);
    return cy + 10;
  };

  const newPage = () => { doc.addPage(); y = MARGIN; };
  const checkY  = (n) => { if (y + n > 278) newPage(); };

  // ─── PROGRESS BAR ────────────────────────────────────────────────────────
  const pbar = (bx, by, bw, bh, pct, cor) => {
    doc.setFillColor(...C.borda);
    doc.roundedRect(bx, by, bw, bh, bh / 2, bh / 2, 'F');
    const filled = Math.min(pct / 100, 1) * bw;
    if (filled > 0) {
      doc.setFillColor(...cor);
      doc.roundedRect(bx, by, filled, bh, bh / 2, bh / 2, 'F');
    }
  };

  // ─── BARRAS HORIZONTAIS ──────────────────────────────────────────────────
  // Label alinhado à ESQUERDA do card; barra ocupa TODO o espaço disponível
  // (1º item = barra 100% da largura, demais proporcionais)
    const drawHBars = (cx, cy, cw, ch, labels, values, formatFn, colors, labelW = 62) => {
    const n = labels.length; if (!n) return;

    // PAD.r menor: o valor fica colado à borda direita do card
    const PAD  = { t: 6, r: 2, b: 6, l: labelW };
    const pW   = cw - PAD.l - PAD.r;   // track agora ocupa quase toda a largura restante
    const pH   = ch - PAD.t - PAD.b;
    const max  = Math.max(...values, 1);
    const bH   = Math.min((pH / n) * 0.70, 7);
    const gap  = pH / n;

    values.forEach((v, i) => {
      const fillW = (v / max) * pW;     // 1º item = 100% de pW; demais proporcionais
      const bx    = cx + PAD.l;
      const by    = cy + PAD.t + i * gap + (gap - bH) / 2;
      const cor   = Array.isArray(colors[0]) ? colors[i % colors.length] : colors;

      // Label à esquerda
      sf('normal', 5.5, C.preto);
      const lines = doc.splitTextToSize(String(labels[i]), PAD.l - 2);
      const lH    = 3.2;
      const tY    = by + bH / 2 - ((Math.min(lines.length, 2) - 1) * lH) / 2 + 1.5;
      lines.slice(0, 2).forEach((ln, li) =>
        doc.text(ln, cx + 1, tY + li * lH)
      );

      // Track cinza (largura total)
      doc.setFillColor(...C.borda);
      doc.roundedRect(bx, by, pW, bH, bH / 2, bH / 2, 'F');

      // Barra colorida
      if (fillW > 0) {
        doc.setFillColor(...cor);
        doc.roundedRect(bx, by, fillW, bH, bH / 2, bH / 2, 'F');
      }

      // Valor sempre preto, colado à direita da track
      if (v > 0) {
        sf('bold', 5.5, C.preto);
        doc.text(formatFn(v), bx + pW - 1, by + bH / 2 + 1.5, { align: 'right' });
      }
    });
  };

  // ─── DONUT ───────────────────────────────────────────────────────────────
  const drawDonut = (cx, cy, r, items, palette) => {
    const total = items.reduce((s, d) => s + d.value, 0);
    if (!total) return;
    let angle = -Math.PI / 2;
    const STEPS = 60;

    items.forEach((item, idx) => {
      const slice = (item.value / total) * 2 * Math.PI;
      if (slice < 0.001) { angle += slice; return; }
      const end    = angle + slice;
      const mid    = angle + slice / 2;
      const outerR = r, innerR = r * 0.5;
      const [fr, fg, fb] = palette[idx % palette.length];

      const pts = [];
      for (let s = 0; s <= STEPS; s++) {
        const a = angle + (slice * s) / STEPS;
        pts.push([cx + Math.cos(a) * outerR, cy + Math.sin(a) * outerR]);
      }
      for (let s = STEPS; s >= 0; s--) {
        const a = angle + (slice * s) / STEPS;
        pts.push([cx + Math.cos(a) * innerR, cy + Math.sin(a) * innerR]);
      }

      doc.setFillColor(fr, fg, fb);
      doc.setDrawColor(255, 255, 255);
      doc.setLineWidth(0.6);
      doc.lines(
        pts.slice(1).map((p, i) => [p[0] - pts[i][0], p[1] - pts[i][1]]),
        pts[0][0], pts[0][1], [1, 1], 'FD', true
      );

      // % DENTRO da fatia — branco sempre
      const pct = Math.round((item.value / total) * 100);
      if (pct >= 5) {
        const labelR = outerR * 0.75;
        const lx = cx + Math.cos(mid) * labelR;
        const ly = cy + Math.sin(mid) * labelR;
        sf('bold', 6, [255, 255, 255]);
        doc.text(`${pct}%`, lx, ly + 1, { align: 'center' });
      }
      angle = end;
    });

    sf('bold', 9, C.preto);
    doc.text(fmtNum(total), cx, cy + 2.8, { align: 'center' });
    sf('normal', 5.5, C.cinza);
    doc.text('total', cx, cy + 6.5, { align: 'center' });
  };

  // ─── LEGENDA ─────────────────────────────────────────────────────────────
  const drawLegend = (items, lx, ly, lw) => {
    const lineH = 4.5;
    items.forEach((item, i) => {
      const iy = ly + i * lineH;
      doc.setFillColor(...item.color);
      doc.roundedRect(lx, iy, 2.8, 2.8, 0.4, 0.4, 'F');
      sf('normal', 5.5, C.cinza);
      const lbl = doc.splitTextToSize(item.label, lw - 5)[0];
      doc.text(lbl, lx + 4, iy + 2.2);
    });
  };

  // ══════════════════════════════════════════════════════════════════════════
  // DADOS BASE — respeita filtros do dashboard
  // ══════════════════════════════════════════════════════════════════════════
  const rows = getFilteredDash();
  const totalMel  = rows.length;
  const totalEco  = rows.reduce((s, r) => s + (r.economia || 0), 0);
  const totalPts  = rows.reduce((s, r) => s + (r.pontos   || 0), 0);
  const totalApr  = rows.filter(r => r.status === 'APROVADO').length;
  const pctApr    = totalMel > 0 ? Math.round(totalApr / totalMel * 100) : 0;
  const centrosCt = new Set(rows.map(r => r.centro)).size;

  // ══════════════════════════════════════════════════════════════════════════
  // PÁGINA 1 — CAPA + KPIs
  // ══════════════════════════════════════════════════════════════════════════
  doc.setFillColor(...C.azul);
  doc.rect(0, 0, W, 42, 'F');
  sf('bold', 18, C.branco);
  doc.text('Relatório de Melhorias', W / 2, 16, { align: 'center' });
  sf('normal', 9, [180, 215, 255]);
  doc.text('Sistema de Gestão de Melhorias Contínuas', W / 2, 24, { align: 'center' });
  sf('normal', 8, [180, 215, 255]);
  doc.text(descFiltro, W / 2, 31, { align: 'center' });
  doc.text(`Gerado em: ${new Date().toLocaleString('pt-BR')}`, W / 2, 37, { align: 'center' });
  y = 48;

  // KPIs
  const kpis = [
    { label: 'Total de Melhorias', value: fmtNum(totalMel),   sub: 'registradas',           cor: C.azul       },
    { label: 'Aprovadas',          value: `${pctApr}%`,        sub: `${totalApr} melhorias`, cor: C.verde      },
    { label: 'Economia Gerada',    value: fmtMoney(totalEco), sub: 'retorno financeiro',     cor: [80,227,194] },
    { label: 'Pontos Gerados',     value: fmtNum(totalPts),   sub: 'total acumulado',        cor: C.amarelo    },
    { label: 'Centros Ativos',     value: fmtNum(centrosCt),  sub: 'unidades',               cor: [155,89,182] },
  ];
  const kW = (CW - 4 * 3) / 5;
  kpis.forEach((k, i) => {
    const kx = MARGIN + i * (kW + 3);
    card(kx, y, kW, 23, 2);
    doc.setFillColor(...k.cor);
    doc.roundedRect(kx, y, kW, 2.5, 0.5, 0.5, 'F');
    sf('bold', 6, C.cinza);   doc.text(k.label, kx + kW / 2, y + 7.5,  { align: 'center' });
    sf('bold', 10, k.cor);    doc.text(k.value, kx + kW / 2, y + 14,   { align: 'center' });
    sf('normal', 5, C.cinza); doc.text(k.sub,   kx + kW / 2, y + 18.5, { align: 'center' });
  });
  y += 28;

  // ══════════════════════════════════════════════════════════════════════════
  // GRÁFICO 1 — Distribuição Mensal
  // Encosta na borda esquerda; legendas no topo ESQUERDO
  // ══════════════════════════════════════════════════════════════════════════
    checkY(68);
  y = sectionTitle('Distribuição Mensal de Melhorias', y);

  const anosDisp  = [...new Set(rows.map(r => r.data?.getFullYear()).filter(Boolean))].sort();
  const anos2show = anosDisp.length > 0 ? anosDisp.slice(-2) : [new Date().getFullYear()];

  const countsByAnoMes = {};
  anos2show.forEach(a => { countsByAnoMes[a] = Array(12).fill(0); });
  rows.forEach(r => {
    if (!r.data) return;
    const a = r.data.getFullYear();
    if (countsByAnoMes[a]) countsByAnoMes[a][r.data.getMonth()]++;
  });

  const CHART_H = 62;
  card(MARGIN, y, CW, CHART_H, 3);

  (() => {
    const [ano1, ano2] = anos2show.length >= 2
      ? anos2show.slice(-2)
      : [anos2show[0], null];

    const v1   = countsByAnoMes[ano1] || Array(12).fill(0);
    const v2   = ano2 ? (countsByAnoMes[ano2] || Array(12).fill(0)) : null;
    const cor1 = C.azul, cor2 = [80, 227, 194];

    // PAD.l mínimo: só espaço para os números do eixo Y
    // PAD.r zero: gráfico encosta na borda direita
    const PAD = { t: 12, r: 16, b: 14, l: 16 };

    // Origem X do gráfico: encostada na borda esquerda do card
    const gX  = MARGIN + 1;
    const gY  = y + 1;
    const gW  = CW - 2;   // quase toda a largura
    const gH  = CHART_H - 2;

    const pW  = gW - PAD.l - PAD.r;
    const pH  = gH - PAD.t - PAD.b;
    const max = Math.max(...v1, ...(v2 || []), 1);

    // Grade Y
    for (let i = 0; i <= 4; i++) {
      const gy = gY + PAD.t + pH - (i / 4) * pH;
      doc.setDrawColor(...C.borda); doc.setLineWidth(0.18);
      doc.line(gX + PAD.l, gy, gX + PAD.l + pW, gy);
      if (i > 0) {
        sf('normal', 5, C.cinza);
        doc.text(fmtNum(Math.round(max * i / 4)), gX + PAD.l - 1, gy + 1.2, { align: 'right' });
      }
    }
    doc.setDrawColor(...C.cinza); doc.setLineWidth(0.3);
    doc.line(gX + PAD.l, gY + PAD.t, gX + PAD.l, gY + PAD.t + pH);

    const groupGap    = pW / 12;
    const barsPerGroup = v2 ? 2 : 1;
    const totalBW     = groupGap * 0.72;
    const bW          = totalBW / barsPerGroup;

    mesesAbr.forEach((lbl, m) => {
      const gx     = gX + PAD.l + m * groupGap;
      const startX = gx + (groupGap - totalBW) / 2;

      const h1 = (v1[m] / max) * pH;
      if (h1 > 0) {
        doc.setFillColor(...cor1);
        doc.roundedRect(startX, gY + PAD.t + pH - h1, bW, h1, 0.5, 0.5, 'F');
      }
      if (v1[m] > 0) {
        sf('bold', 4.5, cor1);
        doc.text(String(v1[m]), startX + bW / 2, gY + PAD.t + pH - h1 - 1.2, { align: 'center' });
      }

      if (v2) {
        const h2   = (v2[m] / max) * pH;
        const bx2  = startX + bW + 0.8;
        if (h2 > 0) {
          doc.setFillColor(...cor2);
          doc.roundedRect(bx2, gY + PAD.t + pH - h2, bW, h2, 0.5, 0.5, 'F');
        }
        if (v2[m] > 0) {
          sf('bold', 4.5, cor2);
          doc.text(String(v2[m]), bx2 + bW / 2, gY + PAD.t + pH - h2 - 1.2, { align: 'center' });
        }
      }

      sf('normal', 5, C.cinza);
      doc.text(lbl, gx + groupGap / 2, gY + PAD.t + pH + 5.5, { align: 'center' });
    });

    // Legenda: topo esquerdo, quadrados bem próximos um do outro (gap = 18mm)
    const legX = gX + PAD.l + 2;
    const legY = gY + 2;
    // quadrado + label ano1
    doc.setFillColor(...cor1);
    doc.roundedRect(legX, legY, 2.8, 2.8, 0.4, 0.4, 'F');
    sf('normal', 6, C.cinza);
    doc.text(String(ano1), legX + 4, legY + 2.2);

    if (v2) {
      // gap de 18mm (era 22) → mais próximos
      doc.setFillColor(...cor2);
      doc.roundedRect(legX + 18, legY, 2.8, 2.8, 0.4, 0.4, 'F');
      sf('normal', 6, C.cinza);
      doc.text(String(ano2), legX + 23, legY + 2.2);
    }
  })();

  y += CHART_H + 4;

  // ══════════════════════════════════════════════════════════════════════════
  // GRÁFICO 2 — Distribuição por Status e Classe Primária
  // Legenda sobe: donutCY ajustado + legenda mais próxima do donut
  // ══════════════════════════════════════════════════════════════════════════
    checkY(76);
  y = sectionTitle('Distribuição por Status e Classe Primária', y);

  const halfW        = (CW - 5) / 2;
  const DONUT_CARD_H = 70;
  const donutR       = 24;
  const legLineH     = 5.2;

  // ── helper legenda lateral ──────────────────────────────────────────────
  // cardX: x inicial do card  cardRightX: x final do card (borda direita)
  const drawSideLegend = (items, colors, centerY, cardRightX) => {
    const legW      = 48;                          // largura fixa da área de legenda
    const legStartX = cardRightX - legW + 15;       // ancorado 2mm da borda direita
    const totalH    = items.length * legLineH;
    const startY    = centerY - totalH / 2 + 1;

    items.forEach((it, i) => {
      const iy = startY + i * legLineH;
      doc.setFillColor(...colors[i]);
      doc.roundedRect(legStartX, iy, 2.8, 2.8, 0.4, 0.4, 'F');
      sf('normal', 5.5, C.cinza);
      const lbl = doc.splitTextToSize(`${it.label} (${it.value})`, legW - 5)[0];
      doc.text(lbl, legStartX + 4, iy + 2.2);
    });
  };

  // ── Status ──────────────────────────────────────────────────────────────
  const statusMap = {};
  rows.forEach(r => {
    let s = (r.status || 'Sem Status').trim();
    if (s.toLowerCase() === 'em implantação') s = 'Em Implantação';
    statusMap[s] = (statusMap[s] || 0) + 1;
  });
  const statusItems  = Object.entries(statusMap).sort((a, b) => b[1] - a[1]).map(([l, v]) => ({ label: l, value: v }));
  const statusColors = statusItems.map(it => C.status[it.label] || C.cinza);

  card(MARGIN, y, halfW, DONUT_CARD_H, 3);
  sf('bold', 7, C.cinza);
  doc.text('Por Status', MARGIN + halfW / 2, y + 5.5, { align: 'center' });

  // Donut fixado no terço esquerdo do card
  const donutCX1 = MARGIN + 3 + donutR;
  const donutCY1 = y + DONUT_CARD_H / 2 + 2;
  drawDonut(donutCX1, donutCY1, donutR, statusItems, statusColors);

  // Legenda ancorada pela borda direita do card (MARGIN + halfW)
  drawSideLegend(statusItems, statusColors, donutCY1, MARGIN + halfW);

  // ── Classe Primária ──────────────────────────────────────────────────────
  const classeMap = {};
  rows.forEach(r => { if (r.classePrimaria) classeMap[r.classePrimaria] = (classeMap[r.classePrimaria] || 0) + 1; });
  const classeItems  = Object.entries(classeMap).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([l, v]) => ({ label: l, value: v }));
  const classeColors = classeItems.map((_, i) => PALETTE[i % PALETTE.length]);

  const cx2 = MARGIN + halfW + 5;
  card(cx2, y, halfW, DONUT_CARD_H, 3);
  sf('bold', 7, C.cinza);
  doc.text('Por Classe Primária', cx2 + halfW / 2, y + 5.5, { align: 'center' });

  // Donut fixado no terço esquerdo do 2º card
  const donutCX2 = cx2 + 3 + donutR;
  const donutCY2 = y + DONUT_CARD_H / 2 + 2;
  drawDonut(donutCX2, donutCY2, donutR, classeItems, classeColors);

  // Legenda ancorada pela borda direita do 2º card (cx2 + halfW)
  drawSideLegend(classeItems, classeColors, donutCY2, cx2 + halfW);

  y += DONUT_CARD_H + 4;

  // ══════════════════════════════════════════════════════════════════════════
  // GRÁFICO 3 — Top Centros por Volume
  // ══════════════════════════════════════════════════════════════════════════
  checkY(62);
  y = sectionTitle('Top Centros por Volume de Melhorias', y);

  const centroMap = {};
  rows.forEach(r => { centroMap[r.centro] = (centroMap[r.centro] || 0) + 1; });
  const centroEntries = Object.entries(centroMap).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const centroLabels  = centroEntries.map(([k]) => k);
  const centroValues  = centroEntries.map(([, v]) => v);

  const centroCardH = 12 + centroEntries.length * 10;
  card(MARGIN, y, CW, centroCardH, 3);
  drawHBars(MARGIN + 2, y + 2, CW - 4, centroCardH - 4,
    centroLabels, centroValues, v => fmtNum(v), [C.azul], 62);
  y += centroCardH + 4;

  // ══════════════════════════════════════════════════════════════════════════
  // GRÁFICO 4 — Top Colaboradores por Economia Gerada
  // ══════════════════════════════════════════════════════════════════════════
  checkY(62);
  y = sectionTitle('Top Colaboradores por Economia Gerada', y);

  const ecoMap = {};
  rows.forEach(r => { if (r.autor && r.economia > 0) ecoMap[r.autor] = (ecoMap[r.autor] || 0) + r.economia; });
  const ecoEntries = Object.entries(ecoMap).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const ecoLabels  = ecoEntries.map(([k]) => k);
  const ecoValues  = ecoEntries.map(([, v]) => Math.round(v));

  const ecoCardH = 12 + ecoEntries.length * 10;
  card(MARGIN, y, CW, ecoCardH, 3);
  drawHBars(MARGIN + 2, y + 2, CW - 4, ecoCardH - 4,
    ecoLabels, ecoValues, v => fmtMoney(v), PALETTE, 62);
  y += ecoCardH + 4;

  // ══════════════════════════════════════════════════════════════════════════
  // PÁGINA 2 — TOP 10 MELHORIAS POR ECONOMIA GERADA
  // ══════════════════════════════════════════════════════════════════════════
  newPage();
  y = sectionTitle('Top 10 Melhorias por Economia Gerada', y);

  const top10 = [...rows]
    .filter(r => r.economia > 0)
    .sort((a, b) => b.economia - a.economia)
    .slice(0, 10);

  const cols10  = ['NR', 'Data', 'Centro', 'Título', 'Autor', 'Economia', 'Status'];
  const colsW10 = [9, 17, 28, 55, 28, 25, 20];
  const colsX10 = colsW10.reduce((acc, w, i) => {
    acc.push(i === 0 ? MARGIN : acc[i - 1] + colsW10[i - 1]);
    return acc;
  }, []);

  doc.setFillColor(...C.azul);
  doc.rect(MARGIN, y, CW, 6.5, 'F');
  sf('bold', 6.5, C.branco);
  cols10.forEach((h, i) => doc.text(h, colsX10[i] + 1, y + 4.5));
  y += 6.5;

  const statusAbrev = {
    'APROVADO':             'APROVADO',
    'Em Implantação':       'EM IMPL.',
    'Aguardando aprovação': 'AGUARD.',
    'REPROVADO':            'REPROVADO',
    'Sem Status':           'S/ STATUS',
  };

  top10.forEach((r, idx) => {
    checkY(8);
    if (idx % 2 === 0) {
      doc.setFillColor(...C.bg);
      doc.rect(MARGIN, y, CW, 7, 'F');
    }

    sf('normal', 6, C.preto);
    doc.text(String(r.nr || ''), colsX10[0] + 1, y + 4.5);
    doc.text(r.data ? r.data.toLocaleDateString('pt-BR') : '', colsX10[1] + 1, y + 4.5);
    doc.text(doc.splitTextToSize(r.centro || '', colsW10[2] - 1)[0], colsX10[2] + 1, y + 4.5);

    const tLines = doc.splitTextToSize(r.titulo || '', colsW10[3] - 1);
    doc.text(tLines[0], colsX10[3] + 1, y + 3.2);
    if (tLines[1]) doc.text(tLines[1], colsX10[3] + 1, y + 6.2);

    doc.text(doc.splitTextToSize(r.autor || '', colsW10[4] - 1)[0], colsX10[4] + 1, y + 4.5);

    sf('bold', 6, C.verde);
    doc.text(r.economia > 0 ? fmtMoney(r.economia) : '', colsX10[5] + 1, y + 4.5);

    const corSt = C.status[r.status] || C.cinza;
    sf('bold', 5.5, corSt);
    const stLabel = statusAbrev[r.status] || (r.status || '').slice(0, 9).toUpperCase();
    doc.text(stLabel, colsX10[6] + 1, y + 4.5);

    doc.setDrawColor(...C.borda); doc.setLineWidth(0.1);
    doc.line(MARGIN, y + 7, MARGIN + CW, y + 7);
    y += 7;
  });

  y += 4;

  // ══════════════════════════════════════════════════════════════════════════
  // TOP 5 COLABORADORES POR PONTUAÇÃO
  // ══════════════════════════════════════════════════════════════════════════
  checkY(90);
  y = sectionTitle('Top 5 Colaboradores por Pontuação', y);

  const autoresExcluidos = (STATE.excluidos || []).map(e => e.autor);
  const top5 = STATE.pontosData
    .filter(p => !autoresExcluidos.includes(p.autor))
    .sort((a, b) => b.total - a.total)
    .slice(0, 5);

  const maxPts    = top5[0]?.total || 1;
  const medalCors = [C.amarelo, [192,192,192], [205,127,50], C.azul, C.cinza];
  const barAreaW  = CW - 32;

  top5.forEach((p, i) => {
    checkY(17);
    const bx = MARGIN, by = y, cardH = 14;
    card(bx, by, CW, cardH, 2);

    doc.setFillColor(...medalCors[i]);
    doc.roundedRect(bx, by, 3, cardH, 1, 1, 'F');

    sf('bold', 9, medalCors[i]);
    doc.text(String(i + 1), bx + 7, by + 9, { align: 'center' });

    const melhoriasCt = STATE.data.filter(d => d.autor === p.autor).length;
    sf('bold', 8, C.preto);
    doc.text(p.autor || '', bx + 13, by + 5.5);
    sf('normal', 6, C.cinza);
    doc.text(`${fmtNum(p.total)} pts  ·  ${melhoriasCt} melhorias`, bx + 13, by + 10);

    const pct  = (p.total / maxPts) * 100;
    const barX = bx + 13;
    const barW = barAreaW - 4;
    pbar(barX, by + 11.5, barW, 2.5, pct, medalCors[i]);

    sf('bold', 6.5, medalCors[i]);
    doc.text(fmtNum(p.total), bx + CW - 2, by + 13.5, { align: 'right' });

    y += cardH + 3;
  });

  // ══════════════════════════════════════════════════════════════════════════
  // RODAPÉ EM TODAS AS PÁGINAS
  // ══════════════════════════════════════════════════════════════════════════
  const totalPags = doc.getNumberOfPages();
  for (let p = 1; p <= totalPags; p++) {
    doc.setPage(p);
    doc.setFillColor(...C.borda);
    doc.rect(0, 287, W, 10, 'F');
    sf('normal', 7, C.cinza);
    doc.text('Sistema de Melhoria Contínua - Facchini', MARGIN, 293);
    doc.text(`Página ${p} de ${totalPags}`, W - MARGIN, 293, { align: 'right' });
    doc.text(new Date().toLocaleDateString('pt-BR'), W / 2, 293, { align: 'center' });
  }

  doc.save(`relatorio-melhorias-${new Date().toISOString().slice(0, 10)}.pdf`);
  toast('PDF gerado com sucesso!', 'success');
  addLog('Exportação PDF', descFiltro);
}

function dispararConfettiMeta() {
  const cores = ['#0078d4', '#27ae60', '#f7c948', '#e74c3c', '#50e3c2', '#9b59b6'];
  for (let i = 0; i < 80; i++) {
    const el = document.createElement('div');
    el.style.cssText = `
      position: fixed;
      top: -10px;
      left: ${Math.random() * 100}vw;
      width: ${6 + Math.random() * 8}px;
      height: ${6 + Math.random() * 8}px;
      background: ${cores[Math.floor(Math.random() * cores.length)]};
      border-radius: ${Math.random() > 0.5 ? '50%' : '2px'};
      z-index: 99999;
      pointer-events: none;
      animation: confetti-cair ${1.5 + Math.random() * 2}s ease-in forwards;
      animation-delay: ${Math.random() * 0.8}s;
    `;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 4000);
  }
}

// ─── EDIÇÃO INLINE ────────────────────────────────────────
function abrirEdicaoInline(id) {
  const aberta = document.querySelector('tr.editando');
  if (aberta) cancelarEdicaoInline(aberta.dataset.editId);

  const d = STATE.data.find(x => String(x.id) === String(id));
  if (!d) return;

  const tr = document.getElementById(`row-${id}`);
  if (!tr) return;

  const alturaAtual = tr.offsetHeight;
  tr.querySelectorAll('td').forEach(td => {
    const w = td.offsetWidth + 'px';
    td.style.width = w;
    td.style.minWidth = w;
    td.style.maxWidth = w;
  });
  tr.style.height = alturaAtual + 'px';
  tr.style.maxHeight = alturaAtual + 'px';
  tr.style.overflow = 'hidden';

  tr.dataset.editId = id;
  tr.dataset.backup = tr.innerHTML;
  tr.classList.add('editando');
  tr.style.cursor = 'default';
  tr.removeAttribute('onmouseover');
  tr.removeAttribute('onmouseout');
  tr.removeAttribute('onclick');

  const centros = [...document.querySelectorAll('#filter-centro-table option')]
    .map(o => o.value)
    .filter(v => v && v !== 'Centro');

  const classes = ['5S', 'PROCESSO', 'SEGURANÇA', 'QUALIDADE', 'MANUTENÇÃO', 'ERGONOMIA', 'REC. ATIVO', 'ESG'];
  const isGerAuditoria = STATE.currentProfile === 'gerenteauditoria';
  const dataISO = d.data ? new Date(d.data).toISOString().slice(0, 10) : '';

  const inp = `padding:3px 5px;border-radius:6px;border:1px solid var(--border);
               background:var(--bg2);color:var(--text);font-size:11px;
               width:100%;box-sizing:border-box;min-width:0;max-width:100%`;

  const statusCell = isGerAuditoria
    ? `<select style="${inp};font-weight:700;cursor:pointer" id="ei-status">
         ${STATUSOPTS.map(s =>
           `<option value="${escapeHtml(s)}" ${d.status === s ? 'selected' : ''}>${escapeHtml(s)}</option>`
         ).join('')}
       </select>`
    : `<span class="badge badge-${
        ({ 'APROVADO': 'success', 'Em Implantação': 'warning', 'Em Implantao': 'warning', 'Aguardando aprovação': 'info', 'Aguardando aprovao': 'info', 'REPROVADO': 'danger' }[d.status] || 'neutral')
      }">${escapeHtml(d.status || '—')}</span>`;

  const getFotoPlaceholderHTML = (label) => `
    <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;width:100%;min-height:74px;padding:8px 6px;text-align:center;">
      <div class="foto-placeholder" style="font-size:42px;line-height:1;margin:0 0 6px 0;">📷</div>
      <div class="foto-label" style="font-size:10px;color:var(--text2);font-weight:600;line-height:1.25;">
        CLIQUE PARA ADICIONAR FOTO DO ${label}
      </div>
    </div>
  `;

  const fotoAntesHtml = d.fotoAntesUrl
    ? `<div style="position:relative;width:100%;height:100%;">
         <img src="${escapeHtml(d.fotoAntesUrl)}" alt="Foto Antes" style="width:100%;height:74px;object-fit:cover;border-radius:8px;display:block;">
         <button type="button"
           onclick="event.stopPropagation(); excluirFotoMelhoria('${id}', 'antes')"
           style="position:absolute;top:4px;right:4px;width:22px;height:22px;border-radius:50%;border:none;
                  background:rgba(0,0,0,.65);color:#fff;cursor:pointer;font-size:12px;font-weight:700;">×</button>
       </div>`
    : getFotoPlaceholderHTML('ANTES');

  const fotoDepoisHtml = d.fotoDepoisUrl
    ? `<div style="position:relative;width:100%;height:100%;">
         <img src="${escapeHtml(d.fotoDepoisUrl)}" alt="Foto Depois" style="width:100%;height:74px;object-fit:cover;border-radius:8px;display:block;">
         <button type="button"
           onclick="event.stopPropagation(); excluirFotoMelhoria('${id}', 'depois')"
           style="position:absolute;top:4px;right:4px;width:22px;height:22px;border-radius:50%;border:none;
                  background:rgba(0,0,0,.65);color:#fff;cursor:pointer;font-size:12px;font-weight:700;">×</button>
       </div>`
    : getFotoPlaceholderHTML('DEPOIS');

  tr.innerHTML = `
    <td style="padding:4px 3px">
      <input id="ei-nr" value="${escapeHtml(d.nr || '')}" style="${inp};font-weight:700"/>
    </td>
    <td style="padding:4px 3px">
      <input id="ei-data" type="date" value="${dataISO}" style="${inp}"/>
    </td>
    <td style="padding:4px 3px">
      <select id="ei-centro" style="${inp}">
        ${centros.map(c =>
          `<option value="${escapeHtml(c)}" ${d.centro === c ? 'selected' : ''}>${escapeHtml(c.split(' - ')[1] || c)}</option>`
        ).join('')}
      </select>
    </td>
    <td style="padding:4px 3px">
      <input id="ei-titulo" value="${escapeHtml(d.titulo || '')}" style="${inp}"/>
    </td>
    <td style="padding:4px 3px">
      <input id="ei-setor" value="${escapeHtml(d.setor || '')}" style="${inp}"/>
    </td>
    <td style="padding:4px 3px">
      <input id="ei-autor" value="${escapeHtml(d.autor || '')}" style="${inp}"/>
    </td>
    <td style="padding:4px 3px">
      <select id="ei-classe" style="${inp}">
        ${classes.map(c =>
          `<option value="${escapeHtml(c)}" ${d.classePrimaria === c ? 'selected' : ''}>${escapeHtml(c)}</option>`
        ).join('')}
      </select>
    </td>
    <td style="padding:4px 3px">
      <input id="ei-economia" type="number" min="0" step="0.01"
        value="${Number(d.economia || 0)}" style="${inp}"/>
    </td>
    <td style="padding:4px 3px">
      <input id="ei-pontos" type="number" min="0"
        value="${Number(d.pontos || 0)}" style="${inp}"/>
    </td>
    <td style="padding:4px 3px">${statusCell}</td>
    <td style="padding:4px 3px">
      <select id="ei-status-eficacia" style="${inp};font-weight:700;cursor:pointer">
        ${['Não Verificado', 'EM USO', 'SEM USO', 'DESATIVADO'].map(s =>
          `<option value="${escapeHtml(s)}" ${d.statusEficacia === s ? 'selected' : ''}>${escapeHtml(s)}</option>`
        ).join('')}
      </select>
    </td>
    <td style="padding:4px 3px;text-align:center">
      <div style="display:flex;gap:4px;justify-content:center;align-items:center;flex-wrap:nowrap">
        <button type="button" onclick="salvarEdicaoInline('${id}')"
          style="padding:3px 8px;border-radius:6px;cursor:pointer;font-size:10px;font-weight:700;
                 background:rgba(39,174,96,0.15);color:#27ae60;white-space:nowrap;
                 border:1px solid rgba(39,174,96,0.3)">✅ Salvar</button>
        <button type="button" onclick="cancelarEdicaoInline('${id}')"
          style="padding:3px 8px;border-radius:6px;cursor:pointer;font-size:10px;font-weight:700;
                 background:rgba(100,116,139,0.12);color:var(--text2);white-space:nowrap;
                 border:1px solid rgba(100,116,139,0.3)">❌</button>
      </div>
    </td>
  `;

  const extraRow = document.createElement('tr');
  extraRow.id = `row-extra-${id}`;
  extraRow.className = 'editando-extra';
  extraRow.innerHTML = `
  <td colspan="12" style="padding:12px;background:var(--bg2);border-top:1px solid var(--border);">
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start;margin-bottom:16px;">
      <div class="edit-media-card">
        <div class="edit-media-title">FOTO ANTES</div>
        <label for="ei-input-foto-antes" style="display:block;cursor:pointer;">
          <div id="ei-preview-antes" class="edit-media-dropzone">
            ${fotoAntesHtml}
          </div>
        </label>
        <input id="ei-input-foto-antes" type="file" accept="image/*" style="display:none"
          onchange="previewFoto(this,'ei-preview-antes','ei-foto-antes-data')">
        <input type="hidden" id="ei-foto-antes-data" value="">
      </div>

      <div class="edit-media-card">
        <div class="edit-media-title">FOTO DEPOIS</div>
        <label for="ei-input-foto-depois" style="display:block;cursor:pointer;">
          <div id="ei-preview-depois" class="edit-media-dropzone">
            ${fotoDepoisHtml}
          </div>
        </label>
        <input id="ei-input-foto-depois" type="file" accept="image/*" style="display:none"
          onchange="previewFoto(this,'ei-preview-depois','ei-foto-depois-data')">
        <input type="hidden" id="ei-foto-depois-data" value="">
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
      <div class="edit-desc-card">
        <div class="edit-media-title">DESCRIÇÃO ANTES</div>
        <textarea id="ei-desc-antes" rows="4" class="mel-input"
          style="width:100%;resize:vertical;font-size:12px;"
          placeholder="Descreva a situação antes da melhoria...">${escapeHtml(d.descricaoAntes || '')}</textarea>
      </div>
      <div class="edit-desc-card">
        <div class="edit-media-title">DESCRIÇÃO DEPOIS</div>
        <textarea id="ei-desc-depois" rows="4" class="mel-input"
          style="width:100%;resize:vertical;font-size:12px;"
          placeholder="Descreva a situação após a melhoria...">${escapeHtml(d.descricaoDepois || '')}</textarea>
      </div>
    </div>
  </td>
`;
  tr.insertAdjacentElement('afterend', extraRow);

  function handleEditKeydown(e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      salvarEdicaoInline(id);
      tr.removeEventListener('keydown', handleEditKeydown);
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancelarEdicaoInline(id);
      tr.removeEventListener('keydown', handleEditKeydown);
    }
  }

  tr.addEventListener('keydown', handleEditKeydown);
  tr.querySelector('input, select')?.focus();
}

function cancelarEdicaoInline(id) {
  const tr = document.getElementById(`row-${id}`);
  if (!tr) return;

  const extra = document.getElementById(`row-extra-${id}`);
  if (extra) extra.remove();

  tr.innerHTML = tr.dataset.backup;
  tr.classList.remove('editando');
  delete tr.dataset.editId;
  delete tr.dataset.backup;

  tr.style.cursor = 'pointer';
  tr.style.height = '';
  tr.style.maxHeight = '';
  tr.style.overflow = '';

  tr.querySelectorAll('td').forEach(td => {
    td.style.width = '';
    td.style.minWidth = '';
    td.style.maxWidth = '';
  });

  tr.onclick = event => {
    if (!event.target.closest('button') && !event.target.closest('select')) {
      gerarFichaPDF(id);
    }
  };

  const d = STATE.data.find(x => String(x.id) === String(id));
  if (d) {
    const rowBg = {
      'APROVADO': 'rgba(39,174,96,0.07)',
      'Em implantação': 'rgba(243,156,18,0.07)',
      'Em Implantação': 'rgba(243,156,18,0.07)',
      'Em implantao': 'rgba(243,156,18,0.07)',
      'Aguardando aprovação': 'rgba(0,120,212,0.07)',
      'Aguardando aprovao': 'rgba(0,120,212,0.07)',
      'REPROVADO': 'rgba(231,76,60,0.07)'
    };
    const rowBgHov = {
      'APROVADO': 'rgba(39,174,96,0.14)',
      'Em implantação': 'rgba(243,156,18,0.14)',
      'Em Implantação': 'rgba(243,156,18,0.14)',
      'Em implantao': 'rgba(243,156,18,0.14)',
      'Aguardando aprovação': 'rgba(0,120,212,0.14)',
      'Aguardando aprovao': 'rgba(0,120,212,0.14)',
      'REPROVADO': 'rgba(231,76,60,0.14)'
    };

    const bg = rowBg[d.status] || 'transparent';
    const bgHov = rowBgHov[d.status] || 'var(--bg3)';
    tr.style.background = bg;
    tr.onmouseover = () => { tr.style.background = bgHov; };
    tr.onmouseout = () => { tr.style.background = bg; };
  }

  tr.querySelectorAll('.btn-gerar-ficha').forEach(btn => {
    btn.addEventListener('click', () => gerarFichaPDF(btn.dataset.id));
  });
}

async function salvarEdicaoInline(id) {
  const d = STATE.data.find(x => String(x.id) === String(id));
  if (!d) return;

  const nr = document.getElementById('ei-nr')?.value.trim();
  const dataVal = document.getElementById('ei-data')?.value;
  const centro = document.getElementById('ei-centro')?.value;
  const titulo = document.getElementById('ei-titulo')?.value.trim();
  const setor = document.getElementById('ei-setor')?.value.trim();
  const autor = document.getElementById('ei-autor')?.value.trim();
  const classe = document.getElementById('ei-classe')?.value;
  const economia = parseFloat(document.getElementById('ei-economia')?.value) || 0;
  const pontos = parseInt(document.getElementById('ei-pontos')?.value) || 0;
  const status = document.getElementById('ei-status')?.value || d.status;
  const statusEficacia = document.getElementById('ei-status-eficacia')?.value || d.statusEficacia;

  const descricaoAntes = document.getElementById('ei-desc-antes')?.value?.trim() ?? d.descricaoAntes ?? '';
  const descricaoDepois = document.getElementById('ei-desc-depois')?.value?.trim() ?? d.descricaoDepois ?? '';

  const fotoAntesBase64 = document.getElementById('ei-foto-antes-data')?.value || '';
  const fotoDepoisBase64 = document.getElementById('ei-foto-depois-data')?.value || '';

  if (!titulo) { toast('Título não pode ser vazio.', 'warning'); return; }
  if (!autor) { toast('Autor não pode ser vazio.', 'warning'); return; }

  const novaData = dataVal ? new Date(dataVal + 'T00:00:00') : d.data;
  const tituloSlug = (titulo || 'melhoria')
    .slice(0, 30)
    .replace(/\s+/g, '-')
    .toLowerCase();

  let fotoAntesUrl = d.fotoAntesUrl || null;
  let fotoDepoisUrl = d.fotoDepoisUrl || null;

  try {
    if (fotoAntesBase64) {
      fotoAntesUrl = await uploadFotoSupabase(fotoAntesBase64, `antes-edit-${tituloSlug}`);
    }
    if (fotoDepoisBase64) {
      fotoDepoisUrl = await uploadFotoSupabase(fotoDepoisBase64, `depois-edit-${tituloSlug}`);
    }

    if (STATE.supabaseOk) {
      const { error } = await sb.from('melhorias').update({
        nr: nr ? parseInt(nr) : null,
        data_melhoria: dataVal || null,
        ano: novaData?.getFullYear() || null,
        centro_fabril: centro,
        titulo,
        setor,
        autor,
        classe_primaria: classe,
        economia_ano: economia,
        pontos_gerados: pontos,
        status_melhoria: status,
        status_eficacia: statusEficacia,
        descricao_antes: descricaoAntes,
        descricao_depois: descricaoDepois,
        foto_antes_url: fotoAntesUrl,
        foto_depois_url: fotoDepoisUrl
      }).eq('id', id);

      if (error) throw error;
    }

    d.nr = nr;
    d.data = novaData;
    d.centro = centro;
    d.titulo = titulo;
    d.setor = setor;
    d.autor = autor;
    d.classePrimaria = classe;
    d.economia = economia;
    d.pontos = pontos;
    d.status = status;
    d.statusEficacia = statusEficacia;
    d.descricaoAntes = descricaoAntes;
    d.descricaoDepois = descricaoDepois;
    d.fotoAntesUrl = fotoAntesUrl;
    d.fotoDepoisUrl = fotoDepoisUrl;

    invalidatePages('dashboard', 'analytics', 'centros', 'ranking');
    saveAppCache();
    addLog('Melhoria editada', `NR ${nr} — ${titulo}`);
    toast('Melhoria atualizada com sucesso!', 'success');
    renderTableMelhorias();

  } catch (err) {
    toast('Erro ao salvar: ' + err.message, 'error');
  }
}

function abrirModalMotivo(id) {
  const item = STATE.data.find(d => String(d.id) === String(id));
  if (!item) return;

  const motivoAtual = item.motivoStatus || STATUS_MOTIVOS_PADRAO[item.status] || '';

  const overlay = document.createElement('div');
  overlay.id = 'modal-motivo-overlay';
  overlay.style.cssText = `
    position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:9999;
    display:flex;align-items:center;justify-content:center;
    animation:fadeIn .15s ease;
  `;

  overlay.innerHTML = `
    <div style="background:var(--bg);border:1px solid var(--border);border-radius:12px;
                padding:24px;width:420px;max-width:90vw;box-shadow:0 8px 32px rgba(0,0,0,0.3);">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
        <h3 style="font-size:14px;font-weight:700;color:var(--text);">
          📝 Motivo do Status
        </h3>
        <span style="font-size:11px;color:var(--text2);font-style:italic;">
          Status: <strong>${item.status}</strong>
        </span>
      </div>
      <textarea id="modal-motivo-textarea"
        rows="4"
        placeholder="Descreva o motivo do status atual..."
        style="width:100%;padding:10px 12px;border-radius:8px;border:1px solid var(--border);
               background:var(--bg2);color:var(--text);font-size:13px;
               resize:vertical;box-sizing:border-box;line-height:1.5;
               font-family:inherit;"
      >${motivoAtual}</textarea>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;">
        <button onclick="fecharModalMotivo()"
          style="padding:7px 16px;border-radius:8px;border:1px solid var(--border);
                 background:var(--bg2);color:var(--text2);font-size:12px;
                 font-weight:600;cursor:pointer;">
          Cancelar
        </button>
        <button onclick="salvarModalMotivo('${id}')"
          style="padding:7px 16px;border-radius:8px;border:none;
                 background:var(--accent);color:#fff;font-size:12px;
                 font-weight:700;cursor:pointer;">
          Salvar Motivo
        </button>
      </div>
    </div>
  `;

  // ← SEM listener de click fora
  // Apenas ESC
  const onKeyDown = e => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      fecharModalMotivo();
    }
  };
  document.addEventListener('keydown', onKeyDown);
  overlay._removeEscHandler = () => document.removeEventListener('keydown', onKeyDown);

  document.body.appendChild(overlay);
  document.getElementById('modal-motivo-textarea').focus();
}

function fecharModalMotivo() {
  const overlay = document.getElementById('modal-motivo-overlay');
  if (overlay) overlay.remove();
}

async function salvarModalMotivo(id) {
  const textarea = document.getElementById('modal-motivo-textarea');
  if (!textarea) return;

  const motivoFinal = textarea.value.trim();

  try {
    const { error } = await sb.from('melhorias')
      .update({ motivo_status: motivoFinal })
      .eq('id', id);

    if (error) throw error;

    // Atualiza STATE local
    const item = STATE.data.find(d => String(d.id) === String(id));
    if (item) item.motivoStatus = motivoFinal;

    fecharModalMotivo();
    renderTableMelhorias();
    addLog(`Motivo do status atualizado`, `ID ${id}`);
    toast('Motivo salvo!', 'success');

  } catch(err) {
    toast(`Erro: ${err.message}`, 'error');
  }
}

// ════════════════════════════════════════════
//  MODAL PARA ADICIONAR/EDITAR LINK
// ════════════════════════════════════════════
function abrirModalLink(id) {
  const item = STATE.data.find(d => String(d.id) === String(id));
  if (!item) return;

  const linkAtual = item.link || item.link_arquivo || null;
  const podeEditar = ['admin', 'gerente', 'gerente_auditoria'].includes(STATE.currentProfile);
  const temLink = Boolean(linkAtual);

  // ✅ Visitante sem link: só notifica, não abre modal
  if (!podeEditar && !temLink) {
    toast('Sem permissão para adicionar link.', 'warning');
    return;
  }

  fecharModalLink();

  const overlay = document.createElement('div');
  overlay.id = 'modal-link-overlay';
  overlay.style.cssText = `
    position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:9999;
    display:flex;align-items:center;justify-content:center;
  `;

  overlay.innerHTML = `
    <div style="background:var(--bg);border:1px solid var(--border);border-radius:12px;
                padding:24px;width:440px;max-width:90vw;box-shadow:0 8px 32px rgba(0,0,0,0.3);">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
        <h3 style="font-size:14px;font-weight:700;color:var(--text);">
          🔗 ${temLink ? (podeEditar ? 'Editar Link' : 'Link do Anexo') : 'Adicionar Link'}
        </h3>
        <span style="font-size:11px;color:var(--text2);">NR ${item.nr}</span>
      </div>

      ${podeEditar ? `
        <input id="modal-link-input" type="url"
          style="width:100%;padding:10px 12px;border-radius:8px;border:1px solid var(--border);
                 background:var(--bg2);color:var(--text);font-size:13px;
                 box-sizing:border-box;outline:none;" />
        <p style="font-size:11px;color:var(--text2);margin-top:8px;">
          Cole a URL do documento ou arquivo relacionado à melhoria.
        </p>
      ` : temLink ? `
        <!-- Visitante com link: campo somente leitura -->
        <div style="width:100%;padding:10px 12px;border-radius:8px;border:1px solid var(--border);
                    background:var(--bg2);color:var(--text2);font-size:13px;
                    box-sizing:border-box;word-break:break-all;line-height:1.4;">
          ${linkAtual}
        </div>
        <p style="font-size:11px;color:var(--text2);margin-top:8px;opacity:0.6;">
          🔒 Você não tem permissão para editar este link.
        </p>
      ` : ''}

      ${temLink ? `
        <button id="modal-link-copiar"
          style="margin-top:10px;padding:6px 12px;border-radius:6px;cursor:pointer;
                 background:rgba(0,120,212,0.12);color:var(--accent);
                 font-size:12px;border:1px solid rgba(0,120,212,0.3);width:100%;
                 text-align:center;">
          📋 Copiar link
        </button>
      ` : ''}

      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;">
        <button id="modal-link-cancelar"
          style="padding:7px 16px;border-radius:8px;border:1px solid var(--border);
                 background:var(--bg2);color:var(--text2);font-size:12px;
                 font-weight:600;cursor:pointer;">
          Fechar
        </button>
        ${podeEditar ? `
        <button id="modal-link-salvar"
          style="padding:7px 16px;border-radius:8px;border:none;
                 background:var(--accent);color:#fff;font-size:12px;
                 font-weight:700;cursor:pointer;">
          Salvar Link
        </button>
        ` : ''}
      </div>
    </div>
  `;

  if (podeEditar) {
    const input = overlay.querySelector('#modal-link-input');
    if (linkAtual) input.value = linkAtual;
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') salvarModalLink(id);
    });
    overlay.querySelector('#modal-link-salvar').addEventListener('click', () => salvarModalLink(id));
  }

  if (temLink) {
    overlay.querySelector('#modal-link-copiar').addEventListener('click', () => copyLink(linkAtual));
  }

  overlay.querySelector('#modal-link-cancelar').addEventListener('click', fecharModalLink);

  const _escHandler = e => {
    if (e.key === 'Escape') { e.preventDefault(); fecharModalLink(); }
  };
  document.addEventListener('keydown', _escHandler);
  overlay._escHandler = _escHandler;

  document.body.appendChild(overlay);
  if (podeEditar) setTimeout(() => overlay.querySelector('#modal-link-input')?.focus(), 50);
}

function fecharModalLink() {
  const overlay = document.getElementById('modal-link-overlay');
  if (!overlay) return;
  if (overlay._escHandler) document.removeEventListener('keydown', overlay._escHandler);
  overlay.remove();
}

async function salvarModalLink(id) {
  const input = document.getElementById('modal-link-input');
  if (!input) return;

  const novoLink = input.value.trim();

  try {
    const { error } = await sb.from('melhorias')
      .update({ link_arquivo: novoLink || null })
      .eq('id', id);

    if (error) throw error;

    const item = STATE.data.find(d => String(d.id) === String(id));
    if (item) {
      item.link = novoLink || null;          // ✅ atualiza ambos os campos no STATE
      item.link_arquivo = novoLink || null;
    }

    fecharModalLink();
    renderTableMelhorias();
    addLog(`Link ${novoLink ? 'adicionado/editado' : 'removido'}`, `ID ${id}`);
    toast(novoLink ? 'Link salvo!' : 'Link removido!', 'success');

  } catch(err) {
    toast(`Erro: ${err.message}`, 'error');
  }
}

function escapeHtml(str) {
  return String(str ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

/* ============================================================
   MOBILE + SIDEBAR COLLAPSE PATCH — Facchini Melhoria Contínua
   ============================================================ */

(function initMobileAndSidebar() {
  const sidebar = document.getElementById('sidebar');
  const main = document.getElementById('main');
  const sidebarLogo = sidebar ? sidebar.querySelector('.sidebar-logo') : null;
  const docBody = document.body;

  if (!sidebar || !docBody) return;

  function isMobile() {
    return window.innerWidth <= 768;
  }

  function resizeVisibleCharts() {
    if (!window.Chart) return;
    Object.values(Chart.instances || {}).forEach(function (chartInstance) {
      try {
        chartInstance.resize();
      } catch (err) {}
    });
  }

  function createCollapseBtn() {
    const btn = document.createElement('button');
    btn.id = 'sidebar-toggle-btn';
    btn.type = 'button';
    btn.title = 'Colapsar menu';
    btn.setAttribute('aria-label', 'Colapsar menu lateral');
    btn.innerHTML = '☰';
    return btn;
  }

  let collapseBtn = document.getElementById('sidebar-toggle-btn');
  if (!collapseBtn) {
    collapseBtn = createCollapseBtn();
    if (sidebarLogo) sidebarLogo.appendChild(collapseBtn);
  }

  let sidebarCollapsed = false;

  function applyDesktopLayoutOffset() {
    if (!main) return;

    if (isMobile()) {
      main.style.marginLeft = '0';
      return;
    }

    main.style.marginLeft = sidebarCollapsed ? 'var(--sidebar-w-collapsed)' : 'var(--sidebar-w)';
  }

  function applyCollapseState() {
    if (!collapseBtn) return;

    if (isMobile()) {
      docBody.classList.remove('sidebar-collapsed');
      collapseBtn.title = 'Abrir menu';
      collapseBtn.setAttribute('aria-label', 'Abrir menu lateral');
      collapseBtn.innerHTML = '☰';
      applyDesktopLayoutOffset();
      return;
    }

    if (sidebarCollapsed) {
      docBody.classList.add('sidebar-collapsed');
      collapseBtn.title = 'Expandir menu';
      collapseBtn.setAttribute('aria-label', 'Expandir menu lateral');
      collapseBtn.innerHTML = '▶';
    } else {
      docBody.classList.remove('sidebar-collapsed');
      collapseBtn.title = 'Colapsar menu';
      collapseBtn.setAttribute('aria-label', 'Colapsar menu lateral');
      collapseBtn.innerHTML = '☰';
    }

    applyDesktopLayoutOffset();
    resizeVisibleCharts();
  }

  if (collapseBtn && !collapseBtn.dataset.bound) {
    collapseBtn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();

      if (isMobile()) {
        if (sidebar.classList.contains('mobile-open')) {
          closeMobileMenu();
        } else {
          openMobileMenu();
        }
        return;
      }

      sidebarCollapsed = !sidebarCollapsed;
      applyCollapseState();
    });

    collapseBtn.dataset.bound = 'true';
  }

  function addNavTooltips() {
    const navItems = sidebar ? sidebar.querySelectorAll('.nav-item[data-page]') : [];
    const labels = {
      dashboard: 'Dashboard',
      melhorias: 'Melhorias',
      'nova-melhoria': 'Nova Melhoria',
      analytics: 'Analytics',
      metas: 'Metas',
      centros: 'Centros Fabris',
      ranking: 'Ranking',
      upload: 'Upload',
      logs: 'Logs'
    };

    navItems.forEach(function (item) {
      const page = item.getAttribute('data-page');
      if (labels[page]) item.setAttribute('data-tooltip', labels[page]);
    });
  }

  addNavTooltips();

  let overlay = document.getElementById('sidebar-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'sidebar-overlay';
    document.body.appendChild(overlay);
  }

  let mobileMenuBtn = document.getElementById('mobile-menu-btn');
  if (!mobileMenuBtn) {
    mobileMenuBtn = document.createElement('button');
    mobileMenuBtn.id = 'mobile-menu-btn';
    mobileMenuBtn.type = 'button';
    mobileMenuBtn.setAttribute('aria-label', 'Abrir menu');
    mobileMenuBtn.innerHTML = '☰';
    mobileMenuBtn.style.display = 'none';

    const header = document.getElementById('header');
    const headerTitleWrap = document.getElementById('header-title-wrap');
    if (header && headerTitleWrap) {
      header.insertBefore(mobileMenuBtn, headerTitleWrap);
    }
  }

  function openMobileMenu() {
    if (!sidebar || !overlay || !mobileMenuBtn || !isMobile()) return;

    sidebar.classList.add('mobile-open');
    overlay.classList.add('visible');
    mobileMenuBtn.innerHTML = '✕';
    mobileMenuBtn.setAttribute('aria-label', 'Fechar menu');

    docBody.classList.add('mobile-menu-open');
    docBody.style.overflow = '';
    document.documentElement.style.overflow = '';
  }

  function closeMobileMenu() {
    if (!sidebar || !overlay || !mobileMenuBtn) return;

    sidebar.classList.remove('mobile-open');
    overlay.classList.remove('visible');
    mobileMenuBtn.innerHTML = '☰';
    mobileMenuBtn.setAttribute('aria-label', 'Abrir menu');

    docBody.classList.remove('mobile-menu-open');
    docBody.style.overflow = '';
    document.documentElement.style.overflow = '';
  }

  if (mobileMenuBtn && !mobileMenuBtn.dataset.bound) {
    mobileMenuBtn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();

      if (sidebar.classList.contains('mobile-open')) {
        closeMobileMenu();
      } else {
        openMobileMenu();
      }
    });

    mobileMenuBtn.dataset.bound = 'true';
  }

  if (overlay && !overlay.dataset.bound) {
    overlay.addEventListener('click', function () {
      closeMobileMenu();
    });

    overlay.dataset.bound = 'true';
  }

  if (!document.body.dataset.sidebarEscBound) {
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (!isMobile()) return;
      if (!sidebar.classList.contains('mobile-open')) return;

      e.preventDefault();
      closeMobileMenu();
    });

    document.body.dataset.sidebarEscBound = 'true';
  }

  if (sidebar && !sidebar.dataset.mobileNavBound) {
    sidebar.querySelectorAll('.nav-item').forEach(function (item) {
      item.addEventListener('click', function () {
        if (isMobile()) closeMobileMenu();
      });
    });

    sidebar.dataset.mobileNavBound = 'true';
  }

  function updateMobileUI() {
    if (!sidebar || !mobileMenuBtn) return;

    if (isMobile()) {
      mobileMenuBtn.style.display = 'flex';
      docBody.classList.remove('sidebar-collapsed');
      sidebarCollapsed = false;
      applyCollapseState();

      if (!sidebar.classList.contains('mobile-open')) {
        sidebar.style.transform = '';
      }
    } else {
      mobileMenuBtn.style.display = 'none';
      closeMobileMenu();
      sidebar.style.transform = '';
      applyCollapseState();
    }

    applyDesktopLayoutOffset();
    resizeVisibleCharts();
  }

  if (window.ResizeObserver) {
    const resizeObserver = new ResizeObserver(function () {
      updateMobileUI();
    });
    resizeObserver.observe(document.body);
  } else {
    window.addEventListener('resize', updateMobileUI, { passive: true });
  }

  updateMobileUI();

  const filterBarMel = document.querySelector('#page-melhorias .mel-filter-bar');
  if (filterBarMel && !filterBarMel.dataset.mobileScrollBound) {
    filterBarMel.addEventListener('change', function () {
      if (!isMobile()) return;

      setTimeout(function () {
        const wrap = document.querySelector('#page-melhorias .data-table-wrap');
        if (wrap) {
          wrap.scrollIntoView({
            behavior: 'smooth',
            block: 'start'
          });
        }
      }, 200);
    });

    filterBarMel.dataset.mobileScrollBound = 'true';
  }

  function patchNovaMelhoriaGrids() {
    const page = document.getElementById('page-nova-melhoria');
    if (!page || !isMobile()) return;

    page.querySelectorAll('[style*="grid-template-columns: 1fr 1fr"]').forEach(function (el) {
      el.style.gridTemplateColumns = '1fr';
    });

    page.querySelectorAll('[style*="grid-template-columns: repeat(auto-fit"]').forEach(function (el) {
      el.style.gridTemplateColumns = '1fr';
    });
  }

  const novaMelhoriaPage = document.getElementById('page-nova-melhoria');
  if (novaMelhoriaPage) {
    const observer = new MutationObserver(function (mutations) {
      mutations.forEach(function (mutation) {
        if (
          mutation.target &&
          mutation.target.id === 'page-nova-melhoria' &&
          mutation.target.classList.contains('active') &&
          isMobile()
        ) {
          patchNovaMelhoriaGrids();
        }
      });
    });

    observer.observe(novaMelhoriaPage, {
      attributes: true,
      attributeFilter: ['class']
    });
  }

  if (!window.__novaMelhoriaGridResizeBound__) {
    window.addEventListener(
      'resize',
      function () {
        if (isMobile()) patchNovaMelhoriaGrids();
      },
      { passive: true }
    );

    window.__novaMelhoriaGridResizeBound__ = true;
  }

  /* ── 6. FIX: inputs com font-size < 16px causam zoom iOS ── */

  function fixIOSZoom() {
    if (!isMobile()) return;

    document.querySelectorAll('input, select, textarea').forEach(function (el) {
      const computed = window.getComputedStyle(el);
      const fs = parseFloat(computed.fontSize);
      if (!Number.isNaN(fs) && fs < 16) {
        el.style.fontSize = '16px';
      }
    });
  }

  fixIOSZoom();

  if (!document.documentElement.dataset.fixIosZoomBound) {
    document.addEventListener('navigated', fixIOSZoom);
    document.documentElement.dataset.fixIosZoomBound = 'true';
  }
})();

function clearAnalyticsFilters() {
  const analyticsModal = document.getElementById('ag-modal-overlay') || document.querySelector('.ag-modal-overlay');
  if (!analyticsModal) return;

  const selects = analyticsModal.querySelectorAll('.ag-filter-bar select');
  selects.forEach(select => {
    select.selectedIndex = 0;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

function getAnalyticsModalTitle() {
  const titleEl = document.querySelector('.ag-modal-title');
  return titleEl ? titleEl.textContent.trim() : 'Analytics';
}

function getAnalyticsVisibleData() {
  const analyticsModal = document.getElementById('ag-modal-overlay') || document.querySelector('.ag-modal-overlay');
  if (!analyticsModal) return [];

  const rows = [];
  const tables = analyticsModal.querySelectorAll('table');

  tables.forEach((table, tableIndex) => {
    const title =
      table.closest('.chart-card, .data-table-wrap, .ag-section')?.querySelector('.chart-title, .table-title, .ag-section-title')
        ?.textContent?.trim() || `Bloco ${tableIndex + 1}`;

    const headers = Array.from(table.querySelectorAll('thead th')).map(th => th.textContent.trim());
    const bodyRows = Array.from(table.querySelectorAll('tbody tr'))
      .map(tr => Array.from(tr.querySelectorAll('td')).map(td => td.innerText.trim()))
      .filter(row => row.some(cell => cell));

    if (headers.length || bodyRows.length) {
      rows.push({ title, headers, bodyRows });
    }
  });

  return rows;
}

function exportAnalyticsPDF() {
  exportarAgAnalise();
}

const AG_EXPORT_MAP = {
  roi: [
    { id: 'chart-roi-acumulado', titulo: 'ROI Acumulado no Tempo' },
    { id: 'chart-roi-top10', titulo: 'Top 10 Maiores Economias' },
    { id: 'chart-scatter-centro', titulo: 'Scatter: Volume × Economia por Centro' },
    { id: 'chart-roi-faixa', titulo: 'Distribuição por Faixa de ROI' },
    { id: 'chart-roi-classe', titulo: 'ROI Médio por Classe Primária' },
    { id: 'chart-eficiencia-colab', titulo: 'Eficiência por Colaborador — Top 10' }
  ],
  processo: [
    { id: 'chart-pareto', titulo: 'Análise de Pareto' },
    { id: 'chart-conversao', titulo: 'Taxa de Conversão Mensal' },
    { id: 'chart-abc', titulo: 'Curva ABC por Centro Fabril' },
    { id: 'chart-secundaria', titulo: 'Melhorias por Classe Secundária' }
  ],
  pessoas: [
    { id: 'chart-produtividade', titulo: 'Produtividade por Colaborador' },
    { id: 'chart-top-volume', titulo: 'Top 10 por Volume de Melhorias' },
    { id: 'chart-diasemana', titulo: 'Melhorias por Dia da Semana' }
  ]
};

function waitForAgCharts(ids, timeout = 4000) {
  return new Promise((resolve) => {
    const start = Date.now();

    function check() {
      const charts = ids
        .map(({ id, titulo }) => {
          const canvas = document.getElementById(id);
          return canvas ? { canvas, titulo, id } : null;
        })
        .filter(Boolean)
        .filter(item => {
          const rect = item.canvas.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        });

      if (charts.length === ids.length) {
        resolve(charts);
        return;
      }

      if (Date.now() - start >= timeout) {
        resolve(charts);
        return;
      }

      requestAnimationFrame(check);
    }

    check();
  });
}

async function exportarAgAnalise() {
  const grupo = getAgCurrentGrupo();
  const titulo = document.getElementById('ag-modal-title')?.textContent?.trim() || 'Analytics';

  if (!grupo || !AG_EXPORT_MAP[grupo]) {
    toast('Grupo de análise não identificado para exportação', 'warning');
    return;
  }

  if (!window.jspdf || !window.jspdf.jsPDF) {
    toast('Biblioteca PDF não carregada', 'warning');
    return;
  }

  const mapaGraficos = AG_EXPORT_MAP[grupo];
  const graficos = await waitForAgCharts(mapaGraficos, 5000);

  if (!graficos.length) {
    toast('Nenhum dado disponível para exportar', 'warning');
    return;
  }

  try {
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF('p', 'mm', 'a4');

    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const margin = 12;
    const usableWidth = pageWidth - margin * 2;
    let y = 18;

    const selCentro = document.getElementById('ag-filter-centro');
    const selAno = document.getElementById('ag-filter-ano');
    const selMes = document.getElementById('ag-filter-mes');

    const centroLabel = selCentro?.selectedOptions?.[0]?.textContent?.trim() || 'Todos os Centros';
    const anoLabel = selAno?.selectedOptions?.[0]?.textContent?.trim() || 'Todos os Anos';
    const mesLabel = selMes?.selectedOptions?.[0]?.textContent?.trim() || 'Todos os Meses';

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(14);
    pdf.text(`Relatório Analytics — ${titulo}`, margin, y);
    y += 8;

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10);
    pdf.text(`Gerado em: ${new Date().toLocaleString('pt-BR')}`, margin, y);
    y += 6;
    pdf.text(`Filtros ativos: ${centroLabel} • ${anoLabel} • ${mesLabel}`, margin, y);
    y += 10;

    for (const graficoRef of mapaGraficos) {
      const item = graficos.find(g => g.id === graficoRef.id);
      if (!item) continue;

      const { canvas, titulo: tituloGrafico } = item;

      const imgData = canvas.toDataURL('image/png', 1.0);
      const imgWidth = usableWidth;
      const imgHeight = (canvas.height * imgWidth) / canvas.width;

      if (y + 8 + imgHeight > pageHeight - margin) {
        pdf.addPage();
        y = margin;
      }

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(11);
      pdf.text(tituloGrafico, margin, y);
      y += 6;

      pdf.addImage(imgData, 'PNG', margin, y, imgWidth, imgHeight);
      y += imgHeight + 10;
    }

    pdf.save(`${titulo.toLowerCase().replace(/[^\w]+/g, '_')}.pdf`);
    toast('PDF exportado com sucesso', 'success');
  } catch (error) {
    console.error('Erro ao exportar Analytics:', error);
    toast('Erro ao exportar os gráficos', 'error');
  }
}