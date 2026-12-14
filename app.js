'use strict';

/* ==========================================================================
   VaultFlow - Stage 1 (Core Vault)
   ========================================================================== */

const STORAGE_KEY = 'vaultflow_data_v1';
const RECURRING_KEY = 'vaultflow_recurring_v1';
const ACCOUNTS_KEY = 'vaultflow_accounts_v1';
const NOTIFICATIONS_READ_KEY = 'vaultflow_notifications_read_v1';
const AUTH_USERS_KEY = 'vaultflow_users';
const AUTH_SESSION_KEY = 'vaultflow_session';
const AUTH_INITIALIZED_KEY = 'vaultflow_auth_initialized';
const DEMO_EMAIL = 'umut@vaultflow.local';
const DEMO_LOGIN_SALT = '7661756c74666c6f772d64656d6f2d31';
const DEMO_LOGIN_HASH = '065b16da65538d332f4dfa833d76983f7941d2ebdf640798379f6f288e9affe8';
const DEFAULT_CATEGORY = 'Diğer';

/** Category registry: display name -> icon + accent color */
const CATEGORIES = {
  'Maaş': { icon: 'lucide:briefcase', color: '#10B981' },
  'Freelance/Ek Gelir': { icon: 'lucide:laptop', color: '#0F766E' },
  'Kira & Aidat': { icon: 'lucide:home', color: '#F97316' },
  'Kira & Sabit': { icon: 'lucide:house', color: '#EA580C' },
  'Market & Gıda': { icon: 'lucide:shopping-cart', color: '#10B981' },
  'Eğlence & Sosyal': { icon: 'lucide:party-popper', color: '#F97316' },
  'Faturalar': { icon: 'lucide:zap', color: '#0F3D36' },
  'Ulaşım': { icon: 'lucide:bus', color: '#34D399' },
  'Teknoloji & Abonelik': { icon: 'lucide:cpu', color: '#059669' },
  'Yatırım': { icon: 'lucide:trending-up', color: '#0F766E' },
  'Diğer': { icon: 'lucide:ellipsis', color: '#94A3B8' }
};

/* ---------- Utilities ---------- */
const moneyFormatter = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 2 });
const percentFormatter = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const pad = (n) => String(n).padStart(2, '0');
const toISODate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const formatDate = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' });
};
const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));
const generateId = () => (window.crypto && crypto.randomUUID
  ? crypto.randomUUID()
  : `tx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
const csvCell = (value) => `"${String(value).replace(/"/g, '""')}"`;
const readStoredJSON = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch (error) {
    console.warn(`VaultFlow: ${key} could not be read.`, error);
    return fallback;
  }
};
const writeStoredJSON = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.warn(`VaultFlow: ${key} could not be saved.`, error);
    return false;
  }
};
const bytesToHex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const hexToBytes = (hex) => new Uint8Array(hex.match(/.{2}/g).map((byte) => parseInt(byte, 16)));
const createPasswordSalt = () => {
  const salt = new Uint8Array(16);
  window.crypto.getRandomValues(salt);
  return bytesToHex(salt);
};
const derivePasswordHash = async (password, saltHex) => {
  if (!window.crypto?.subtle || !window.crypto?.getRandomValues) {
    throw new Error('Şifre güvenliği için Web Crypto destekli güvenli bir bağlantı kullanın.');
  }
  const key = await window.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await window.crypto.subtle.deriveBits({
    name: 'PBKDF2',
    salt: hexToBytes(saltHex),
    iterations: 120000,
    hash: 'SHA-256'
  }, key, 256);
  return bytesToHex(new Uint8Array(bits));
};
const DEFAULT_ACCOUNTS = [
  { id: 'account-main', name: 'Ana Vadesiz TL', currency: 'TRY', icon: 'lucide:wallet', color: '#0F3D36' },
  { id: 'account-savings', name: 'USD Birikim', currency: 'USD', icon: 'lucide:piggy-bank', color: '#10B981' },
  { id: 'account-investment', name: 'Yatırım Portföyü', currency: 'TRY', icon: 'lucide:chart-no-axes-combined', color: '#0F766E' },
  { id: 'account-card', name: 'Kredi Kartı', currency: 'TRY', icon: 'lucide:credit-card', color: '#F97316' }
];

class AccountStore {
  constructor() {
    const saved = readStoredJSON(ACCOUNTS_KEY, null);
    this.items = Array.isArray(saved)
      ? saved.filter((account) => account && typeof account === 'object').map((account) => ({
        id: String(account.id || generateId()),
        name: String(account.name === 'Birikim Kasası' && account.id === 'account-savings' ? 'USD Birikim' : account.name || 'Hesap').trim().slice(0, 32),
        currency: ['TRY', 'USD', 'EUR'].includes(account.currency) ? account.currency : account.id === 'account-savings' ? 'USD' : 'TRY',
        icon: String(account.icon || 'lucide:wallet'),
        color: String(account.color || '#0F3D36')
      }))
      : DEFAULT_ACCOUNTS.map((account) => ({ ...account }));
    if (saved === null) writeStoredJSON(ACCOUNTS_KEY, this.items);
  }

  add(name, currency = 'TRY') {
    const account = {
      id: generateId(),
      name: name.trim().slice(0, 32),
      currency: ['TRY', 'USD', 'EUR'].includes(currency) ? currency : 'TRY',
      icon: 'lucide:wallet-cards',
      color: '#10B981'
    };
    const next = [...this.items, account];
    if (!writeStoredJSON(ACCOUNTS_KEY, next)) return false;
    this.items = next;
    return true;
  }
}

class RecurringStore {
  constructor() {
    const saved = readStoredJSON(RECURRING_KEY, []);
    this.items = Array.isArray(saved) ? saved.filter((item) => item && typeof item === 'object').map((item) => ({
      id: String(item.id || generateId()),
      type: item.type === 'income' ? 'income' : 'expense',
      description: String(item.description || '').trim().slice(0, 80),
      category: String(item.category || DEFAULT_CATEGORY),
      amount: Number(item.amount) || 0,
      day: Math.min(31, Math.max(1, Math.trunc(Number(item.day) || 1))),
      auto: Boolean(item.auto),
      active: item.active !== false,
      lastAppliedMonth: typeof item.lastAppliedMonth === 'string' ? item.lastAppliedMonth : '',
      createdAt: Number(item.createdAt) || Date.now()
    })).filter((item) => item.description && item.amount > 0) : [];
  }

  write(items) {
    if (!writeStoredJSON(RECURRING_KEY, items)) return false;
    this.items = items;
    return true;
  }
}

/* ==========================================================================
   TransactionStore: persistence + CRUD
   ========================================================================== */
class TransactionStore {
  constructor(key) {
    this.key = key;
    this.items = this.load();
  }

  /** Builds 8 realistic sample transactions dated within the current month */
  static buildSeed() {
    const now = new Date();
    const dayOfMonth = (n) => toISODate(new Date(now.getFullYear(), now.getMonth(), Math.min(n, now.getDate())));
    const rows = [
      ['income', 'Aylık maaş yatışı', 'Maaş', 42500, 1],
      ['expense', 'Ev kirası ve site aidatı', 'Kira & Aidat', 14500, 2],
      ['expense', 'Haftalık market alışverişi', 'Market & Gıda', 3240.75, 4],
      ['expense', 'Elektrik ve doğalgaz faturası', 'Faturalar', 1865.4, 6],
      ['expense', 'Aylık İstanbulkart yüklemesi', 'Ulaşım', 1250, 8],
      ['expense', 'Netflix, Spotify ve iCloud', 'Teknoloji & Abonelik', 489.9, 10],
      ['income', 'Web sitesi tasarım projesi', 'Freelance/Ek Gelir', 8750, 12],
      ['expense', 'Aylık BIST fon alımı', 'Yatırım', 5000, 15]
    ];
    return rows.map(([type, description, category, amount, day], index) => ({
      id: generateId(), type, description, category, amount, date: dayOfMonth(day), createdAt: Date.now() + index
    }));
  }

  load() {
    try {
      const raw = localStorage.getItem(this.key);
      if (raw !== null) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (error) {
      console.warn('VaultFlow: stored data could not be read, restoring sample data.', error);
    }
    const seed = TransactionStore.buildSeed();
    this.persist(seed);
    return seed;
  }

  persist(items = this.items) {
    try {
      localStorage.setItem(this.key, JSON.stringify(items));
      return true;
    } catch (error) {
      console.warn('VaultFlow: data could not be saved.', error);
      return false;
    }
  }

  add(transaction) {
    const record = { id: generateId(), createdAt: Date.now(), ...transaction };
    this.items.push(record);
    if (!this.persist()) {
      this.items.pop();
      return null;
    }
    return record;
  }

  remove(id) {
    const next = this.items.filter((t) => t.id !== id);
    if (next.length === this.items.length) return false;
    if (!this.persist(next)) return false;
    this.items = next;
    return true;
  }
}

/* ==========================================================================
   VaultFlowApp: UI controller
   ========================================================================== */
class VaultFlowApp {
  constructor() {
    this.store = new TransactionStore(STORAGE_KEY);
    this.accounts = new AccountStore();
    this.recurring = new RecurringStore();
    this.state = {
      type: 'expense', filter: 'all', category: 'all', query: '', activityFilter: 'all',
      dashboardQuery: '', dashboardFilter: 'all', dashboardCategory: 'all'
    };
    this.selectedDate = toISODate(new Date());
    this.calendarDateFilter = false;
    this.savingsPeriod = 'monthly';
    this.authUsers = [];
    this.currentUser = null;
    this.authReturnFocus = null;
    this.dom = {
      balance: document.getElementById('kpi-balance'),
      income: document.getElementById('kpi-income'),
      expense: document.getElementById('kpi-expense'),
      cockpitBalance: document.getElementById('cockpit-balance'),
      cockpitIncome: document.getElementById('cockpit-income'),
      cockpitExpense: document.getElementById('cockpit-expense'),
      rate: document.getElementById('kpi-savings-rate'),
      bar: document.getElementById('savings-bar'),
      meter: document.getElementById('savings-meter'),
      health: document.getElementById('savings-health'),
      form: document.getElementById('transaction-form'),
      amount: document.getElementById('tx-amount'),
      description: document.getElementById('tx-description'),
      category: document.getElementById('tx-category'),
      date: document.getElementById('tx-date'),
      typeButtons: document.querySelectorAll('.type-btn'),
      pills: document.querySelectorAll('.pill'),
      categoryFilter: document.getElementById('category-filter'),
      searchInputs: document.querySelectorAll('.js-search'),
      list: document.getElementById('transaction-list'),
      count: document.getElementById('result-count'),
      exportBtn: document.getElementById('export-csv-btn'),
      themeToggle: document.getElementById('theme-toggle'),
      themeToggleIcon: document.getElementById('theme-toggle-icon'),
      themeToggleLabel: document.getElementById('theme-toggle-label'),
      authBackdrop: document.getElementById('auth-backdrop'),
      authModal: document.querySelector('.auth-modal'),
      authClose: document.getElementById('auth-close'),
      authCurrent: document.getElementById('auth-current'),
      authCurrentName: document.getElementById('auth-current-name'),
      authCurrentRole: document.getElementById('auth-current-role'),
      authTabs: document.getElementById('auth-tabs'),
      authLoginForm: document.getElementById('auth-login-form'),
      authRegisterForm: document.getElementById('auth-register-form'),
      authResetForm: document.getElementById('auth-reset-form'),
      authLoginEmail: document.getElementById('auth-login-email'),
      authLoginPassword: document.getElementById('auth-login-password'),
      authRemember: document.getElementById('auth-remember'),
      authRegisterName: document.getElementById('auth-register-name'),
      authRegisterEmail: document.getElementById('auth-register-email'),
      authRegisterPassword: document.getElementById('auth-register-password'),
      authRegisterConfirm: document.getElementById('auth-register-confirm'),
      authRegisterRole: document.getElementById('auth-register-role'),
      authResetEmail: document.getElementById('auth-reset-email'),
      authResetPassword: document.getElementById('auth-reset-password'),
      authResetConfirm: document.getElementById('auth-reset-confirm'),
      authDemoLogin: document.getElementById('auth-demo-login'),
      authLogout: document.getElementById('auth-logout-btn'),
      authOpenButtons: document.querySelectorAll('[data-auth-open]'),
      profileLogout: document.getElementById('profile-logout-btn'),
      toasts: document.getElementById('toast-stack'),
      welcomeGreeting: document.getElementById('welcome-greeting'),
      welcomeSummary: document.getElementById('welcome-summary'),
      dashboardHeroNetWorth: document.getElementById('dashboard-hero-networth'),
      dashboardHeroSavings: document.getElementById('dashboard-hero-savings'),
      dashboardKpiNetWorth: document.getElementById('dashboard-kpi-networth'),
      dashboardNetChange: document.getElementById('dashboard-kpi-net-change'),
      dashboardKpiIncome: document.getElementById('dashboard-kpi-income'),
      dashboardIncomeTarget: document.getElementById('dashboard-income-target'),
      dashboardIncomeMeter: document.getElementById('dashboard-income-meter'),
      dashboardKpiExpense: document.getElementById('dashboard-kpi-expense'),
      dashboardExpenseChange: document.getElementById('dashboard-expense-change'),
      dashboardExpenseComparison: document.getElementById('dashboard-expense-comparison'),
      dashboardKpiLiquid: document.getElementById('dashboard-kpi-liquid'),
      dashboardLiquidityRatio: document.getElementById('dashboard-liquidity-ratio'),
      dashboardLiquidityCaption: document.getElementById('dashboard-liquidity-caption'),
      dashboardInvestedCaption: document.getElementById('dashboard-invested-caption'),
      dashboardCardLimit: document.getElementById('dashboard-card-limit'),
      dashboardCardLimitBar: document.getElementById('dashboard-card-limit-bar'),
      dashboardCategoryList: document.getElementById('dashboard-category-list'),
      dashboardGoalList: document.getElementById('dashboard-goal-list'),
      dashboardUpcomingList: document.getElementById('dashboard-upcoming-list'),
      dashboardInsightList: document.getElementById('dashboard-insight-list'),
      dashboardBudgetScore: document.getElementById('dashboard-budget-score'),
      dashboardBudgetMeter: document.getElementById('dashboard-budget-meter'),
      dashboardBudgetSummary: document.getElementById('dashboard-budget-summary'),
      dashboardSavingsAdvice: document.getElementById('dashboard-savings-advice'),
      dashboardHistorySearch: document.getElementById('dashboard-history-search'),
      dashboardHistoryFilter: document.getElementById('dashboard-history-filter'),
      dashboardCategoryFilter: document.getElementById('dashboard-category-filter'),
      dashboardRecentTransactions: document.getElementById('dashboard-recent-transactions'),
      accountAvatars: document.getElementById('account-avatars'),
      heroQuickAdd: document.getElementById('hero-quick-add'),
      heroExport: document.getElementById('hero-export'),
      bentoRate: document.getElementById('bento-savings-rate'),
      bentoSummary: document.getElementById('bento-savings-summary'),
      dashboardActiveRate: document.getElementById('dashboard-active-rate'),
      dashboardIncome: document.getElementById('dashboard-income'),
      dashboardSavings: document.getElementById('dashboard-savings'),
      tickbar: document.getElementById('savings-tickbar'),
      completedGoals: document.getElementById('bento-goals-completed'),
      activeBudget: document.getElementById('bento-active-budget'),
      spendingBars: document.getElementById('vertical-spending-bars'),
      activityList: document.getElementById('activity-list'),
      activityTabs: document.querySelectorAll('[data-activity-filter]'),
      calendarMonth: document.getElementById('calendar-month-label'),
      calendarDays: document.getElementById('calendar-days'),
      calendarPrev: document.getElementById('calendar-prev'),
      calendarNext: document.getElementById('calendar-next'),
      savingsPeriodButtons: document.querySelectorAll('[data-savings-period]'),
      profileNetWorth: document.getElementById('profile-net-worth'),
      profileSavingsScore: document.getElementById('profile-savings-score'),
      profileAutomationCount: document.getElementById('profile-automation-count'),
      profileAccountCount: document.getElementById('profile-account-count'),
      profileName: document.getElementById('profile-name'),
      profileRole: document.getElementById('profile-role'),
      profileRoleBadge: document.getElementById('profile-role-badge'),
      profileGoalStatus: document.getElementById('profile-goal-status'),
      accountMembers: document.getElementById('account-members'),
      accountAddToggle: document.getElementById('account-add-toggle'),
      accountAddForm: document.getElementById('account-add-form'),
      accountNewName: document.getElementById('account-new-name'),
      accountNewCurrency: document.getElementById('account-new-currency'),
      recurringForm: document.getElementById('recurring-form'),
      recurringName: document.getElementById('recurring-name'),
      recurringAmount: document.getElementById('recurring-amount'),
      recurringType: document.getElementById('recurring-type'),
      recurringCategory: document.getElementById('recurring-category'),
      recurringDay: document.getElementById('recurring-day'),
      recurringAuto: document.getElementById('recurring-auto'),
      recurringList: document.getElementById('recurring-list'),
      recurringIncome: document.getElementById('recurring-income-total'),
      recurringExpense: document.getElementById('recurring-expense-total'),
      recurringNet: document.getElementById('recurring-net-total'),
      recurringCount: document.getElementById('recurring-active-count'),
      notificationList: document.getElementById('profile-notification-list'),
      markNotificationsRead: document.getElementById('mark-notifications-read'),
      notificationButtons: document.querySelectorAll('#rail-notif-btn, #topbar-notif-btn'),
      notificationCounts: document.querySelectorAll('#rail-notif-count, #rail-profile-notif-count, #topbar-notif-count')
    };
    this.currentNotifications = [];
  }

  init() {
    this.initTheme();
    this.initAuth();
    this.populateCategories();
    this.populateRecurringCategories();
    if (this.dom.date) this.dom.date.value = toISODate(new Date());
    this.bindEvents();
    const refreshFromStorage = () => {
      try {
        const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
        if (Array.isArray(parsed)) this.store.items = parsed;
        this.render();
      } catch (error) {
        console.warn('VaultFlow: live transaction data could not be refreshed.', error);
      }
    };
    document.addEventListener('vaultflow:updated', (event) => {
      const key = event.detail?.key;
      if (key === STORAGE_KEY) refreshFromStorage();
      else if ([RECURRING_KEY, ACCOUNTS_KEY, 'vaultflow_goals', 'vaultflow_budgets', 'vaultflow_portfolio_v1', 'vaultflow_bills_v1', NOTIFICATIONS_READ_KEY].includes(key)) {
        this.refreshModuleStorage(key);
      }
    });
    document.addEventListener('vaultflow:modules-changed', () => {
      this.renderBento();
      this.renderProfile();
      this.renderHero();
      this.renderNotifications();
      this.renderExpandedDashboard();
    });
    window.addEventListener('storage', (event) => {
      if (event.key === STORAGE_KEY) refreshFromStorage();
      if ([RECURRING_KEY, ACCOUNTS_KEY, 'vaultflow_goals', 'vaultflow_budgets', 'vaultflow_portfolio_v1', NOTIFICATIONS_READ_KEY].includes(event.key)) {
        this.refreshModuleStorage(event.key);
      }
      if (event.key === AUTH_USERS_KEY) this.refreshAuthUsers();
      if (event.key === AUTH_SESSION_KEY) this.handleAuthStorageEvent(event);
    });
    this.render();
    this.processAutomaticRecurring();
  }

  initAuth() {
    try {
      const rawUsers = localStorage.getItem(AUTH_USERS_KEY);
      const users = rawUsers === null ? [] : JSON.parse(rawUsers);
      if (!Array.isArray(users)) throw new Error('Kullanıcı kayıtları geçersiz biçimde saklanmış.');
      this.authUsers = users.filter((user) => user && typeof user === 'object'
        && typeof user.id === 'string' && typeof user.email === 'string' && typeof user.name === 'string');

      let usersChanged = false;
      let demoUser = this.authUsers.find((user) => user.email.toLowerCase() === DEMO_EMAIL);
      if (!demoUser) {
        demoUser = {
          id: 'vaultflow-demo-developer',
          name: 'Umut Ergün',
          email: DEMO_EMAIL,
          role: 'developer',
          isDemo: true,
          passwordSalt: DEMO_LOGIN_SALT,
          passwordHash: DEMO_LOGIN_HASH,
          createdAt: Date.now()
        };
        this.authUsers.push(demoUser);
        usersChanged = true;
      } else if (!demoUser.passwordSalt || !demoUser.passwordHash) {
        demoUser = {
          ...demoUser,
          name: demoUser.isDemo ? 'Umut Ergün' : demoUser.name,
          passwordSalt: DEMO_LOGIN_SALT,
          passwordHash: DEMO_LOGIN_HASH
        };
        this.authUsers = this.authUsers.map((user) => user.id === demoUser.id ? demoUser : user);
        usersChanged = true;
      } else if (demoUser.isDemo && demoUser.name !== 'Umut Ergün') {
        demoUser = { ...demoUser, name: 'Umut Ergün' };
        this.authUsers = this.authUsers.map((user) => user.id === demoUser.id ? demoUser : user);
        usersChanged = true;
      }
      if (usersChanged && !writeStoredJSON(AUTH_USERS_KEY, this.authUsers)) {
        throw new Error('Demo kullanıcı bilgileri kaydedilemedi.');
      }

      const initialized = localStorage.getItem(AUTH_INITIALIZED_KEY) === 'true';
      const savedSession = this.readAuthSession();
      this.currentUser = savedSession
        ? this.authUsers.find((user) => user.id === savedSession.userId) || null
        : null;

      if (!this.currentUser && !initialized) {
        this.currentUser = demoUser;
        if (!this.saveAuthSession(demoUser, true)) throw new Error('Varsayılan oturum kaydedilemedi.');
      }
      localStorage.setItem(AUTH_INITIALIZED_KEY, 'true');
      this.updateAuthUI();
      if (!this.currentUser) this.openAuth('login');
    } catch (error) {
      console.warn('VaultFlow: local account initialization failed.', error);
      this.currentUser = null;
      this.updateAuthUI();
      this.toast(error.message || 'Hesap bilgileri yüklenemedi.', 'error');
      this.openAuth('login');
    }
  }

  readAuthSession() {
    for (const storage of [localStorage, sessionStorage]) {
      try {
        const raw = storage.getItem(AUTH_SESSION_KEY);
        if (!raw) continue;
        const session = JSON.parse(raw);
        if (session && typeof session.userId === 'string') return session;
      } catch (error) {
        console.warn('VaultFlow: saved session could not be read.', error);
      }
    }
    return null;
  }

  saveAuthSession(user, remember) {
    try {
      localStorage.removeItem(AUTH_SESSION_KEY);
    } catch (error) {
      console.warn('VaultFlow: previous session could not be cleared.', error);
      return false;
    }
    try {
      sessionStorage.removeItem(AUTH_SESSION_KEY);
    } catch (error) {
      console.warn('VaultFlow: tab session could not be cleared.', error);
      if (!remember) return false;
    }
    try {
      (remember ? localStorage : sessionStorage).setItem(AUTH_SESSION_KEY, JSON.stringify({ userId: user.id }));
      return true;
    } catch (error) {
      console.warn('VaultFlow: session could not be saved.', error);
      return false;
    }
  }

  authRoleLabel(user) {
    return user?.role === 'developer' ? 'Developer / Admin · PRO' : 'Bireysel Kullanıcı';
  }

  authInitials(name) {
    return String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2)
      .map((part) => Array.from(part)[0] || '').join('').toLocaleUpperCase('tr-TR') || '—';
  }

  updateAuthUI() {
    const user = this.currentUser;
    const name = user?.name || 'Giriş Yap';
    const initials = this.authInitials(user?.name);
    const roleLabel = user ? this.authRoleLabel(user) : 'Oturum açılmadı';
    const badge = user?.role === 'developer' ? 'PRO' : 'BİREYSEL';
    const setText = (id, value) => {
      const element = document.getElementById(id);
      if (element) element.textContent = value;
    };

    ['rail-avatar-initials', 'topbar-user-initials', 'profile-avatar-initials'].forEach((id) => setText(id, initials));
    setText('topbar-user-name', name);
    setText('topbar-user-role', roleLabel);
    setText('topbar-user-badge', badge);
    setText('rail-user-role', badge);
    setText('profile-name', name);
    setText('profile-role', `${roleLabel} · Finans Kokpiti`);
    setText('profile-role-badge', badge);
    setText('profile-plan-title', user?.role === 'developer' ? 'Pro Plan · Finansal Yetenekler' : 'Bireysel Plan');
    setText('profile-plan-status', user?.role === 'developer' ? 'AKTİF' : 'TEMEL');
    setText('auth-current-name', name);
    setText('auth-current-role', roleLabel);

    const topbarProfile = document.getElementById('topbar-profile');
    const railAvatar = document.querySelector('.rail-avatar');
    const railProfile = document.querySelector('.rail-profile');
    topbarProfile?.setAttribute('aria-label', user ? `${name} · ${roleLabel} hesap ve oturum bilgileri` : 'Giriş yap');
    railAvatar?.setAttribute('aria-label', user ? `${name} · ${roleLabel} hesap ve oturum bilgileri` : 'Giriş yap');
    railProfile?.setAttribute('data-tip', user ? `Hesap ve oturum · ${name} · ${roleLabel}` : 'Oturum açılmadı · Hesap ve oturum');
    if (this.dom.authCurrent) this.dom.authCurrent.hidden = !user;
    if (this.dom.authClose) this.dom.authClose.hidden = !user;
    if (this.dom.profileLogout) this.dom.profileLogout.disabled = !user;
  }

  setAuthMessage(id, message, success = false) {
    const element = document.getElementById(id);
    if (!element) return;
    element.textContent = message;
    element.classList.toggle('success', success);
  }

  clearAuthMessages() {
    ['auth-login-message', 'auth-register-message', 'auth-reset-message'].forEach((id) => this.setAuthMessage(id, ''));
  }

  showAuthPanel(panel) {
    const nextPanel = ['login', 'register', 'reset'].includes(panel) ? panel : 'login';
    document.querySelectorAll('[data-auth-panel]').forEach((form) => {
      form.hidden = form.dataset.authPanel !== nextPanel;
    });
    document.querySelectorAll('.auth-tab[data-auth-view]').forEach((tab) => {
      const active = tab.dataset.authView === nextPanel;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    if (this.dom.authTabs) this.dom.authTabs.hidden = nextPanel === 'reset';
    const title = document.getElementById('auth-title');
    const subtitle = document.getElementById('auth-subtitle');
    if (title) title.textContent = nextPanel === 'register' ? 'Yeni hesap oluştur'
      : nextPanel === 'reset' ? 'Şifreni yenile' : 'Hesabına giriş yap';
    if (subtitle) subtitle.textContent = nextPanel === 'register' ? 'VaultFlow çalışma alanını birkaç adımda oluştur.'
      : nextPanel === 'reset' ? 'E-posta adresini ve yeni şifreni gir.'
        : 'Finansal çalışma alanına güvenle devam et.';
    this.clearAuthMessages();
    const focusId = nextPanel === 'register' ? 'auth-register-name'
      : nextPanel === 'reset' ? 'auth-reset-email' : 'auth-login-email';
    requestAnimationFrame(() => document.getElementById(focusId)?.focus());
  }

  openAuth(panel = 'login') {
    if (!this.dom.authBackdrop) return;
    if (!this.dom.authBackdrop.classList.contains('open')) this.authReturnFocus = document.activeElement;
    this.showAuthPanel(panel);
    this.dom.authBackdrop.removeAttribute('inert');
    this.dom.authBackdrop.classList.add('open');
    this.dom.authBackdrop.setAttribute('aria-hidden', 'false');
    document.body.classList.add('auth-open');
  }

  closeAuth() {
    if (!this.currentUser || !this.dom.authBackdrop) return;
    this.dom.authBackdrop.classList.remove('open');
    this.dom.authBackdrop.setAttribute('aria-hidden', 'true');
    this.dom.authBackdrop.setAttribute('inert', '');
    document.body.classList.remove('auth-open');
    if (this.authReturnFocus?.isConnected) this.authReturnFocus.focus();
  }

  async completeAuth(user, remember) {
    if (!this.saveAuthSession(user, remember)) {
      this.setAuthMessage('auth-login-message', 'Oturum bu tarayıcıda saklanamadı.');
      this.setAuthMessage('auth-register-message', 'Oturum bu tarayıcıda saklanamadı.');
      return false;
    }
    this.currentUser = user;
    this.updateAuthUI();
    this.closeAuth();
    this.toast(`Hoş geldin, ${user.name}.`, 'success');
    return true;
  }

  async handleAuthLogin(event) {
    event.preventDefault();
    const login = this.dom.authLoginEmail?.value.trim().toLowerCase() || '';
    const email = ['umut', 'umut@vaultflow.app', DEMO_EMAIL].includes(login) ? DEMO_EMAIL : login;
    const password = this.dom.authLoginPassword?.value || '';
    const user = this.authUsers.find((entry) => entry.email.toLowerCase() === email);
    if (!email || !password) {
      this.setAuthMessage('auth-login-message', 'E-posta ve şifre alanlarını doldurun.');
      return;
    }
    if (!user?.passwordHash || !user.passwordSalt) {
      this.setAuthMessage('auth-login-message', 'Giriş bilgileri eşleşmedi. Demo hesabı için hızlı girişi kullanın.');
      return;
    }
    const submit = this.dom.authLoginForm.querySelector('[type="submit"]');
    if (submit) submit.disabled = true;
    try {
      const hash = await derivePasswordHash(password, user.passwordSalt);
      if (hash !== user.passwordHash) {
        this.setAuthMessage('auth-login-message', 'E-posta veya şifre hatalı.');
        return;
      }
      await this.completeAuth(user, Boolean(this.dom.authRemember?.checked));
    } catch (error) {
      console.warn('VaultFlow: sign-in failed.', error);
      this.setAuthMessage('auth-login-message', error.message || 'Giriş yapılamadı.');
    } finally {
      if (submit) submit.disabled = false;
    }
  }

  async handleAuthRegister(event) {
    event.preventDefault();
    const name = this.dom.authRegisterName?.value.trim() || '';
    const email = this.dom.authRegisterEmail?.value.trim().toLowerCase() || '';
    const password = this.dom.authRegisterPassword?.value || '';
    const confirm = this.dom.authRegisterConfirm?.value || '';
    const role = this.dom.authRegisterRole?.value === 'developer' ? 'developer' : 'individual';
    if (!name || !email || !password || !confirm) {
      this.setAuthMessage('auth-register-message', 'Tüm alanları doldurun.');
      return;
    }
    if (password.length < 8) {
      this.setAuthMessage('auth-register-message', 'Şifre en az 8 karakter olmalı.');
      return;
    }
    if (password !== confirm) {
      this.setAuthMessage('auth-register-message', 'Şifreler eşleşmiyor.');
      return;
    }
    if (this.authUsers.some((user) => user.email.toLowerCase() === email)) {
      this.setAuthMessage('auth-register-message', 'Bu e-posta adresiyle zaten hesap var.');
      return;
    }

    const submit = this.dom.authRegisterForm.querySelector('[type="submit"]');
    if (submit) submit.disabled = true;
    try {
      const passwordSalt = createPasswordSalt();
      const passwordHash = await derivePasswordHash(password, passwordSalt);
      const user = {
        id: generateId(),
        name: name.slice(0, 70),
        email,
        role,
        passwordSalt,
        passwordHash,
        createdAt: Date.now()
      };
      const nextUsers = [...this.authUsers, user];
      if (!writeStoredJSON(AUTH_USERS_KEY, nextUsers)) {
        this.setAuthMessage('auth-register-message', 'Kullanıcı kaydedilemedi; tarayıcı depolama alanını kontrol edin.');
        return;
      }
      this.authUsers = nextUsers;
      if (!await this.completeAuth(user, true)) return;
      this.dom.authRegisterForm.reset();
    } catch (error) {
      console.warn('VaultFlow: registration failed.', error);
      this.setAuthMessage('auth-register-message', error.message || 'Hesap oluşturulamadı.');
    } finally {
      if (submit) submit.disabled = false;
    }
  }

  async handleAuthReset(event) {
    event.preventDefault();
    const email = this.dom.authResetEmail?.value.trim().toLowerCase() || '';
    const password = this.dom.authResetPassword?.value || '';
    const confirm = this.dom.authResetConfirm?.value || '';
    if (!email || !password || !confirm) {
      this.setAuthMessage('auth-reset-message', 'Tüm alanları doldurun.');
      return;
    }
    if (password.length < 8) {
      this.setAuthMessage('auth-reset-message', 'Yeni şifre en az 8 karakter olmalı.');
      return;
    }
    if (password !== confirm) {
      this.setAuthMessage('auth-reset-message', 'Yeni şifreler eşleşmiyor.');
      return;
    }
    const userIndex = this.authUsers.findIndex((user) => user.email.toLowerCase() === email);
    if (userIndex < 0) {
      this.setAuthMessage('auth-reset-message', 'Bu e-posta adresiyle kayıtlı hesap bulunamadı.');
      return;
    }

    const submit = this.dom.authResetForm.querySelector('[type="submit"]');
    if (submit) submit.disabled = true;
    try {
      const passwordSalt = createPasswordSalt();
      const passwordHash = await derivePasswordHash(password, passwordSalt);
      const nextUsers = this.authUsers.map((user, index) => index === userIndex
        ? { ...user, passwordSalt, passwordHash } : user);
      if (!writeStoredJSON(AUTH_USERS_KEY, nextUsers)) {
        this.setAuthMessage('auth-reset-message', 'Yeni şifre kaydedilemedi.');
        return;
      }
      this.authUsers = nextUsers;
      this.dom.authLoginEmail.value = email;
      this.dom.authResetForm.reset();
      this.showAuthPanel('login');
      this.setAuthMessage('auth-login-message', 'Şifren yenilendi; şimdi giriş yapabilirsin.', true);
    } catch (error) {
      console.warn('VaultFlow: password reset failed.', error);
      this.setAuthMessage('auth-reset-message', error.message || 'Şifre yenilenemedi.');
    } finally {
      if (submit) submit.disabled = false;
    }
  }

  async quickDemoLogin() {
    const user = this.authUsers.find((entry) => entry.email.toLowerCase() === DEMO_EMAIL);
    if (!user) {
      this.setAuthMessage('auth-login-message', 'Demo hesabı bulunamadı.');
      return;
    }
    await this.completeAuth(user, true);
  }

  logout() {
    let storageError = null;
    try {
      localStorage.removeItem(AUTH_SESSION_KEY);
    } catch (error) {
      storageError = error;
    }
    try {
      sessionStorage.removeItem(AUTH_SESSION_KEY);
    } catch (error) {
      storageError ||= error;
    }
    this.currentUser = null;
    this.updateAuthUI();
    this.openAuth('login');
    if (storageError) {
      console.warn('VaultFlow: sign-out could not clear every storage location.', storageError);
      this.toast('Oturum kapatıldı; ancak tarayıcı oturum verilerinin tümü temizlenemedi.', 'error');
    }
  }

  refreshAuthUsers() {
    try {
      const users = JSON.parse(localStorage.getItem(AUTH_USERS_KEY) || '[]');
      if (!Array.isArray(users)) throw new Error('Kullanıcı kayıtları geçersiz.');
      this.authUsers = users.filter((user) => user && typeof user.id === 'string' && typeof user.email === 'string');
      if (this.currentUser) {
        this.currentUser = this.authUsers.find((user) => user.id === this.currentUser.id) || null;
        this.updateAuthUI();
        if (!this.currentUser) this.openAuth('login');
      }
    } catch (error) {
      console.warn('VaultFlow: users could not be synchronized.', error);
      this.toast('Hesaplar diğer sekmeden eşitlenemedi.', 'error');
    }
  }

  handleAuthStorageEvent(event) {
    if (event.newValue === null) {
      try {
        sessionStorage.removeItem(AUTH_SESSION_KEY);
      } catch (error) {
        console.warn('VaultFlow: tab session could not be cleared after sign-out.', error);
      }
      this.currentUser = null;
      this.updateAuthUI();
      this.openAuth('login');
      return;
    }
    try {
      const session = JSON.parse(event.newValue);
      this.currentUser = this.authUsers.find((user) => user.id === session.userId) || null;
      this.updateAuthUI();
      if (this.currentUser) this.closeAuth();
      else this.openAuth('login');
    } catch (error) {
      console.warn('VaultFlow: changed session could not be read.', error);
      this.logout();
    }
  }

  initTheme() {
    let theme = 'dark';
    try {
      const savedTheme = localStorage.getItem('vaultflow_theme');
      if (['dark', 'obsidian', 'light'].includes(savedTheme)) theme = savedTheme;
    } catch (error) {
      console.warn('VaultFlow: saved theme could not be read.', error);
    }

    this.applyTheme(theme);
    this.dom.themeToggle?.addEventListener('click', () => {
      const themes = ['dark', 'obsidian', 'light'];
      const currentIndex = themes.indexOf(document.documentElement.dataset.theme);
      const nextTheme = themes[(currentIndex + 1) % themes.length];
      this.applyTheme(nextTheme, true);
    });
  }

  applyTheme(theme, persist = false) {
    const selectedTheme = ['dark', 'obsidian', 'light'].includes(theme) ? theme : 'dark';
    document.documentElement.dataset.theme = selectedTheme;
    if (this.dom.themeToggleIcon) {
      this.dom.themeToggleIcon.innerHTML = selectedTheme !== 'light'
        ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>'
        : '<path d="M20.2 15.4A8.5 8.5 0 0 1 8.6 3.8 8.5 8.5 0 1 0 20.2 15.4Z"/>';
    }
    if (this.dom.themeToggleLabel) {
      this.dom.themeToggleLabel.textContent = selectedTheme === 'dark' ? 'Obsidyen Altın'
        : selectedTheme === 'obsidian' ? 'Açık Kurumsal' : 'Zümrüt Koyu';
    }
    const nextTheme = selectedTheme === 'dark' ? 'Obsidyen Altın'
      : selectedTheme === 'obsidian' ? 'Açık Kurumsal' : 'Zümrüt Koyu';
    this.dom.themeToggle?.setAttribute('aria-label', `${selectedTheme === 'dark' ? 'Zümrüt Koyu' : selectedTheme === 'obsidian' ? 'Obsidyen Altın' : 'Açık Kurumsal'} tema etkin. ${nextTheme} temaya geç`);
    const themeColors = { dark: '#071110', obsidian: '#11100D', light: '#F3F5F7' };
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColors[selectedTheme]);

    if (persist) {
      try {
        localStorage.setItem('vaultflow_theme', selectedTheme);
      } catch (error) {
        console.warn('VaultFlow: theme preference could not be saved.', error);
      }
    }
    document.dispatchEvent(new CustomEvent('vaultflow:theme-changed', { detail: selectedTheme }));
  }

  populateCategories() {
    const names = Object.keys(CATEGORIES);
    if (this.dom.category) {
      this.dom.category.innerHTML = names.map((n) => `<option value="${escapeHTML(n)}">${escapeHTML(n)}</option>`).join('');
    }
    if (this.dom.categoryFilter) this.dom.categoryFilter.innerHTML = '<option value="all">Tüm Kategoriler</option>'
      + names.map((n) => `<option value="${escapeHTML(n)}">${escapeHTML(n)}</option>`).join('');
    if (this.dom.dashboardCategoryFilter) this.dom.dashboardCategoryFilter.innerHTML = '<option value="all">Tüm kategoriler</option>'
      + names.map((n) => `<option value="${escapeHTML(n)}">${escapeHTML(n)}</option>`).join('');
  }

  populateRecurringCategories() {
    if (!this.dom.recurringCategory) return;
    this.dom.recurringCategory.innerHTML = Object.keys(CATEGORIES)
      .map((name) => `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`).join('');
    this.dom.recurringCategory.value = 'Kira & Aidat';
  }

  bindEvents() {
    this.dom.typeButtons.forEach((btn) => btn.addEventListener('click', () => {
      this.state.type = btn.dataset.type;
      this.dom.typeButtons.forEach((b) => b.classList.toggle('active', b === btn));
      if (this.dom.category) this.dom.category.value = this.state.type === 'income' ? 'Maaş' : 'Market & Gıda';
    }));

    this.dom.form?.addEventListener('submit', (event) => {
      event.preventDefault();
      this.handleSubmit();
    });

    this.dom.pills.forEach((pill) => pill.addEventListener('click', () => {
      this.state.filter = pill.dataset.filter;
      this.dom.pills.forEach((p) => p.classList.toggle('active', p === pill));
      this.renderList();
    }));

    this.dom.categoryFilter?.addEventListener('change', () => {
      this.state.category = this.dom.categoryFilter.value;
      this.renderList();
    });

    this.dom.searchInputs.forEach((input) => input.addEventListener('input', () => {
      this.state.query = input.value;
      this.dom.searchInputs.forEach((other) => { if (other !== input) other.value = input.value; });
      this.renderList();
    }));

    this.dom.list?.addEventListener('click', (event) => {
      const button = event.target?.closest?.('[data-delete]');
      if (button) this.handleDelete(button.dataset.delete);
    });

    this.dom.exportBtn?.addEventListener('click', () => this.exportCSV());
    this.dom.heroQuickAdd?.addEventListener('click', () => document.getElementById('topbar-new-tx')?.click());
    this.dom.heroExport?.addEventListener('click', () => this.dom.exportBtn?.click());
    this.dom.dashboardHistorySearch?.addEventListener('input', () => {
      this.state.dashboardQuery = this.dom.dashboardHistorySearch.value.trim().toLocaleLowerCase('tr-TR');
      this.renderExpandedDashboard();
    });
    this.dom.dashboardHistoryFilter?.addEventListener('change', () => {
      this.state.dashboardFilter = this.dom.dashboardHistoryFilter.value;
      this.renderExpandedDashboard();
    });
    this.dom.dashboardCategoryFilter?.addEventListener('change', () => {
      this.state.dashboardCategory = this.dom.dashboardCategoryFilter.value;
      this.renderExpandedDashboard();
    });
    this.dom.dashboardRecentTransactions?.addEventListener('click', (event) => {
      const button = event.target?.closest?.('[data-dashboard-delete]');
      if (button) this.handleDelete(button.dataset.dashboardDelete);
    });
    this.dom.dashboardIncomeTarget?.addEventListener('change', () => {
      const target = Number(this.dom.dashboardIncomeTarget.value);
      if (!Number.isFinite(target) || target <= 0) {
        this.toast('Aylık gelir hedefi sıfırdan büyük olmalı.', 'error');
        return;
      }
      if (!writeStoredJSON('vaultflow_income_target', target)) {
        this.toast('Gelir hedefi kaydedilemedi.', 'error');
        return;
      }
      this.renderExpandedDashboard();
      this.toast('Aylık gelir hedefi kaydedildi.', 'success');
    });
    this.dom.activityTabs.forEach((button) => button.addEventListener('click', () => {
      this.state.activityFilter = button.dataset.activityFilter || 'all';
      this.dom.activityTabs.forEach((tab) => tab.setAttribute('aria-pressed', String(tab === button)));
      this.renderActivity();
    }));
    this.dom.calendarDays?.addEventListener('click', (event) => {
      const button = event.target?.closest?.('[data-calendar-date]');
      if (!button) return;
      this.selectedDate = button.dataset.calendarDate;
      this.calendarDateFilter = true;
      this.renderCalendar();
      this.renderActivity();
    });
    this.dom.calendarPrev?.addEventListener('click', () => this.shiftCalendarWeek(-7));
    this.dom.calendarNext?.addEventListener('click', () => this.shiftCalendarWeek(7));
    this.dom.savingsPeriodButtons.forEach((button) => button.addEventListener('click', () => {
      this.savingsPeriod = button.dataset.savingsPeriod === 'weekly' ? 'weekly' : 'monthly';
      this.dom.savingsPeriodButtons.forEach((tab) => tab.setAttribute('aria-pressed', String(tab === button)));
      this.renderBento();
    }));
    this.dom.accountAddToggle?.addEventListener('click', () => {
      if (!this.dom.accountAddForm) return;
      this.dom.accountAddForm.hidden = !this.dom.accountAddForm.hidden;
      if (!this.dom.accountAddForm.hidden) this.dom.accountNewName?.focus();
    });
    this.dom.accountAddForm?.addEventListener('submit', (event) => {
      event.preventDefault();
      const name = this.dom.accountNewName?.value.trim();
      if (!name) return;
      if (!this.accounts.add(name, this.dom.accountNewCurrency?.value || 'TRY')) {
        this.toast('Yeni hesap eklenemedi.', 'error');
        return;
      }
      this.dom.accountAddForm.reset();
      this.dom.accountAddForm.hidden = true;
      this.renderProfile();
      this.renderHero();
      this.toast('Hesap eklendi.', 'success');
    });
    this.dom.recurringForm?.addEventListener('submit', (event) => {
      event.preventDefault();
      this.handleRecurringSubmit();
    });
    this.dom.recurringType?.addEventListener('change', () => {
      if (this.dom.recurringCategory) {
        this.dom.recurringCategory.value = this.dom.recurringType.value === 'income' ? 'Maaş' : 'Kira & Aidat';
      }
    });
    this.dom.recurringList?.addEventListener('change', (event) => {
      const input = event.target?.closest?.('[data-recurring-toggle]');
      if (input) this.setRecurringActive(input.dataset.recurringToggle, input.checked);
    });
    this.dom.recurringList?.addEventListener('click', (event) => {
      const button = event.target?.closest?.('[data-recurring-remove]');
      if (button) this.removeRecurring(button.dataset.recurringRemove);
      const applyButton = event.target?.closest?.('[data-recurring-apply]');
      if (applyButton) this.applyRecurringItem(applyButton.dataset.recurringApply);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.processAutomaticRecurring();
    });
    this.dom.notificationButtons.forEach((button) => button.addEventListener('click', () => this.markNotificationsRead()));
    this.dom.markNotificationsRead?.addEventListener('click', () => this.markNotificationsRead());
    this.dom.authOpenButtons.forEach((button) => button.addEventListener('click', () => this.openAuth('login')));
    this.dom.authClose?.addEventListener('click', () => this.closeAuth());
    this.dom.authLogout?.addEventListener('click', () => this.logout());
    this.dom.profileLogout?.addEventListener('click', () => this.logout());
    this.dom.authBackdrop?.addEventListener('click', (event) => {
      if (event.target === this.dom.authBackdrop) this.closeAuth();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.dom.authBackdrop?.classList.contains('open')) this.closeAuth();
    });
    document.querySelectorAll('[data-auth-view]').forEach((button) => button.addEventListener('click', () => {
      if (button.dataset.authView === 'reset' && this.dom.authLoginEmail && this.dom.authResetEmail) {
        this.dom.authResetEmail.value = this.dom.authLoginEmail.value;
      }
      this.showAuthPanel(button.dataset.authView);
    }));
    document.querySelectorAll('[data-password-toggle]').forEach((button) => button.addEventListener('click', () => {
      const input = document.getElementById(button.dataset.passwordToggle);
      if (!input) return;
      const visible = input.type === 'password';
      input.type = visible ? 'text' : 'password';
      button.setAttribute('aria-pressed', String(visible));
      button.setAttribute('aria-label', visible ? 'Şifreyi gizle' : 'Şifreyi göster');
      button.innerHTML = visible
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 3 18 18"/><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.9 5.2A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a16 16 0 0 1-3.1 3.8M6.2 6.2C3.5 8 2 12 2 12s3.5 7 10 7c1.1 0 2.1-.2 3-.5"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
    }));
    this.dom.authLoginForm?.addEventListener('submit', (event) => this.handleAuthLogin(event));
    this.dom.authRegisterForm?.addEventListener('submit', (event) => this.handleAuthRegister(event));
    this.dom.authResetForm?.addEventListener('submit', (event) => this.handleAuthReset(event));
    this.dom.authDemoLogin?.addEventListener('click', () => this.quickDemoLogin());
  }

  /* ---------- Actions ---------- */
  handleSubmit() {
    if (!this.dom.amount || !this.dom.description || !this.dom.date || !this.dom.category) return;
    const amount = Math.round(parseFloat(this.dom.amount.value) * 100) / 100;
    const description = this.dom.description.value.trim();
    const date = this.dom.date.value;

    if (!Number.isFinite(amount) || amount <= 0) return this.toast('Lütfen geçerli bir tutar girin.', 'error');
    if (!description) return this.toast('Lütfen bir açıklama yazın.', 'error');
    if (!date) return this.toast('Lütfen bir tarih seçin.', 'error');

    if (!this.store.add({ type: this.state.type, amount, description, category: this.dom.category.value, date, accountId: this.accounts.items[0]?.id, currency: 'TRY', nativeAmount: amount })) {
      return this.toast('İşlem tarayıcı depolama alanına kaydedilemedi.', 'error');
    }
    this.dom.amount.value = '';
    this.dom.description.value = '';
    this.dom.amount.focus();
    this.render();
    this.toast(this.state.type === 'income' ? 'Gelir başarıyla eklendi.' : 'Gider başarıyla eklendi.', 'success');

    const { income, expense } = this.computeSummary();
    if (this.state.type === 'expense' && income > 0 && expense / income > 0.8) {
      this.toast(`Dikkat: Bu ay gelirinizin %${Math.round((expense / income) * 100)}'ini harcadınız.`, 'warn');
    }
  }

  handleDelete(id) {
    if (!this.store.items.some((transaction) => transaction.id === id)) return;
    if (!this.store.remove(id)) return this.toast('İşlem silinemedi; tarayıcı depolama alanını kontrol edin.', 'error');
    this.render();
    this.toast('İşlem silindi.', 'success');
  }

  exportCSV() {
    const rows = this.getVisibleTransactions();
    if (!rows.length) return this.toast('Dışa aktarılacak işlem bulunamadı.', 'warn');

    const header = ['Tarih', 'Tür', 'Kategori', 'Açıklama', 'Tutar (TRY)', 'Cüzdan', 'Cüzdan Tutarı', 'Para Birimi'];
    const body = rows.map((t) => [
      t.date,
      t.type === 'income' ? 'Gelir' : t.type === 'transfer' ? 'Transfer' : 'Gider',
      t.category,
      t.description,
      `${t.type === 'expense' ? '-' : ''}${t.amount.toFixed(2).replace('.', ',')}`,
      this.accounts.items.find((account) => account.id === t.accountId)?.name || 'Ana Vadesiz TL',
      Number(t.nativeAmount ?? t.amount).toFixed(2).replace('.', ','),
      t.currency || 'TRY'
    ]);
    const csv = [header, ...body].map((r) => r.map(csvCell).join(';')).join('\r\n');

    // BOM + semicolon delimiter so Turkish Excel opens the file correctly
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `vaultflow-islemler-${toISODate(new Date())}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.toast(`${rows.length} işlem CSV olarak indirildi.`, 'success');
  }

  /* ---------- Calculations ---------- */
  computeSummary() {
    const currentMonth = toISODate(new Date()).slice(0, 7);
    let balance = 0;
    let income = 0;
    let expense = 0;
    for (const t of this.store.items) {
      if (t.type === 'income') balance += t.amount;
      else if (t.type === 'expense') balance -= t.amount;
      if (t.date.startsWith(currentMonth)) {
        if (t.type === 'income') income += t.amount;
        else expense += t.amount;
      }
    }
    let rate = 0;
    if (income > 0) rate = ((income - expense) / income) * 100;
    else if (expense > 0) rate = -100;
    return { balance, income, expense, rate };
  }

  getVisibleTransactions() {
    const { filter, category, query } = this.state;
    const needle = query.trim().toLocaleLowerCase('tr-TR');
    return this.store.items
      .filter((t) => (filter === 'all' || t.type === filter)
        && (category === 'all' || t.category === category)
        && (!needle || `${t.description} ${t.category}`.toLocaleLowerCase('tr-TR').includes(needle)))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  }

  /* ---------- Rendering ---------- */
  render() {
    this.renderKPIs();
    this.renderList();
    this.renderHero();
    this.renderBento();
    this.renderCalendar();
    this.renderActivity();
    this.renderRecurring();
    this.renderProfile();
    this.renderNotifications();
    this.renderExpandedDashboard();
  }

  renderKPIs() {
    const { balance, income, expense, rate } = this.computeSummary();
    const balanceText = (balance < 0 ? '−' : '') + moneyFormatter.format(Math.abs(balance));
    const incomeText = moneyFormatter.format(income);
    const expenseText = moneyFormatter.format(expense);
    if (this.dom.balance) this.dom.balance.textContent = balanceText;
    if (this.dom.income) this.dom.income.textContent = incomeText;
    if (this.dom.expense) this.dom.expense.textContent = expenseText;
    if (this.dom.cockpitBalance) this.dom.cockpitBalance.textContent = balanceText;
    if (this.dom.cockpitIncome) this.dom.cockpitIncome.textContent = incomeText;
    if (this.dom.cockpitExpense) this.dom.cockpitExpense.textContent = expenseText;
    if (this.dom.rate) this.dom.rate.textContent = `%${percentFormatter.format(rate)}`;
    if (this.dom.dashboardIncome) this.dom.dashboardIncome.textContent = moneyFormatter.format(income);
    if (this.dom.dashboardSavings) {
      const savings = income - expense;
      this.dom.dashboardSavings.textContent = `${savings < 0 ? '−' : ''}${moneyFormatter.format(Math.abs(savings))}`;
    }

    let level = 'good';
    let label = 'Sağlıklı bütçe: hedefin üzerindesiniz';
    if (rate < 0) { level = 'bad'; label = 'Bütçe açığı: giderler geliri aşıyor'; }
    else if (rate < 20) { level = 'warn'; label = 'Dikkat: tasarruf oranı düşük'; }

    const width = rate < 0 ? 6 : Math.max(6, Math.min(rate, 100));
    if (this.dom.bar) {
      this.dom.bar.style.width = `${width}%`;
      this.dom.bar.className = `meter-fill ${level === 'good' ? '' : level}`.trim();
    }
    if (this.dom.health) {
      this.dom.health.className = `health-label ${level === 'good' ? '' : level}`.trim();
      this.dom.health.textContent = label;
    }
    this.dom.meter?.setAttribute('aria-valuenow', String(Math.round(Math.max(0, Math.min(rate, 100)))));
  }

  renderExpandedDashboard() {
    const now = new Date();
    const monthKey = toISODate(now).slice(0, 7);
    const previousDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const previousKey = toISODate(previousDate).slice(0, 7);
    const monthly = { income: 0, expense: 0 };
    const previous = { income: 0, expense: 0 };
    const categorySpend = new Map();
    let investedCost = 0;
    let todayExpense = 0;
    const todayKey = toISODate(now);
    this.store.items.forEach((transaction) => {
      const amount = Number(transaction.amount) || 0;
      const date = String(transaction.date || '');
      if (transaction.type === 'expense' && transaction.category === 'Yatırım') investedCost += amount;
      if (date.startsWith(monthKey)) {
        if (transaction.type === 'income') monthly.income += amount;
        if (transaction.type === 'expense') {
          monthly.expense += amount;
          categorySpend.set(transaction.category, (categorySpend.get(transaction.category) || 0) + amount);
        }
      } else if (date.startsWith(previousKey)) {
        if (transaction.type === 'income') previous.income += amount;
        if (transaction.type === 'expense') previous.expense += amount;
      }
      if (date === todayKey && transaction.type === 'expense') todayExpense += amount;
    });

    const cashBalance = this.computeSummary().balance;
    const portfolio = readStoredJSON('vaultflow_portfolio_v1', []);
    const portfolioRecords = Array.isArray(portfolio) ? portfolio.filter((item) => item && typeof item === 'object') : [];
    const portfolioCost = portfolioRecords.reduce((sum, item) => {
      const value = Number(item.cost);
      return sum + (Number.isFinite(value) && value > 0 ? value : 0);
    }, 0);
    const portfolioValue = portfolioRecords.reduce((sum, item) => {
      const value = Number(item.marketValue ?? item.cost);
      return sum + (Number.isFinite(value) && value > 0 ? value : 0);
    }, 0);
    const totalWealth = cashBalance + portfolioValue;
    const savingsRate = monthly.income > 0 ? ((monthly.income - monthly.expense) / monthly.income) * 100 : 0;
    const liquidityRatio = totalWealth > 0 ? Math.max(0, cashBalance) / totalWealth * 100 : 0;
    const currency = (value) => `${value < 0 ? '−' : ''}${moneyFormatter.format(Math.abs(value))}`;
    const setText = (element, value) => { if (element) element.textContent = value; };
    setText(this.dom.dashboardHeroNetWorth, currency(totalWealth));
    setText(this.dom.dashboardHeroSavings, `%${percentFormatter.format(savingsRate)}`);
    setText(this.dom.dashboardKpiNetWorth, currency(totalWealth));
    const portfolioChange = portfolioCost > 0 ? ((portfolioValue - portfolioCost) / portfolioCost) * 100 : null;
    setText(this.dom.dashboardNetChange, portfolioChange === null
      ? 'Portföy kaydı yok'
      : `${portfolioChange > 0 ? '+' : ''}%${percentFormatter.format(portfolioChange)}`);
    this.dom.dashboardNetChange?.classList.toggle('is-expense-alert', portfolioChange !== null && portfolioChange < 0);
    setText(this.dom.dashboardKpiIncome, moneyFormatter.format(monthly.income));
    setText(this.dom.dashboardKpiExpense, moneyFormatter.format(monthly.expense));
    setText(this.dom.dashboardKpiLiquid, currency(cashBalance));
    setText(this.dom.dashboardLiquidityRatio, `%${percentFormatter.format(liquidityRatio)}`);
    setText(this.dom.dashboardInvestedCaption, `Yatırım anaparası ${moneyFormatter.format(investedCost)}`);
    const cashBuffer = monthly.expense > 0 ? Math.max(0, cashBalance) / monthly.expense : 0;
    setText(this.dom.dashboardLiquidityCaption, monthly.expense > 0 ? `${percentFormatter.format(cashBuffer)} aylık nakit tamponu` : 'Gider oluşunca nakit tamponu hesaplanır');

    const target = Number(readStoredJSON('vaultflow_income_target', 0)) || 0;
    if (this.dom.dashboardIncomeTarget && document.activeElement !== this.dom.dashboardIncomeTarget) {
      this.dom.dashboardIncomeTarget.value = target > 0 ? String(target) : '';
    }
    if (this.dom.dashboardIncomeMeter) {
      const progress = target > 0 ? Math.min(100, (monthly.income / target) * 100) : 0;
      this.dom.dashboardIncomeMeter.style.width = `${progress}%`;
      this.dom.dashboardIncomeMeter.parentElement?.setAttribute('aria-valuenow', String(Math.round(progress)));
    }

    if (previous.expense > 0) {
      const difference = ((monthly.expense - previous.expense) / previous.expense) * 100;
      setText(this.dom.dashboardExpenseChange, `${difference > 0 ? '+' : ''}%${percentFormatter.format(difference)}`);
      setText(this.dom.dashboardExpenseComparison, `${difference > 0 ? 'Artış' : 'Azalış'} · ${moneyFormatter.format(Math.abs(monthly.expense - previous.expense))}`);
      this.dom.dashboardExpenseChange?.classList.toggle('is-expense-alert', difference > 0);
    } else {
      setText(this.dom.dashboardExpenseChange, 'İlk dönem');
      setText(this.dom.dashboardExpenseComparison, 'Geçen ay karşılaştırılabilir kayıt yok');
      this.dom.dashboardExpenseChange?.classList.remove('is-expense-alert');
    }

    const dailyCardLimit = 2500;
    setText(this.dom.dashboardCardLimit, moneyFormatter.format(dailyCardLimit));
    if (this.dom.dashboardCardLimitBar) this.dom.dashboardCardLimitBar.style.width = `${Math.min(100, (todayExpense / dailyCardLimit) * 100)}%`;

    const sortedCategories = [...categorySpend.entries()].sort((a, b) => b[1] - a[1]);
    const topCategories = sortedCategories.slice(0, 4);
    const chartCategories = [...topCategories];
    const otherCategoriesTotal = sortedCategories.slice(4).reduce((sum, [, value]) => sum + value, 0);
    if (otherCategoriesTotal > 0) chartCategories.push(['Diğer kategoriler', otherCategoriesTotal]);
    if (this.dom.dashboardCategoryList) {
      const categoryColors = Object.values(CATEGORIES);
      this.dom.dashboardCategoryList.innerHTML = chartCategories.length
        ? chartCategories.map(([name, value], index) => {
          const share = monthly.expense > 0 ? value / monthly.expense * 100 : 0;
          const color = (CATEGORIES[name] || categoryColors[index % categoryColors.length]).color;
          return `<li data-chart-index="${index}" tabindex="0"><i style="--category-color:${escapeHTML(color)}"></i><span>${escapeHTML(name)}<small>%${percentFormatter.format(share)}</small></span><strong>${moneyFormatter.format(value)}</strong></li>`;
        }).join('')
        : '<li class="saas-empty">Bu ay harcama kaydı yok.</li>';
    }

    const goals = readStoredJSON('vaultflow_goals', []);
    if (this.dom.dashboardGoalList) {
      const rows = Array.isArray(goals) ? goals.filter((goal) => goal && typeof goal === 'object').slice(0, 3) : [];
      this.dom.dashboardGoalList.innerHTML = rows.length
        ? rows.map((goal) => {
          const targetAmount = Number(goal.target) || 0;
          const initial = Number(goal.initial) || 0;
          const progress = targetAmount > 0 ? Math.max(0, Math.min(100, initial / targetAmount * 100)) : 0;
          return `<li class="dashboard-goal-row"><div class="dashboard-goal-meta"><strong>${escapeHTML(goal.name || 'Tasarruf hedefi')}</strong><span>${percentFormatter.format(progress)}%</span></div><div class="dashboard-goal-track"><span style="width:${progress}%"></span></div><div class="dashboard-goal-meta"><span>Başlangıç ${moneyFormatter.format(initial)}</span><span>Hedef ${moneyFormatter.format(targetAmount)}</span></div></li>`;
        }).join('')
        : '<li class="saas-empty">Örnek hedefler: Acil Durum Fonu · Yatırım Sermayesi · Teknoloji &amp; Ekipman. Kendi ilerlemeniz için hedef oluşturun.</li>';
    }

    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const upcoming = this.recurring.items.filter((item) => item.active && item.type === 'expense')
      .map((item) => ({ item, due: this.getRecurringDueDate(item) }))
      .map(({ item, due }) => ({ name: item.description, category: item.category, amount: item.amount, due }))
      .concat((() => {
        const bills = readStoredJSON('vaultflow_bills_v1', []);
        return Array.isArray(bills) ? bills.filter((bill) => bill && !bill.paid).map((bill) => ({
          name: bill.name, category: bill.kind, amount: Number(bill.amount) || 0, due: new Date(`${bill.date}T00:00:00`)
        })).filter((bill) => !Number.isNaN(bill.due.getTime())) : [];
      })())
      .sort((a, b) => a.due - b.due).slice(0, 4);
    if (this.dom.dashboardUpcomingList) {
      this.dom.dashboardUpcomingList.innerHTML = upcoming.length
        ? upcoming.map(({ name, category, amount, due }) => {
          const days = Math.round((due - today) / 86400000);
          const dueLabel = days < 0 ? `${Math.abs(days)} gün gecikmiş` : days === 0 ? 'Bugün' : days === 1 ? 'Yarın' : `${days} gün`;
          return `<li class="dashboard-upcoming-row"><span><strong>${escapeHTML(name)}</strong><br>${dueLabel} · ${escapeHTML(category)}</span><strong>${moneyFormatter.format(amount)}</strong></li>`;
        }).join('')
        : '<li class="saas-empty">Yaklaşan düzenli ödeme kaydı yok.</li>';
    }

    const limits = readStoredJSON('vaultflow_budgets', {});
    const validLimits = limits && typeof limits === 'object' && !Array.isArray(limits) ? limits : {};
    const totalLimit = Object.values(validLimits).reduce((sum, raw) => {
      const value = Number(raw);
      return sum + (Number.isFinite(value) && value > 0 ? value : 0);
    }, 0);
    const budgetUsed = Object.keys(validLimits)
      .reduce((sum, category) => sum + (categorySpend.get(category) || 0), 0);
    const overBudgetCount = Object.entries(validLimits).filter(([name, rawLimit]) => {
      const limit = Number(rawLimit);
      return Number.isFinite(limit) && limit > 0 && (categorySpend.get(name) || 0) > limit;
    }).length;
    const budgetScore = totalLimit > 0
      ? Math.max(0, Math.min(100, Math.round(((totalLimit - budgetUsed) / totalLimit) * 100) - overBudgetCount * 10))
      : null;
    const billRecords = readStoredJSON('vaultflow_bills_v1', []);
    const openBills = Array.isArray(billRecords) ? billRecords.filter((bill) => bill && !bill.paid) : [];
    const overdueBills = openBills.filter((bill) => new Date(`${bill.date}T00:00:00`) < today).length;
    const dueSoonBills = openBills.filter((bill) => {
      const due = new Date(`${bill.date}T00:00:00`);
      const days = Math.ceil((due - today) / 86400000);
      return days >= 0 && days <= 7;
    }).length;
    const billScore = Math.max(0, 100 - overdueBills * 25 - dueSoonBills * 10);
    const healthScore = Math.round(Math.max(0, Math.min(100,
      Math.max(0, Math.min(100, savingsRate)) * 0.5 + (budgetScore ?? 50) * 0.35 + billScore * 0.15)));
    setText(this.dom.dashboardBudgetScore, `%${healthScore}`);
    setText(this.dom.dashboardBudgetSummary, totalLimit > 0
      ? `Sağlık ${healthScore}/100 · Tasarruf %${percentFormatter.format(savingsRate)} · ${moneyFormatter.format(budgetUsed)} / ${moneyFormatter.format(totalLimit)} bütçe kullanıldı · ${overdueBills} gecikmiş, ${dueSoonBills} yaklaşan fatura`
      : `Sağlık ${healthScore}/100 · Tasarruf %${percentFormatter.format(savingsRate)} · Bütçe limiti tanımlanmamış · ${overdueBills} gecikmiş, ${dueSoonBills} yaklaşan fatura`);
    if (this.dom.dashboardBudgetMeter) this.dom.dashboardBudgetMeter.style.width = `${healthScore}%`;

    const insights = [];
    if (overBudgetCount > 0) insights.push(`${overBudgetCount} kategori belirlenen aylık bütçe limitini aştı; bütçeler sayfasında gözden geçirin.`);
    else if (totalLimit > 0) insights.push('Kategori harcamalarınız mevcut limitlerin içinde görünüyor.');
    if (topCategories[0]) insights.push(`Bu ay en yüksek harcama ${topCategories[0][0]} kategorisinde: ${moneyFormatter.format(topCategories[0][1])}.`);
    if (monthly.expense > monthly.income) insights.push('Bu ay giderler gelirleri aşıyor; yeni hedef belirlemeden önce nakit akışını inceleyin.');
    if (!insights.length) insights.push('Kişisel içgörü üretmek için işlem ve bütçe kaydı ekleyin.');
    if (this.dom.dashboardInsightList) {
      this.dom.dashboardInsightList.innerHTML = insights.slice(0, 3)
        .map((text) => `<li><i aria-hidden="true">✦</i><span>${escapeHTML(text)}</span></li>`).join('');
    }
    const savingsAdvice = monthly.income <= 0
      ? 'Kişisel tasarruf değerlendirmesi için önce gelir ve gider işlemlerinizi kaydedin.'
      : monthly.expense >= monthly.income
        ? 'Önce en yüksek harcama kategorisini ve zorunlu/isteğe bağlı kalemleri gözden geçirin. Birikim hedefi için önce pozitif aylık nakit akışı oluşturun.'
        : 'Gelirinizin bir bölümünü düzenli hedeflere ayırmayı değerlendirin. Öneri, yalnızca kayıtlı gelir ve gider toplamlarına dayanır.';
    setText(this.dom.dashboardSavingsAdvice, savingsAdvice);

    const dashboardNeedle = this.state.dashboardQuery;
    const recentRows = this.store.items
      .filter((transaction) => (this.state.dashboardFilter === 'all' || transaction.type === this.state.dashboardFilter)
        && (this.state.dashboardCategory === 'all' || transaction.category === this.state.dashboardCategory)
        && (!dashboardNeedle || `${transaction.description} ${transaction.category}`.toLocaleLowerCase('tr-TR').includes(dashboardNeedle)))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
      .slice(0, 8);
    if (this.dom.dashboardRecentTransactions) {
      this.dom.dashboardRecentTransactions.innerHTML = recentRows.length
        ? recentRows.map((transaction) => `<tr><td>${escapeHTML(transaction.description)}</td><td><span class="dashboard-kpi-chip">${escapeHTML(transaction.category)}</span></td><td>${escapeHTML(formatDate(transaction.date))}</td><td><span class="dashboard-kpi-chip">${transaction.type === 'transfer' ? 'Transfer' : 'Kaydedildi'}</span></td><td class="dashboard-table-amount ${transaction.type === 'income' ? 'income' : transaction.type === 'expense' ? 'expense' : ''}">${transaction.type === 'income' ? '+' : transaction.type === 'expense' ? '−' : '↔'}${moneyFormatter.format(Number(transaction.amount) || 0)}</td><td><button type="button" class="icon-btn" data-dashboard-delete="${escapeHTML(transaction.id)}" aria-label="İşlemi sil"><iconify-icon icon="lucide:trash-2"></iconify-icon></button></td></tr>`).join('')
        : '<tr><td colspan="6" class="saas-empty">Aramanıza uygun işlem bulunamadı.</td></tr>';
    }
  }
  renderList() {
    if (!this.dom.count || !this.dom.list) return;
    const rows = this.getVisibleTransactions();
    this.dom.count.textContent = `${rows.length} işlem listeleniyor`;
    if (!rows.length) {
      this.dom.list.innerHTML = '<li class="empty"><iconify-icon icon="lucide:inbox"></iconify-icon>Bu filtreye uygun işlem bulunamadı.</li>';
      return;
    }
    this.dom.list.innerHTML = rows.map((t) => this.rowTemplate(t)).join('');
  }

  rowTemplate(t) {
    const meta = CATEGORIES[t.category] || CATEGORIES[DEFAULT_CATEGORY];
    const sign = t.type === 'income' ? '+' : t.type === 'transfer' ? '↔' : '−';
    return `<li class="tx">
      <span class="tx-icon badge" style="--c:${meta.color}"><iconify-icon icon="${meta.icon}"></iconify-icon></span>
      <div class="tx-main">
        <strong>${escapeHTML(t.description)}</strong>
        <div class="tx-meta"><span class="badge" style="--c:${meta.color}">${escapeHTML(t.category)}</span><time datetime="${escapeHTML(t.date)}">${formatDate(t.date)}</time></div>
      </div>
      <span class="tx-amount ${t.type === 'income' ? 'income' : t.type === 'expense' ? 'expense' : ''}">${sign}${moneyFormatter.format(t.amount)}</span>
      <button class="icon-btn" type="button" data-delete="${escapeHTML(t.id)}" aria-label="İşlemi sil"><iconify-icon icon="lucide:trash-2"></iconify-icon></button>
    </li>`;
  }

  renderHero() {
    const now = new Date();
    const hour = now.getHours();
    const greeting = hour < 12 ? 'Günaydın' : hour < 18 ? 'İyi günler' : 'İyi akşamlar';
    const { balance, income, expense } = this.computeSummary();
    const savings = income - expense;
    if (this.dom.welcomeGreeting) this.dom.welcomeGreeting.textContent = `${greeting}, ${this.currentUser?.name || 'Umut'}`;
    if (this.dom.welcomeSummary) {
      this.dom.welcomeSummary.textContent = `Bu ayki net tasarrufun ${moneyFormatter.format(savings)}; toplam nakit bakiyen ${moneyFormatter.format(balance)}.`;
    }
    if (this.dom.accountAvatars) {
      const accounts = this.accounts.items.slice(0, 3).map((account) => `
        <span class="account-avatar" style="--avatar:${escapeHTML(account.color)}" title="${escapeHTML(account.name)}">
          <iconify-icon icon="${escapeHTML(account.icon)}"></iconify-icon>
        </span>`);
      const goals = readStoredJSON('vaultflow_goals', []);
      if (Array.isArray(goals) && goals.length) {
        accounts.push('<span class="account-avatar" style="--avatar:#8B5CF6" title="Tasarruf hedefleri"><iconify-icon icon="lucide:target"></iconify-icon></span>');
      }
      this.dom.accountAvatars.innerHTML = accounts.join('');
    }
  }

  renderBento() {
    const now = new Date();
    let income = 0;
    let expense = 0;
    if (this.savingsPeriod === 'weekly') {
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const mondayOffset = (today.getDay() + 6) % 7;
      const start = new Date(today);
      start.setDate(today.getDate() - mondayOffset);
      const end = new Date(start);
      end.setDate(start.getDate() + 7);
      const startKey = toISODate(start);
      const endKey = toISODate(end);
      this.store.items.forEach((t) => {
        if (t.date < startKey || t.date >= endKey) return;
        if (t.type === 'income') income += Number(t.amount) || 0;
        else if (t.type === 'expense') expense += Number(t.amount) || 0;
      });
    } else {
      const month = toISODate(now).slice(0, 7);
      this.store.items.forEach((t) => {
        if (!String(t.date).startsWith(month)) return;
        if (t.type === 'income') income += Number(t.amount) || 0;
        else if (t.type === 'expense') expense += Number(t.amount) || 0;
      });
    }
    const rate = income > 0 ? ((income - expense) / income) * 100 : expense > 0 ? -100 : 0;
    const { balance } = this.computeSummary();
    if (this.dom.bentoRate) this.dom.bentoRate.textContent = `%${percentFormatter.format(rate)}`;
    if (this.dom.dashboardActiveRate) this.dom.dashboardActiveRate.textContent = `%${percentFormatter.format(rate)}`;
    if (this.dom.bentoSummary) {
      const periodName = this.savingsPeriod === 'weekly' ? 'Bu haftaki' : 'Bu ayki';
      this.dom.bentoSummary.textContent = `${periodName} net tasarruf ${moneyFormatter.format(income - expense)} · Nakit dengesi ${moneyFormatter.format(balance)}`;
    }
    if (this.dom.tickbar) {
      const filled = Math.max(0, Math.min(28, Math.round((rate / 100) * 28)));
      this.dom.tickbar.innerHTML = Array.from({ length: 28 }, (_, index) =>
        `<i class="${index < filled ? 'is-filled' : ''}" style="--i:${index}" aria-hidden="true"></i>`).join('');
      this.dom.tickbar.setAttribute('aria-label', `Tasarruf oranı yüzde ${percentFormatter.format(rate)}`);
    }

    try {
      const goals = JSON.parse(localStorage.getItem('vaultflow_goals')) || [];
      const goalList = Array.isArray(goals) ? goals : [];
      const completed = goalList.filter((goal) => Number(goal.initial) >= Number(goal.target) && Number(goal.target) > 0).length;
      if (this.dom.completedGoals) this.dom.completedGoals.textContent = `${completed} / ${goalList.length}`;
    } catch (error) {
      console.warn('VaultFlow: savings goal summary could not be read.', error);
      if (this.dom.completedGoals) this.dom.completedGoals.textContent = '—';
    }
    try {
      const budgets = JSON.parse(localStorage.getItem('vaultflow_budgets')) || {};
      const total = Object.values(budgets).reduce((sum, limit) => {
        const value = Number(limit);
        return Number.isFinite(value) && value > 0 ? sum + value : sum;
      }, 0);
      if (this.dom.activeBudget) this.dom.activeBudget.textContent = moneyFormatter.format(total);
    } catch (error) {
      console.warn('VaultFlow: budget summary could not be read.', error);
      if (this.dom.activeBudget) this.dom.activeBudget.textContent = '—';
    }

    if (this.dom.spendingBars) {
      const monthlyExpenses = new Map();
      const month = toISODate(now).slice(0, 7);
      this.store.items.forEach((t) => {
        if (t.type === 'expense' && String(t.date).startsWith(month)) {
          monthlyExpenses.set(t.category, (monthlyExpenses.get(t.category) || 0) + (Number(t.amount) || 0));
        }
      });
      const top = [...monthlyExpenses.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
      const maximum = Math.max(...top.map(([, value]) => value), 0);
      const bars = top.length
        ? top.map(([name, value]) => ({ name, value }))
        : Array.from({ length: 3 }, (_, index) => ({ name: ['Kira', 'Market', 'Fatura'][index], value: 0 }));
      this.dom.spendingBars.innerHTML = bars.map(({ name, value }) => `
        <div class="vertical-bar-item" tabindex="0" aria-label="${escapeHTML(name)}: ${moneyFormatter.format(value)}">
          <div class="vertical-bar-track"><span class="vertical-bar-value">${moneyFormatter.format(value)}</span>
            <span class="vertical-bar-fill" style="height:${maximum ? Math.max(4, (value / maximum) * 100) : 4}%"></span>
          </div><span class="vertical-bar-label" title="${escapeHTML(name)}">${escapeHTML(name)}</span>
        </div>`).join('');
    }
  }

  shiftCalendarWeek(days) {
    const date = new Date(`${this.selectedDate}T00:00:00`);
    date.setDate(date.getDate() + days);
    this.selectedDate = toISODate(date);
    this.renderCalendar();
    this.renderActivity();
  }

  renderCalendar() {
    if (!this.dom.calendarDays) return;
    const selected = new Date(`${this.selectedDate}T00:00:00`);
    if (Number.isNaN(selected.getTime())) return;
    if (this.dom.calendarMonth) {
      this.dom.calendarMonth.textContent = selected.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
    }
    const monday = new Date(selected);
    monday.setDate(selected.getDate() - ((selected.getDay() + 6) % 7));
    const days = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
    const transactionDates = new Set(this.store.items.map((t) => t.date));
    this.dom.calendarDays.innerHTML = days.map((label, index) => {
      const date = new Date(monday);
      date.setDate(monday.getDate() + index);
      const iso = toISODate(date);
      const isToday = iso === toISODate(new Date());
      return `<button type="button" class="calendar-day ${transactionDates.has(iso) ? 'has-transactions' : ''}" data-calendar-date="${iso}" aria-pressed="${iso === this.selectedDate}" aria-label="${date.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })}${isToday ? ', bugün' : ''}">
        <span>${label}</span><strong>${date.getDate()}</strong>
      </button>`;
    }).join('');
  }

  renderActivity() {
    if (!this.dom.activityList) return;
    const rows = this.store.items
      .filter((t) => (!this.calendarDateFilter || t.date === this.selectedDate)
        && (this.state.activityFilter === 'all' || t.type === this.state.activityFilter))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
      .slice(0, 8);
    if (!rows.length) {
      this.dom.activityList.innerHTML = '<li class="activity-empty">Seçilen günde bu filtreye uygun hareket yok.</li>';
      return;
    }
    this.dom.activityList.innerHTML = rows.map((t) => {
      const meta = CATEGORIES[t.category] || CATEGORIES[DEFAULT_CATEGORY];
      const income = t.type === 'income';
      const transfer = t.type === 'transfer';
      const activityIcon = income || transfer
        ? '<path d="M4 8h15l-3-3m4 11H5l3 3"/>'
        : '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12h8"/>';
      return `<li class="activity-row">
        <span class="activity-icon" style="--c:${meta.color}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${activityIcon}</svg></span>
        <div class="activity-main"><strong>${escapeHTML(t.description)}</strong><small>${escapeHTML(t.category)} · ${formatDate(t.date)}</small></div>
        <div class="activity-end"><span class="activity-amount ${income ? 'income' : transfer ? '' : 'expense'}">${income ? '+' : transfer ? '↔' : '−'}${moneyFormatter.format(t.amount)}</span><span class="activity-status">${transfer ? 'Transfer' : 'Live'}</span></div>
      </li>`;
    }).join('');
  }

  handleRecurringSubmit() {
    if (!this.dom.recurringName || !this.dom.recurringAmount || !this.dom.recurringCategory
      || !this.dom.recurringDay || !this.dom.recurringType) return;
    const description = this.dom.recurringName.value.trim();
    const amount = Math.round(Number(this.dom.recurringAmount.value) * 100) / 100;
    const category = this.dom.recurringCategory.value;
    const day = Number(this.dom.recurringDay.value);
    if (!description || !Number.isFinite(amount) || amount <= 0) {
      this.toast('Açıklama ve geçerli bir tutar girin.', 'error');
      return;
    }
    if (!Number.isInteger(day) || day < 1 || day > 31) {
      this.toast('Ödeme günü 1 ile 31 arasında olmalıdır.', 'error');
      return;
    }

    const item = {
      id: generateId(),
      type: this.dom.recurringType.value === 'income' ? 'income' : 'expense',
      description,
      amount,
      category: CATEGORIES[category] ? category : DEFAULT_CATEGORY,
      day,
      auto: Boolean(this.dom.recurringAuto?.checked),
      active: true,
      createdAt: Date.now()
    };
    if (!this.recurring.write([...this.recurring.items, item])) {
      this.toast('Düzenli kalem kaydedilemedi.', 'error');
      return;
    }
    this.dom.recurringForm?.reset();
    if (this.dom.recurringDay) this.dom.recurringDay.value = '1';
    this.renderRecurring();
    this.renderExpandedDashboard();
    this.renderProfile();
    this.renderNotifications();
    this.processAutomaticRecurring();
    this.toast('Düzenli kalem eklendi.', 'success');
  }

  setRecurringActive(id, active) {
    const next = this.recurring.items.map((item) => item.id === id ? { ...item, active } : item);
    if (!next.some((item) => item.id === id)) return;
    if (!this.recurring.write(next)) {
      this.toast('Düzenli kalemin durumu kaydedilemedi.', 'error');
      this.renderRecurring();
      return;
    }
    this.renderRecurring();
    this.renderExpandedDashboard();
    this.renderProfile();
    this.renderNotifications();
  }

  removeRecurring(id) {
    const next = this.recurring.items.filter((item) => item.id !== id);
    if (next.length === this.recurring.items.length) return;
    if (!this.recurring.write(next)) {
      this.toast('Düzenli kalem silinemedi.', 'error');
      return;
    }
    this.renderRecurring();
    this.renderExpandedDashboard();
    this.renderProfile();
    this.renderNotifications();
    this.toast('Düzenli kalem silindi.', 'success');
  }

  getNextRecurringDate(day, skipCurrentMonth = false) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const makeDueDate = (year, month) => {
      const lastDay = new Date(year, month + 1, 0).getDate();
      return new Date(year, month, Math.min(day, lastDay));
    };
    let due = makeDueDate(today.getFullYear(), today.getMonth());
    if (due < today || skipCurrentMonth) due = makeDueDate(today.getFullYear(), today.getMonth() + 1);
    return due;
  }

  getRecurringDueDate(item) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const month = this.getCurrentRecurringMonth();
    const dueDay = Math.min(item.day, new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate());
    if (item.lastAppliedMonth !== month && dueDay <= today.getDate()) {
      return new Date(today.getFullYear(), today.getMonth(), dueDay);
    }
    return this.getNextRecurringDate(item.day, item.lastAppliedMonth === month);
  }

  getCurrencyRateToTRY(currency) {
    const rates = window.vaultFlowRates || {};
    if (currency === 'USD') return Number(rates.USDTRY) || 45;
    if (currency === 'EUR') return Number(rates.EURTRY) || 49;
    return 1;
  }

  getAccountBalances() {
    const balances = new Map(this.accounts.items.map((account) => [account.id, 0]));
    const mainAccountId = this.accounts.items[0]?.id;
    this.store.items.forEach((transaction) => {
      const sourceId = transaction.accountId || mainAccountId;
      const source = this.accounts.items.find((account) => account.id === sourceId);
      if (!source) return;
      const amount = Number(transaction.amount) || 0;
      const nativeAmount = Number.isFinite(Number(transaction.nativeAmount))
        ? Number(transaction.nativeAmount)
        : amount / this.getCurrencyRateToTRY(source.currency);
      if (transaction.type === 'income') {
        balances.set(sourceId, (balances.get(sourceId) || 0) + nativeAmount);
      } else if (transaction.type === 'expense') {
        balances.set(sourceId, (balances.get(sourceId) || 0) - nativeAmount);
      } else if (transaction.type === 'transfer') {
        balances.set(sourceId, (balances.get(sourceId) || 0) - nativeAmount);
        const target = this.accounts.items.find((account) => account.id === transaction.transferTo);
        if (target) {
          const targetAmount = Number.isFinite(Number(transaction.targetAmount))
            ? Number(transaction.targetAmount)
            : amount / this.getCurrencyRateToTRY(target.currency);
          balances.set(target.id, (balances.get(target.id) || 0) + targetAmount);
        }
      }
    });
    return balances;
  }

  getCurrentRecurringMonth() {
    return toISODate(new Date()).slice(0, 7);
  }

  processAutomaticRecurring() {
    const today = new Date();
    const month = this.getCurrentRecurringMonth();
    const dueItems = this.recurring.items.filter((item) => item.active && item.auto
      && Math.min(item.day, new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate()) <= today.getDate()
      && item.lastAppliedMonth !== month);
    dueItems.forEach((item) => this.applyRecurringItem(item.id, true));
  }

  applyRecurringItem(id, automatic = false) {
    const item = this.recurring.items.find((entry) => entry.id === id);
    const today = new Date();
    const month = this.getCurrentRecurringMonth();
    const dueDay = item ? Math.min(item.day, new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate()) : 0;
    if (!item || !item.active || item.lastAppliedMonth === month || dueDay > today.getDate()) {
      if (!automatic) this.toast('Bu kalem henüz vadesinde değil veya bu ay zaten işlendi.', 'warn');
      return false;
    }
    if (item.type === 'expense') {
      const available = this.getAccountBalances().get(this.accounts.items[0]?.id) || 0;
      if (available < item.amount) {
        this.toast(`${item.description} için ana cüzdanda yeterli bakiye yok.`, 'error');
        return false;
      }
    }
    const alreadyApplied = this.store.items.some((transaction) => transaction.recurringId === id && transaction.recurringMonth === month);
    if (!alreadyApplied) {
      const transaction = this.store.add({
        type: item.type,
        amount: item.amount,
        nativeAmount: item.amount,
        currency: 'TRY',
        accountId: this.accounts.items[0]?.id,
        description: item.description,
        category: item.category,
        date: toISODate(new Date(today.getFullYear(), today.getMonth(), dueDay)),
        recurringId: id,
        recurringMonth: month
      });
      if (!transaction) {
        this.toast('Vadesi gelen işlem kaydedilemedi; tekrar kalemi değişmeden bırakıldı.', 'error');
        return false;
      }
    }
    const next = this.recurring.items.map((entry) => entry.id === id ? { ...entry, lastAppliedMonth: month } : entry);
    if (!this.recurring.write(next)) {
      this.toast('Ödeme işlendi ancak tekrar kaydı güncellenemedi; yinelenen işlem denetimi etkin.', 'error');
      return false;
    }
    this.render();
    if (!automatic) this.toast(`${item.description} bu ayın işlemlerine eklendi.`);
    return true;
  }

  renderRecurring() {
    const active = this.recurring.items.filter((item) => item.active);
    const income = active.filter((item) => item.type === 'income').reduce((sum, item) => sum + item.amount, 0);
    const expense = active.filter((item) => item.type === 'expense').reduce((sum, item) => sum + item.amount, 0);
    const automatic = active.filter((item) => item.auto);
    const autoNet = automatic.reduce((sum, item) => sum + (item.type === 'income' ? item.amount : -item.amount), 0);
    if (this.dom.recurringIncome) this.dom.recurringIncome.textContent = moneyFormatter.format(income);
    if (this.dom.recurringExpense) this.dom.recurringExpense.textContent = moneyFormatter.format(expense);
    if (this.dom.recurringNet) {
      this.dom.recurringNet.textContent = `${autoNet < 0 ? '−' : ''}${moneyFormatter.format(Math.abs(autoNet))}`;
      this.dom.recurringNet.style.color = autoNet < 0 ? 'var(--expense)' : 'var(--income)';
    }
    if (this.dom.recurringCount) this.dom.recurringCount.textContent = `${active.length} AKTİF`;
    if (!this.dom.recurringList) return;
    if (!this.recurring.items.length) {
      this.dom.recurringList.innerHTML = '<li class="recurring-empty">Henüz düzenli kalem yok. Soldaki formdan ilk aylık gelir veya sabit giderinizi ekleyin.</li>';
      return;
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    this.dom.recurringList.innerHTML = this.recurring.items
      .slice()
      .sort((a, b) => a.day - b.day || a.description.localeCompare(b.description, 'tr-TR'))
      .map((item) => {
        const meta = CATEGORIES[item.category] || CATEGORIES[DEFAULT_CATEGORY];
        const dueDay = Math.min(item.day, new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate());
        const isDueThisMonth = item.active && item.lastAppliedMonth !== this.getCurrentRecurringMonth() && dueDay <= today.getDate();
        const due = this.getRecurringDueDate(item);
        const daysLeft = Math.round((due - today) / 86400000);
        const countdown = daysLeft < 0 ? `${Math.abs(daysLeft)} gün gecikmiş`
          : daysLeft === 0 ? 'Bugün'
            : daysLeft === 1 ? '1 gün kaldı' : `${daysLeft} gün kaldı`;
        const dueDate = toISODate(due);
        const sign = item.type === 'income' ? '+' : '−';
        const dueThisMonth = isDueThisMonth;
        return `<li class="recurring-item ${item.active ? '' : 'inactive'}">
          <div class="recurring-item-head">
            <div class="recurring-item-title">
              <span class="recurring-item-icon" style="--c:${meta.color}"><iconify-icon icon="${meta.icon}"></iconify-icon></span>
              <div><strong>${escapeHTML(item.description)}</strong><small>${escapeHTML(item.category)} · ${item.type === 'income' ? 'Düzenli gelir' : 'Sabit gider'}</small></div>
            </div>
            <span class="recurring-status ${item.auto ? '' : 'manual'}">${item.auto ? 'Otomatik' : 'Manuel'}</span>
          </div>
          <div class="recurring-amount ${item.type}">${sign}${moneyFormatter.format(item.amount)}</div>
          <div class="recurring-item-foot">
            <span class="recurring-due">Her ayın ${item.day}'i · ${formatDate(dueDate)} · ${countdown}</span>
            <label class="recurring-active-toggle"><input type="checkbox" data-recurring-toggle="${escapeHTML(item.id)}" ${item.active ? 'checked' : ''}>Aktif</label>
            ${dueThisMonth && item.active ? `<button type="button" class="btn" data-recurring-apply="${escapeHTML(item.id)}">${item.auto ? 'Vadesini İşle' : 'Öde / Tahsil Et'}</button>` : item.lastAppliedMonth === this.getCurrentRecurringMonth() ? '<span class="recurring-status">Bu ay işlendi</span>' : ''}
            <button type="button" class="icon-btn" data-recurring-remove="${escapeHTML(item.id)}" aria-label="Düzenli kalemi sil"><iconify-icon icon="lucide:trash-2"></iconify-icon></button>
          </div>
        </li>`;
      }).join('');
  }

  renderProfile() {
    const { balance, rate } = this.computeSummary();
    if (this.dom.profileNetWorth) {
      this.dom.profileNetWorth.textContent = `${balance < 0 ? '−' : ''}${moneyFormatter.format(Math.abs(balance))}`;
    }
    if (this.dom.profileSavingsScore) this.dom.profileSavingsScore.textContent = `%${percentFormatter.format(rate)}`;
    const automated = this.recurring.items.filter((item) => item.active && item.auto).length;
    if (this.dom.profileAutomationCount) this.dom.profileAutomationCount.textContent = `${automated} aktif`;
    if (this.dom.profileAccountCount) this.dom.profileAccountCount.textContent = `${this.accounts.items.length} aktif hesap`;
    const goals = readStoredJSON('vaultflow_goals', []);
    if (this.dom.profileGoalStatus) {
      this.dom.profileGoalStatus.textContent = Array.isArray(goals) && goals.length
        ? `Açık · ${goals.length} hedef` : 'Hazır · ilk hedefini oluştur';
    }
    if (!this.dom.accountMembers) return;
    const balances = this.getAccountBalances();
    this.dom.accountMembers.innerHTML = this.accounts.items.map((account) => `
      <div class="member-card">
        <span class="member-avatar" style="--member:${escapeHTML(account.color || '#3B82F6')}"><iconify-icon icon="${escapeHTML(account.icon || 'lucide:wallet')}"></iconify-icon></span>
      <div><strong>${escapeHTML(account.name)}</strong><small>${moneyFormatter.format((balances.get(account.id) || 0) * this.getCurrencyRateToTRY(account.currency))} · ${escapeHTML(account.currency || 'TRY')} bakiyesi ${new Intl.NumberFormat('tr-TR', { style: 'currency', currency: account.currency || 'TRY' }).format(balances.get(account.id) || 0)}</small></div>
      </div>`).join('')
      + '<button type="button" class="member-card member-add" id="account-add-toggle"><iconify-icon icon="lucide:plus"></iconify-icon>Yeni Hesap Ekle</button>';
    this.dom.accountAddToggle = this.dom.accountMembers.querySelector('#account-add-toggle');
    this.dom.accountAddToggle?.addEventListener('click', () => {
      if (!this.dom.accountAddForm) return;
      this.dom.accountAddForm.hidden = !this.dom.accountAddForm.hidden;
      if (!this.dom.accountAddForm.hidden) this.dom.accountNewName?.focus();
    });
  }

  getNotifications() {
    const notices = [];
    const now = new Date();
    const month = toISODate(now).slice(0, 7);
    const limits = readStoredJSON('vaultflow_budgets', {});
    const spending = new Map();
    this.store.items.forEach((item) => {
      if (item.type === 'expense' && String(item.date).startsWith(month)) {
        spending.set(item.category, (spending.get(item.category) || 0) + (Number(item.amount) || 0));
      }
    });
    if (limits && typeof limits === 'object' && !Array.isArray(limits)) {
      Object.entries(limits).forEach(([category, rawLimit]) => {
        const limit = Number(rawLimit);
        const used = spending.get(category) || 0;
        if (!Number.isFinite(limit) || limit <= 0 || used / limit < 0.8) return;
        const over = used >= limit;
        notices.push({
          id: `budget:${category}:${over ? 'over' : 'warn'}`,
          icon: over ? 'lucide:circle-alert' : 'lucide:triangle-alert',
          text: over
            ? `${category} bütçe limiti aşıldı.`
            : `${category} bütçesinin %${Math.round((used / limit) * 100)}'ine ulaşıldı.`
        });
      });
    }
    const bills = readStoredJSON('vaultflow_bills_v1', []);
    if (Array.isArray(bills)) {
      bills.filter((bill) => bill && !bill.paid).forEach((bill) => {
        const due = new Date(`${bill.date}T00:00:00`);
        if (Number.isNaN(due.getTime())) return;
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const daysLeft = Math.ceil((due - today) / 86400000);
        if (daysLeft > 7) return;
        notices.push({
          id: `bill:${bill.id}:${bill.date}`,
          icon: daysLeft < 0 ? 'lucide:circle-alert' : 'lucide:calendar-clock',
          text: `${bill.name}: ${daysLeft < 0 ? `${Math.abs(daysLeft)} gün gecikmiş` : daysLeft === 0 ? 'bugün ödenmeli' : `${daysLeft} gün içinde ödenecek`}${Number(bill.amount) > 0 ? ` · ${moneyFormatter.format(Number(bill.amount))}` : ''}.`
        });
      });
    }
    this.recurring.items.filter((item) => item.active).forEach((item) => {
      const due = this.getRecurringDueDate(item);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const daysLeft = Math.round((due - today) / 86400000);
      if (daysLeft > 3) return;
      notices.push({
        id: `recurring:${item.id}:${toISODate(due)}`,
        icon: item.type === 'income' ? 'lucide:arrow-down-left' : 'lucide:calendar-clock',
        text: `${item.description}: ${daysLeft < 0 ? `${Math.abs(daysLeft)} gün gecikmiş` : daysLeft === 0 ? 'bugün' : `${daysLeft} gün içinde`} ${item.type === 'income' ? 'tahsilat' : 'ödeme'}.`
      });
    });
    return notices;
  }

  renderNotifications() {
    this.currentNotifications = this.getNotifications();
    const readIds = readStoredJSON(NOTIFICATIONS_READ_KEY, []);
    const read = new Set(Array.isArray(readIds) ? readIds : []);
    const unreadCount = this.currentNotifications.filter((item) => !read.has(item.id)).length;
    this.dom.notificationCounts.forEach((badge) => {
      badge.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
      badge.hidden = unreadCount === 0;
    });
    if (!this.dom.notificationList) return;
    if (!this.currentNotifications.length) {
      this.dom.notificationList.innerHTML = '<li class="profile-notification-empty">Şu anda bütçe veya ödeme uyarısı bulunmuyor.</li>';
      return;
    }
    this.dom.notificationList.innerHTML = this.currentNotifications.map((notice) => `
      <li class="profile-notification"><iconify-icon icon="${escapeHTML(notice.icon)}"></iconify-icon><span>${escapeHTML(notice.text)}</span>
      ${read.has(notice.id) ? '' : '<span class="profile-pro">YENİ</span>'}</li>`).join('');
  }

  markNotificationsRead() {
    const readIds = readStoredJSON(NOTIFICATIONS_READ_KEY, []);
    const next = new Set(Array.isArray(readIds) ? readIds : []);
    this.currentNotifications.forEach((notice) => next.add(notice.id));
    if (!writeStoredJSON(NOTIFICATIONS_READ_KEY, [...next])) {
      this.toast('Bildirimler okundu olarak işaretlenemedi.', 'error');
      return;
    }
    this.renderNotifications();
  }

  refreshModuleStorage(key) {
    if (key === RECURRING_KEY) this.recurring = new RecurringStore();
    if (key === ACCOUNTS_KEY) this.accounts = new AccountStore();
    this.renderRecurring();
    this.renderProfile();
    this.renderHero();
    this.renderNotifications();
    this.renderBento();
    this.renderExpandedDashboard();
  }

  toast(message, type = 'success') {
    if (!this.dom.toasts) return;
    const styles = {
      success: { color: '#10B981', icon: 'lucide:check-circle-2' },
      error: { color: '#F43F5E', icon: 'lucide:alert-circle' },
      warn: { color: '#F59E0B', icon: 'lucide:alert-triangle' }
    };
    const { color, icon } = styles[type] || styles.success;
    const el = document.createElement('div');
    el.className = 'toast';
    el.style.setProperty('--c', color);
    el.innerHTML = `<iconify-icon icon="${icon}"></iconify-icon><span>${escapeHTML(message)}</span>`;
    this.dom.toasts.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 320);
    }, 3200);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  window.vaultFlowApp = new VaultFlowApp();
  window.vaultFlowApp.init();
});
