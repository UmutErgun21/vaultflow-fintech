'use strict';

(() => {
  const KEYS = {
    cards: 'vaultflow_cards_v1',
    frozen: 'vaultflow_card_frozen_v1',
    cardLimit: 'vaultflow_card_limit_v1',
    transactions: 'vaultflow_data_v1',
    portfolio: 'vaultflow_portfolio_v1',
    markets: 'vaultflow_market_watch_v1',
    trades: 'vaultflow_market_trades_v1',
    rates: 'vaultflow_rates_v1'
  };
  const categories = ['Maaş', 'Freelance/Ek Gelir', 'Kira & Aidat', 'Market & Gıda', 'Eğlence & Sosyal', 'Faturalar', 'Ulaşım', 'Teknoloji & Abonelik', 'Yatırım', 'Diğer'];
  const fallbackRates = { USDTRY: 45, EURTRY: 49, BTCUSD: 97000, XAUUSD: 2700, BIST100: 10042 };
  const savedRates = readStoredRates();
  window.vaultFlowRates = { ...fallbackRates, ...savedRates };
  const quotes = [
    { key: 'USD/TRY', label: 'USD / TRY', digits: 2 },
    { key: 'EUR/TRY', label: 'EUR / TRY', digits: 2 },
    { key: 'Gram Altın', label: 'Gram Altın', digits: 2 },
    { key: 'BTC/USDT', label: 'BTC / USDT', digits: 2 },
    { key: 'BTC/TRY', label: 'BTC / TRY', digits: 0 },
    { key: 'BIST 100', label: 'BIST 100', base: 10042, digits: 0 }
  ];
  const money = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 2 });
  const number = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 6 });
  const dateISO = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  };
  const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
  const read = (key, fallback) => {
    try {
      const value = JSON.parse(localStorage.getItem(key));
      return value ?? fallback;
    } catch (error) {
      return fallback;
    }
  };
  const write = (key, value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      toast('Değişiklik yerel depolamaya kaydedilemedi.', 'error');
      return false;
    }
  };
  const toast = (message, type = 'success') => {
    const stack = document.getElementById('toast-stack');
    if (!stack) return;
    const element = document.createElement('div');
    element.className = 'toast';
    element.style.setProperty('--c', type === 'error' ? '#F43F5E' : '#10B981');
    element.textContent = message;
    stack.appendChild(element);
    window.setTimeout(() => element.remove(), 3400);
  };
  const modal = (id, open) => {
    const element = document.getElementById(id);
    if (!element) return;
    element.classList.toggle('open', open);
    element.setAttribute('aria-hidden', String(!open));
    if (open) element.querySelector('input,button,select')?.focus();
  };
  const getTransactions = () => {
    const records = read(KEYS.transactions, []);
    return Array.isArray(records) ? records : [];
  };
  function readStoredRates() {
    try {
      const saved = JSON.parse(localStorage.getItem('vaultflow_rates_v1') || 'null');
      return saved && typeof saved === 'object' && typeof saved.rates === 'object' ? saved.rates : {};
    } catch (error) {
      console.warn('VaultFlow: cached market rates could not be read.', error);
      return {};
    }
  }
  const getRates = () => {
    const rates = window.vaultFlowRates || fallbackRates;
    return {
      'USD/TRY': Number(rates.USDTRY) || fallbackRates.USDTRY,
      'EUR/TRY': Number(rates.EURTRY) || fallbackRates.EURTRY,
      'Gram Altın': (Number(rates.XAUUSD) || fallbackRates.XAUUSD) * (Number(rates.USDTRY) || fallbackRates.USDTRY) / 31.1035,
      'BTC/USDT': Number(rates.BTCUSD) || fallbackRates.BTCUSD,
      'BTC/TRY': (Number(rates.BTCUSD) || fallbackRates.BTCUSD) * (Number(rates.USDTRY) || fallbackRates.USDTRY),
      'BIST 100': Number(rates.BIST100) || fallbackRates.BIST100
    };
  };
  let quickType = 'expense';

  const switchView = (view) => {
    const button = document.querySelector(`[data-view-target="${view}"]`);
    if (button) button.click();
    else if (view === 'overview') document.querySelector('[data-view-target="cockpit"]')?.click();
  };

  const initQuickTransaction = () => {
    const form = document.getElementById('quick-transaction-form');
    const categorySelect = document.getElementById('quick-tx-category');
    const accountSelect = document.getElementById('quick-tx-account');
    const transferTo = document.getElementById('quick-tx-transfer-to');
    if (!form || !categorySelect || !accountSelect || !transferTo) return;
    categorySelect.innerHTML = categories.map((item) => `<option value="${escapeHTML(item)}">${escapeHTML(item)}</option>`).join('');
    const renderAccounts = () => {
      const accounts = window.vaultFlowApp?.accounts?.items || [];
      const options = accounts.map((item) => `<option value="${escapeHTML(item.id)}">${escapeHTML(item.name)} · ${escapeHTML(item.currency || 'TRY')}</option>`).join('');
      const currentSource = accountSelect.value;
      const currentTarget = transferTo.value;
      accountSelect.innerHTML = options;
      transferTo.innerHTML = options;
      if (accounts.some((item) => item.id === currentSource)) accountSelect.value = currentSource;
      if (accounts.some((item) => item.id === currentTarget && item.id !== accountSelect.value)) transferTo.value = currentTarget;
      if (transferTo.value === accountSelect.value && accounts.length > 1) {
        transferTo.value = accounts.find((item) => item.id !== accountSelect.value)?.id || '';
      }
      updateQuickCurrency();
    };
    const updateQuickCurrency = () => {
      const accounts = window.vaultFlowApp?.accounts?.items || [];
      const source = accounts.find((item) => item.id === accountSelect.value);
      const target = accounts.find((item) => item.id === transferTo.value);
      const currencyLabel = document.querySelector('[data-quick-currency-label]');
      if (currencyLabel) currencyLabel.textContent = source?.currency || 'TRY';
      const conversion = document.getElementById('quick-transfer-conversion');
      if (conversion && source && target) {
        const sourceRate = Number(window.vaultFlowRates?.[`${source.currency}TRY`]) || (source.currency === 'EUR' ? 49 : source.currency === 'USD' ? 45 : 1);
        const targetRate = Number(window.vaultFlowRates?.[`${target.currency}TRY`]) || (target.currency === 'EUR' ? 49 : target.currency === 'USD' ? 45 : 1);
        conversion.textContent = `1 ${source.currency || 'TRY'} ≈ ${(sourceRate / targetRate).toLocaleString('tr-TR', { maximumFractionDigits: 4 })} ${target.currency || 'TRY'} · Gösterge kur`;
      }
    };
    renderAccounts();
    accountSelect.addEventListener('change', () => {
      if (transferTo.value === accountSelect.value) {
        const other = [...transferTo.options].find((option) => option.value !== accountSelect.value);
        if (other) transferTo.value = other.value;
      }
      updateQuickCurrency();
    });
    transferTo.addEventListener('change', updateQuickCurrency);
    document.addEventListener('vaultflow:rates-updated', updateQuickCurrency);
    document.addEventListener('vaultflow:updated', (event) => {
      if (event.detail?.key === 'vaultflow_accounts_v1') renderAccounts();
    });

    document.querySelectorAll('[data-quick-type]').forEach((button) => button.addEventListener('click', () => {
      quickType = button.dataset.quickType;
      document.querySelectorAll('[data-quick-type]').forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
      const transfer = quickType === 'transfer';
      document.querySelector('[data-quick-category-field]').hidden = transfer;
      document.querySelector('[data-quick-transfer-fields]').hidden = !transfer;
      document.getElementById('quick-transaction-title').textContent = transfer ? 'Para Transferi' : quickType === 'income' ? 'Gelir Ekle' : 'Gider Ekle';
      document.getElementById('quick-transaction-form').querySelector('[type="submit"]').textContent = transfer ? 'Transferi Kaydet' : 'İşlemi Kaydet';
      if (quickType === 'income') categorySelect.value = 'Maaş';
      else if (!transfer) categorySelect.value = 'Market & Gıda';
    }));

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const app = window.vaultFlowApp;
      const amount = Math.round(Number(document.getElementById('quick-tx-amount').value) * 100) / 100;
      const description = document.getElementById('quick-tx-description').value.trim();
      const date = document.getElementById('quick-tx-date').value;
      if (!app || !Number.isFinite(amount) || amount <= 0 || !description || !date) {
        toast('Tutar, açıklama ve tarih alanlarını kontrol edin.', 'error');
        return;
      }
      const type = quickType;
      const accounts = app.accounts.items;
      const source = accounts.find((account) => account.id === accountSelect.value);
      const target = accounts.find((account) => account.id === transferTo.value);
      if (!source || (type === 'transfer' && (!target || target.id === source.id))) {
        toast('Kaynak ve hedef cüzdanları kontrol edin.', 'error');
        return;
      }
      const sourceRate = Number(window.vaultFlowRates?.[`${source.currency}TRY`]) || (source.currency === 'EUR' ? 49 : source.currency === 'USD' ? 45 : 1);
      const targetRate = target
        ? Number(window.vaultFlowRates?.[`${target.currency}TRY`]) || (target.currency === 'EUR' ? 49 : target.currency === 'USD' ? 45 : 1)
        : 1;
      const amountTRY = Math.round(amount * sourceRate * 100) / 100;
      const balance = app.getAccountBalances().get(source.id) || 0;
      if (type === 'transfer' && amount > balance) {
        toast(`Yetersiz bakiye. Kullanılabilir tutar: ${new Intl.NumberFormat('tr-TR', { style: 'currency', currency: source.currency || 'TRY' }).format(balance)}.`, 'error');
        return;
      }
      const record = {
        type,
        amount: amountTRY,
        nativeAmount: amount,
        currency: source.currency || 'TRY',
        description,
        category: type === 'transfer' ? 'Transfer' : categorySelect.value,
        date,
        accountId: accountSelect.value,
        ...(type === 'transfer' ? { transferTo: transferTo.value, targetAmount: Math.round(amountTRY / targetRate * 100) / 100 } : {})
      };
      if (!app.store.add(record)) {
        toast('İşlem tarayıcı depolama alanına kaydedilemedi.', 'error');
        return;
      }
      app.render();
      form.reset();
      renderAccounts();
      document.getElementById('quick-tx-date').value = dateISO();
      modal('quick-transaction-backdrop', false);
      toast(type === 'income' ? 'Gelir kaydedildi.' : type === 'transfer' ? 'Transfer kaydedildi; net varlık etkilenmedi.' : 'Gider kaydedildi.');
    });
    document.getElementById('quick-tx-date').value = dateISO();
  };

  const initCards = () => {
    const limitRange = document.getElementById('card-limit-range');
    const savedLimit = Number(read(KEYS.cardLimit, 35000)) || 35000;
    if (limitRange) limitRange.value = String(Math.max(Number(limitRange.min), Math.min(Number(limitRange.max), savedLimit)));
    const updateLimitLabel = () => {
      const output = document.getElementById('card-limit-value');
      if (output && limitRange) output.textContent = money.format(Number(limitRange.value));
    };
    limitRange?.addEventListener('input', updateLimitLabel);
    updateLimitLabel();

    const renderCards = () => {
      const host = document.getElementById('extra-cards-grid');
      if (!host) return;
      const cards = read(KEYS.cards, []);
      host.innerHTML = Array.isArray(cards) ? cards.map((card) => `
        <article class="new-virtual-card ${escapeHTML(card.color)}" data-extra-card="${escapeHTML(card.id)}" style="position:relative">
          ${card.frozen ? '<span class="card-freeze-badge">Kart Donduruldu</span>' : ''}
          <div class="virtual-card-top"><strong>VaultFlow · ${escapeHTML(card.name)}</strong><span>V</span></div>
          <div class="virtual-card-number">•••• · •••• · •••• · ${escapeHTML(card.last4)}</div>
          <div class="virtual-card-bottom"><span class="virtual-card-holder">UMUT ERGÜN</span><span class="virtual-card-expiry">12/29</span></div>
          <button type="button" class="card-action card-delete" data-extra-card-freeze="${escapeHTML(card.id)}" aria-pressed="${String(Boolean(card.frozen))}">${card.frozen ? 'Kartı Aç' : 'Dondur'}</button>
        </article>`).join('') : '';
    };
    const updateFreezeUI = () => {
      const frozen = Boolean(read(KEYS.frozen, false));
      document.querySelectorAll('.virtual-card:not(.new-virtual-card)').forEach((card) => {
        card.classList.toggle('is-frozen', frozen);
        let badge = card.querySelector('[data-frozen-badge]');
        if (frozen && !badge) {
          badge = document.createElement('span');
          badge.className = 'card-freeze-badge';
          badge.dataset.frozenBadge = 'true';
          badge.textContent = 'Kart Donduruldu';
          card.appendChild(badge);
        } else if (!frozen) badge?.remove();
      });
      document.querySelectorAll('[data-card-action="freeze"]').forEach((button) => {
        button.setAttribute('aria-pressed', String(frozen));
        button.lastChild.textContent = frozen ? 'Donduruldu' : 'Dondur';
      });
      document.querySelectorAll('#virtual-card-state').forEach((state) => {
        state.textContent = frozen ? 'Kart Donduruldu · İşlemlere kapalı' : 'Kartın kullanıma hazır';
        state.classList.toggle('is-frozen', frozen);
      });
      document.querySelectorAll('[data-monthly-card-limit]').forEach((item) => {
        item.textContent = money.format(Number(read(KEYS.cardLimit, 35000)) || 35000);
      });
      renderCards();
    };
    updateFreezeUI();

    document.getElementById('card-limit-save')?.addEventListener('click', () => {
      if (write(KEYS.cardLimit, Number(limitRange?.value) || 35000)) {
        updateFreezeUI();
        modal('card-limit-backdrop', false);
        toast('Aylık kart limiti güncellendi.');
      }
    });
    document.getElementById('new-card-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const name = document.getElementById('new-card-name').value.trim();
      if (!name) return;
      const cards = read(KEYS.cards, []);
      const next = Array.isArray(cards) ? cards : [];
      next.push({
        id: window.crypto?.randomUUID?.() || `card_${Date.now()}`,
        name: name.slice(0, 32),
        color: document.getElementById('new-card-color').value,
        last4: String(Math.floor(1000 + Math.random() * 9000)),
        frozen: false,
        createdAt: Date.now()
      });
      if (!write(KEYS.cards, next)) return;
      event.currentTarget.reset();
      renderCards();
      modal('new-card-backdrop', false);
      toast('Sanal kart oluşturuldu.');
    });

    document.addEventListener('click', async (event) => {
      const action = event.target.closest('[data-card-action], [data-card-limit-open], [data-new-card], [data-copy-card], [data-extra-card-freeze]');
      if (!action) return;
      if (action.dataset.cardAction === 'details') {
        const panel = action.closest('.cockpit-card-panel');
        const details = panel?.querySelector('[data-card-details]');
        const show = !details?.classList.contains('is-visible');
        details?.classList.toggle('is-visible', show);
        action.setAttribute('aria-pressed', String(show));
        action.lastChild.textContent = show ? 'Detayları Gizle' : 'Detayları Göster';
        panel?.querySelectorAll('[data-card-cvv]').forEach((item) => { item.textContent = show ? '284' : '•••'; });
        return;
      }
      if (action.dataset.cardAction === 'freeze') {
        write(KEYS.frozen, !Boolean(read(KEYS.frozen, false)));
        updateFreezeUI();
        return;
      }
      if (action.hasAttribute('data-card-limit-open')) {
        limitRange.value = String(Number(read(KEYS.cardLimit, 35000)) || 35000);
        updateLimitLabel();
        modal('card-limit-backdrop', true);
      } else if (action.hasAttribute('data-new-card')) modal('new-card-backdrop', true);
      else if (action.dataset.copyCard) {
        const value = action.dataset.copyCard === 'cvv' ? '284' : '4532 8910 2341 4182';
        try {
          await navigator.clipboard.writeText(value);
          toast(`${action.dataset.copyCard === 'cvv' ? 'CVV' : 'Kart numarası'} kopyalandı.`);
        } catch (error) {
          toast('Kopyalama izni yok; kart detayını seçerek kopyalayın.', 'error');
        }
      } else if (action.dataset.extraCardFreeze) {
        const cards = read(KEYS.cards, []);
        const next = (Array.isArray(cards) ? cards : []).map((card) => card.id === action.dataset.extraCardFreeze ? { ...card, frozen: !card.frozen } : card);
        if (write(KEYS.cards, next)) renderCards();
      }
    });
  };

  const initStatement = () => {
    const open = () => {
      const now = new Date();
      const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const rows = getTransactions().filter((item) => String(item.date).startsWith(key)).sort((a, b) => b.date.localeCompare(a.date));
      const income = rows.filter((item) => item.type === 'income').reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
      const expense = rows.filter((item) => item.type === 'expense').reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
      const transfers = rows.filter((item) => item.type === 'transfer').length;
      document.getElementById('statement-period').textContent = now.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
      document.getElementById('statement-content').innerHTML = `
        <div class="statement-totals"><div class="statement-total"><span>Gelir</span><strong>${money.format(income)}</strong></div><div class="statement-total"><span>Gider</span><strong>${money.format(expense)}</strong></div><div class="statement-total"><span>Net Akış</span><strong>${money.format(income - expense)}</strong></div></div>
        <p class="market-disclaimer">${rows.length} işlem · ${transfers} transfer · Yalnızca seçili ayın yerel kayıtları</p>
        <div class="statement-table-wrap"><table class="statement-table"><thead><tr><th>Tarih</th><th>Açıklama</th><th>Kategori</th><th>Tutar</th></tr></thead><tbody>${rows.length ? rows.map((item) => `<tr><td>${escapeHTML(item.date)}</td><td>${escapeHTML(item.description)}</td><td>${escapeHTML(item.category)}</td><td>${item.type === 'income' ? '+' : item.type === 'expense' ? '−' : '↔'}${money.format(Number(item.amount) || 0)}</td></tr>`).join('') : '<tr><td colspan="4">Bu ay için işlem yok.</td></tr>'}</tbody></table></div>`;
      modal('statement-backdrop', true);
    };
    window.vaultFlowOpenStatement = open;
    document.getElementById('hero-export')?.addEventListener('click', open);
    document.querySelectorAll('[data-dashboard-action="report"]').forEach((button) => button.addEventListener('click', open));
    document.querySelectorAll('[data-report-action="pdf"]').forEach((button) => button.addEventListener('click', open));
    document.getElementById('statement-print')?.addEventListener('click', () => {
      document.body.classList.add('printing-statement');
      window.print();
    });
    window.addEventListener('afterprint', () => document.body.classList.remove('printing-statement'));
    document.getElementById('statement-csv')?.addEventListener('click', () => document.getElementById('export-csv-btn')?.click());
  };

  const parseCSV = (text) => {
    const firstLine = text.split(/\r?\n/, 1)[0] || '';
    const delimiters = [',', ';', '\t'];
    const delimiter = delimiters.map((candidate) => {
      let quoted = false;
      let count = 0;
      for (const character of firstLine) {
        if (character === '"') quoted = !quoted;
        else if (character === candidate && !quoted) count += 1;
      }
      return { candidate, count };
    }).sort((a, b) => b.count - a.count)[0].candidate;
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let index = 0; index < text.length; index += 1) {
      const character = text[index];
      if (character === '"' && quoted && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') quoted = !quoted;
      else if (character === delimiter && !quoted) {
        row.push(cell.trim());
        cell = '';
      } else if ((character === '\n' || character === '\r') && !quoted) {
        if (character === '\r' && text[index + 1] === '\n') index += 1;
        row.push(cell.trim());
        if (row.some(Boolean)) rows.push(row);
        row = [];
        cell = '';
      } else cell += character;
    }
    if (cell || row.length) {
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
    }
    return rows;
  };

  const normalizeHeader = (value) => String(value).trim().toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const parseImportDate = (value) => {
    const input = String(value || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(input)) {
      const date = new Date(`${input}T00:00:00`);
      return Number.isNaN(date.getTime()) ? '' : input;
    }
    const match = input.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    if (!match) return '';
    const date = new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1]));
    if (date.getFullYear() !== Number(match[3]) || date.getMonth() !== Number(match[2]) - 1 || date.getDate() !== Number(match[1])) return '';
    return `${match[3]}-${String(match[2]).padStart(2, '0')}-${String(match[1]).padStart(2, '0')}`;
  };
  const parseImportAmount = (value) => {
    let input = String(value || '').replace(/[\s\u00a0₺$€£]/g, '').replace(/[()]/g, (char) => char === '(' ? '-' : '');
    const comma = input.lastIndexOf(',');
    const dot = input.lastIndexOf('.');
    if (comma >= 0 && dot >= 0) {
      input = comma > dot ? input.replace(/\./g, '').replace(',', '.') : input.replace(/,/g, '');
    } else if (comma >= 0) input = input.replace(/\./g, '').replace(',', '.');
    const amount = Number(input);
    return Number.isFinite(amount) ? amount : NaN;
  };
  const categorizeImport = (description, suggested) => {
    const text = `${description} ${suggested || ''}`.toLocaleLowerCase('tr-TR');
    if (/migros|bim|a101|şok|sok|market|grocery|supermarket/.test(text)) return 'Market & Gıda';
    if (/kira|aidat|rent/.test(text)) return 'Kira & Aidat';
    if (/elektrik|su fatur|(^|[\s-])su($|[\s-])|doğalgaz|dogalgaz|internet|telefon fatur|fatura/.test(text)) return 'Faturalar';
    if (/maaş|maas|havale|salary|payroll/.test(text)) return /maaş|maas|salary|payroll/.test(text) ? 'Maaş' : 'Freelance/Ek Gelir';
    if (/netflix|spotify|icloud|abonelik|subscription/.test(text)) return 'Teknoloji & Abonelik';
    if (/ulaşım|ulasim|istanbulkart|uber|taxi|taksi/.test(text)) return 'Ulaşım';
    return categories.includes(suggested) ? suggested : 'Diğer';
  };
  const inferImportType = (description, typeValue, amount) => {
    const type = normalizeHeader(typeValue || '');
    if (/gelir|income|credit|alacak/.test(type)) return 'income';
    if (/gider|expense|debit|borc/.test(type)) return 'expense';
    if (/maaş|maas|havale|salary|payroll/i.test(description)) return 'income';
    return amount < 0 ? 'expense' : 'income';
  };

  const initCSVImport = () => {
    const form = document.getElementById('csv-import-form');
    const fileInput = document.getElementById('csv-import-file');
    const preview = document.getElementById('csv-import-preview');
    const message = document.getElementById('csv-import-message');
    const submit = document.getElementById('csv-import-submit');
    let pendingRows = [];
    document.getElementById('csv-import-open')?.addEventListener('click', () => modal('csv-import-backdrop', true));
    fileInput?.addEventListener('change', async () => {
      pendingRows = [];
      if (preview) preview.replaceChildren();
      if (submit) submit.disabled = true;
      if (message) message.textContent = '';
      const file = fileInput.files?.[0];
      if (!file) return;
      if (!file.name.toLocaleLowerCase('tr-TR').endsWith('.csv') || file.size > 5 * 1024 * 1024) {
        if (message) message.textContent = 'Yalnızca 5 MB altındaki .csv dosyaları desteklenir.';
        toast('CSV dosya türünü veya boyutunu kontrol edin.', 'error');
        return;
      }
      try {
        const content = (await file.text()).replace(/^\uFEFF/, '');
        const rows = parseCSV(content);
        if (!rows.length) throw new Error('Dosyada okunabilir CSV satırı bulunamadı.');
        const headers = rows[0].map(normalizeHeader);
        const hasHeader = headers.some((value) => /tarih|date|aciklama|description|amount|tutar|kategori|category/.test(value));
        const indexes = hasHeader ? {
          date: headers.findIndex((value) => /tarih|date/.test(value)),
          description: headers.findIndex((value) => /aciklama|description|memo|details|islem/.test(value)),
          amount: headers.findIndex((value) => /tutar|amount|value/.test(value)),
          category: headers.findIndex((value) => /kategori|category/.test(value)),
          type: headers.findIndex((value) => /tur|type|islem tipi/.test(value))
        } : { date: 0, description: 1, amount: 2, category: -1, type: -1 };
        if (indexes.date < 0 || indexes.description < 0 || indexes.amount < 0) {
          throw new Error('CSV başlıklarında tarih, açıklama ve tutar sütunları bulunmalı.');
        }
        const dataRows = rows.slice(hasHeader ? 1 : 0);
        pendingRows = dataRows.map((row) => {
          const description = String(row[indexes.description] || '').trim();
          const rawAmount = parseImportAmount(row[indexes.amount]);
          const date = parseImportDate(row[indexes.date]);
          if (!description || !date || !Number.isFinite(rawAmount) || rawAmount === 0) return null;
          const type = inferImportType(description, indexes.type >= 0 ? row[indexes.type] : '', rawAmount);
          const suggestedCategory = indexes.category >= 0 ? row[indexes.category] : '';
          return {
            date, description: description.slice(0, 80), amount: Math.round(Math.abs(rawAmount) * 100) / 100,
            type, category: categorizeImport(description, suggestedCategory)
          };
        }).filter(Boolean);
        if (!pendingRows.length) throw new Error('Geçerli tarih, açıklama ve sıfırdan farklı tutar içeren satır bulunamadı.');
        const shown = pendingRows.slice(0, 8);
        if (preview) preview.innerHTML = `<table class="statement-table"><thead><tr><th>Tarih</th><th>Açıklama</th><th>Kategori</th><th>Tür</th><th>Tutar</th></tr></thead><tbody>${shown.map((row) => `<tr><td>${escapeHTML(row.date)}</td><td>${escapeHTML(row.description)}</td><td>${escapeHTML(row.category)}</td><td>${row.type === 'income' ? 'Gelir' : 'Gider'}</td><td>${money.format(row.amount)}</td></tr>`).join('')}</tbody></table>`;
        if (message) message.textContent = `${pendingRows.length} satır hazır${dataRows.length > pendingRows.length ? ` · ${dataRows.length - pendingRows.length} geçersiz satır atlandı` : ''}${pendingRows.length > shown.length ? ` · İlk ${shown.length} satır önizleniyor` : ''}.`;
        if (submit) submit.disabled = false;
      } catch (error) {
        if (message) message.textContent = error.message || 'CSV dosyası okunamadı.';
        toast(error.message || 'CSV dosyası okunamadı.', 'error');
      }
    });
    form?.addEventListener('submit', (event) => {
      event.preventDefault();
      const app = window.vaultFlowApp;
      if (!app || !pendingRows.length) {
        toast('İçe aktarılacak geçerli satır bulunamadı.', 'error');
        return;
      }
      const previous = app.store.items;
      const next = [...previous, ...pendingRows.map((row) => ({
        ...row,
        id: window.crypto?.randomUUID?.() || `import_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        accountId: app.accounts.items[0]?.id,
        nativeAmount: row.amount,
        currency: 'TRY',
        createdAt: Date.now()
      }))];
      app.store.items = next;
      try {
        localStorage.setItem(KEYS.transactions, JSON.stringify(next));
      } catch (error) {
        app.store.items = previous;
        console.warn('VaultFlow: imported transactions could not be saved.', error);
        toast('Ekstre tarayıcı depolama alanına kaydedilemedi.', 'error');
        return;
      }
      app.render();
      const count = pendingRows.length;
      pendingRows = [];
      form.reset();
      if (preview) preview.replaceChildren();
      if (message) message.textContent = '';
      if (submit) submit.disabled = true;
      modal('csv-import-backdrop', false);
      toast(`${count} ekstre satırı içe aktarıldı ve kategorilendirildi.`);
    });
  };

  const initMarkets = () => {
    let liveSources = new Set();
    let lastUpdated = 0;
    const formatRate = (value, currency) => new Intl.NumberFormat('tr-TR', {
      style: 'currency', currency, maximumFractionDigits: currency === 'USD' || currency === 'EUR' ? 2 : 0
    }).format(value);
    const renderQuotes = () => {
      const host = document.getElementById('market-quote-grid');
      if (!host) return;
      const rates = getRates();
      const sourceFor = (key) => key.startsWith('BTC') ? liveSources.has('crypto') : key === 'Gram Altın' ? liveSources.has('gold') : key === 'BIST 100' ? false : liveSources.has('fx');
      host.innerHTML = quotes.map((quote) => {
        const value = rates[quote.key];
        const formatted = quote.key === 'BIST 100' ? number.format(value)
          : quote.key === 'BTC/USDT' ? formatRate(value, 'USD') : money.format(value);
        const live = sourceFor(quote.key);
        return `<article class="market-quote"><span>${escapeHTML(quote.label)}</span><strong>${escapeHTML(formatted)}</strong><small>${live ? 'Canlı kotasyon' : quote.key === 'BIST 100' ? 'Yerel gösterge' : 'Son bilinen / yedek değer'}</small></article>`;
      }).join('');
      const ratesForInput = getRates();
      const amount = Number(document.getElementById('market-convert-amount')?.value) || 0;
      const pair = document.getElementById('market-convert-pair')?.value || 'USD/TRY';
      const result = pair === 'USD/TRY' ? amount * ratesForInput['USD/TRY']
        : pair === 'EUR/TRY' ? amount * ratesForInput['EUR/TRY']
          : pair === 'TRY/USD' ? amount / ratesForInput['USD/TRY']
            : pair === 'TRY/EUR' ? amount / ratesForInput['EUR/TRY']
              : pair === 'BTC/USDT' ? amount * ratesForInput['BTC/USDT']
                : amount / ratesForInput['Gram Altın'];
      const output = document.getElementById('market-convert-result');
      if (output) output.textContent = `${number.format(amount)} ${pair.startsWith('TRY') || pair === 'Gram Altın' ? '₺' : pair === 'BTC/USDT' ? 'BTC' : pair.split('/')[0]} = ${pair === 'TRY/USD' || pair === 'TRY/EUR' || pair === 'Gram Altın' ? number.format(result) : pair === 'BTC/USDT' ? formatRate(result, 'USD') : money.format(result)} ${pair === 'TRY/USD' ? 'USD' : pair === 'TRY/EUR' ? 'EUR' : pair === 'Gram Altın' ? 'gram altın' : pair === 'BTC/USDT' ? 'USDT' : 'TRY'}`;
      const status = document.getElementById('dashboard-market-status');
      const statusLabel = document.getElementById('market-data-status-label');
      if (status) {
        const labels = [...liveSources].map((source) => source === 'fx' ? 'Döviz' : source === 'crypto' ? 'Kripto' : 'Altın');
        status.textContent = `${labels.length ? `${labels.join(', ')} canlı` : 'Canlı bağlantı yok; yedek değerler kullanılıyor'}${lastUpdated ? ` · Son güncelleme ${new Date(lastUpdated).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}` : ''}. Yatırım tavsiyesi değildir.`;
      }
      if (statusLabel) statusLabel.textContent = liveSources.size ? `${liveSources.size} canlı sağlayıcı` : 'Son bilinen / gösterge';
      renderRateEquivalents(ratesForInput);
    };

    const renderRateEquivalents = (rates) => {
      const app = window.vaultFlowApp;
      if (!app) return;
      const currencyFmt = (value, currency) => new Intl.NumberFormat('tr-TR', { style: 'currency', currency, maximumFractionDigits: 2 }).format(value);
      const cash = app.computeSummary().balance;
      const fx = document.getElementById('dashboard-liquid-fx');
      if (fx) fx.textContent = `Yaklaşık ${currencyFmt(cash / rates['USD/TRY'], 'USD')} · ${currencyFmt(cash / rates['EUR/TRY'], 'EUR')}`;
      const portfolio = read(KEYS.portfolio, []);
      const total = Array.isArray(portfolio) ? portfolio.reduce((sum, item) => sum + (Number(item.marketValue ?? item.cost) || 0), 0) : 0;
      const equivalent = document.getElementById('portfolio-market-equivalent');
      if (equivalent) equivalent.textContent = `Canlı kurla yaklaşık ${currencyFmt(total / rates['USD/TRY'], 'USD')} · ${currencyFmt(total / rates['EUR/TRY'], 'EUR')}`;
      const usd = document.getElementById('dashboard-usdtry');
      const eur = document.getElementById('dashboard-eurtry');
      const goldBtc = document.getElementById('dashboard-gold-btc');
      if (usd) usd.textContent = money.format(rates['USD/TRY']);
      if (eur) eur.textContent = money.format(rates['EUR/TRY']);
      if (goldBtc) goldBtc.textContent = `${money.format(rates['Gram Altın'])} / ${formatRate(rates['BTC/USDT'], 'USD')}`;
      app.renderProfile();
    };
    const loadJSON = async (url) => {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 9000);
      try {
        const response = await fetch(url, { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw new Error(`Market data request failed (${response.status}).`);
        return await response.json();
      } finally {
        window.clearTimeout(timeout);
      }
    };
    const updateLiveRates = async () => {
      const results = await Promise.allSettled([
        loadJSON('https://open.er-api.com/v6/latest/USD'),
        loadJSON('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd'),
        loadJSON('https://api.metals.live/v1/spot')
      ]);
      const next = { ...fallbackRates, ...(window.vaultFlowRates || {}) };
      const sources = new Set();
      const fx = results[0].status === 'fulfilled' ? results[0].value : null;
      const usdTRY = Number(fx?.rates?.TRY);
      const eurPerUSD = Number(fx?.rates?.EUR);
      if (usdTRY > 0 && eurPerUSD > 0) {
        next.USDTRY = usdTRY;
        next.EURTRY = usdTRY / eurPerUSD;
        sources.add('fx');
      }
      const bitcoin = results[1].status === 'fulfilled'
        ? Number(results[1].value?.bitcoin?.usd) : 0;
      if (bitcoin > 0) {
        next.BTCUSD = bitcoin;
        sources.add('crypto');
      }
      const metals = results[2].status === 'fulfilled' ? results[2].value : null;
      const gold = Array.isArray(metals)
        ? Number(metals.find((item) => item && Number(item.gold) > 0)?.gold)
        : Number(metals?.gold);
      if (gold > 0) {
        next.XAUUSD = gold;
        sources.add('gold');
      }
      window.vaultFlowRates = next;
      liveSources = sources;
      lastUpdated = Date.now();
      try {
        localStorage.setItem(KEYS.rates, JSON.stringify({ rates: next, updatedAt: lastUpdated, liveSources: [...sources] }));
      } catch (error) {
        console.warn('VaultFlow: live rates could not be cached.', error);
        toast('Piyasa verisi güncellendi ancak tarayıcıya kaydedilemedi.', 'error');
      }
      if (!sources.size) {
        console.warn('VaultFlow: market APIs are unavailable; using cached or fallback rates.');
      }
      renderQuotes();
      document.dispatchEvent(new CustomEvent('vaultflow:rates-updated', { detail: { rates: next, liveSources: [...sources], updatedAt: lastUpdated } }));
    };
    document.getElementById('market-convert-amount')?.addEventListener('input', renderQuotes);
    document.getElementById('market-convert-pair')?.addEventListener('change', renderQuotes);
    renderQuotes();
    updateLiveRates();
    window.setInterval(updateLiveRates, 600000);
    document.addEventListener('vaultflow:updated', (event) => {
      if (event.detail?.key === KEYS.portfolio) renderQuotes();
    });

    document.getElementById('market-trade-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const asset = document.getElementById('market-trade-asset').value;
      const side = document.getElementById('market-trade-side').value;
      const units = Number(document.getElementById('market-trade-amount').value);
      const rate = getRates()[asset];
      const amount = Math.round(units * rate * 100) / 100;
      if (!Number.isFinite(units) || units <= 0 || !Number.isFinite(amount) || amount <= 0) {
        toast('Geçerli bir miktar girin.', 'error');
        return;
      }
      const type = side === 'buy' ? 'expense' : 'income';
      const app = window.vaultFlowApp;
      if (!app) return;
      const trade = { id: window.crypto?.randomUUID?.() || `trade_${Date.now()}`, asset, side, units, rate, amount, date: dateISO() };
      if (!app.store.add({ type, amount, description: `${asset} ${side === 'buy' ? 'alım' : 'satım'} simülasyonu · ${number.format(units)}`, category: 'Yatırım', date: trade.date, asset, units, simulated: true })) {
        toast('Varlık işlemi tarayıcı depolama alanına kaydedilemedi.', 'error');
        return;
      }
      if (!write(KEYS.trades, [...read(KEYS.trades, []), trade])) return;
      app.render();
      event.currentTarget.reset();
      toast(`${asset} ${side === 'buy' ? 'alım' : 'satım'} simülasyonu kaydedildi.`);
    });
  };

  const initPalette = () => {
    const input = document.getElementById('cmd-input');
    const list = document.getElementById('cmd-list');
    if (!input || !list) return;
    const pages = [
      ['cockpit', 'Genel Bakış', 'lucide:layout-grid'], ['analytics', 'Analitik', 'lucide:chart-no-axes-combined'],
      ['goals', 'Hedefler', 'lucide:target'], ['cards', 'Kartlarım', 'lucide:credit-card'],
      ['bills', 'Fatura Takvimi', 'lucide:calendar-days'], ['markets', 'Döviz / Kripto', 'lucide:chart-candlestick'],
      ['recurring', 'Abonelikler ve Tekrarlayan İşlemler', 'lucide:repeat'], ['investments', 'Varlıklar ve Portföy', 'lucide:briefcase-business'],
      ['reports', 'Raporlar', 'lucide:file-chart-column-increasing'], ['profile', 'Ayarlar', 'lucide:settings-2'],
      ['transactions', 'İşlemler', 'lucide:arrow-left-right'], ['budgets', 'Bütçe Limitleri', 'lucide:chart-pie']
    ];
    const actions = [
      ['income', '+ Gelir Ekle', 'lucide:circle-plus'], ['expense', '+ Gider Ekle', 'lucide:circle-minus'],
      ['transfer', 'Cüzdanlar Arası Para Transferi', 'lucide:arrow-left-right'],
      ['import', 'Banka Ekstresi CSV İçe Aktar', 'lucide:file-up'],
      ['export', 'Hesap Özeti / PDF / CSV Dışa Aktar', 'lucide:download'], ['freeze', 'Kartı Dondur / Aç', 'lucide:snowflake']
    ];
    const render = () => {
      const query = input.value.trim().toLocaleLowerCase('tr-TR');
      const base = [
        ...pages.filter(([, label]) => label.toLocaleLowerCase('tr-TR').includes(query)).map(([view, label, icon]) => ({ label, icon, command: `view:${view}`, hint: 'Sayfa' })),
        ...actions.filter(([, label]) => label.toLocaleLowerCase('tr-TR').includes(query)).map(([action, label, icon]) => ({ label, icon, command: `action:${action}`, hint: 'Hızlı eylem' }))
      ];
      const tx = getTransactions().filter((item) => `${item.description} ${item.category}`.toLocaleLowerCase('tr-TR').includes(query));
      const categoryMatches = categories.filter((category) => category.toLocaleLowerCase('tr-TR').includes(query));
      if (query) {
        categoryMatches.slice(0, 4).forEach((category) => base.push({ label: category, icon: 'lucide:tag', command: `category:${category}`, hint: 'Kategori' }));
        tx.slice(0, 5).forEach((item) => base.push({ label: item.description, icon: item.type === 'income' ? 'lucide:arrow-down-left' : 'lucide:arrow-up-right', command: `transaction:${item.id}`, hint: money.format(Number(item.amount) || 0) }));
      }
      list.innerHTML = base.length ? base.map((item, index) => `<button type="button" class="cmd-item" data-palette-command="${escapeHTML(item.command)}" aria-selected="${index === 0}"><span class="cmd-item-left"><iconify-icon icon="${escapeHTML(item.icon)}"></iconify-icon>${escapeHTML(item.label)}</span><kbd class="kbd">${escapeHTML(item.hint)}</kbd></button>`).join('') : '<div class="empty">Eşleşme bulunamadı.</div>';
    };
    const open = document.getElementById('cmd-open-btn');
    open?.addEventListener('click', () => requestAnimationFrame(render));
    input.addEventListener('input', render);
    document.addEventListener('vaultflow:updated', render);
    input.addEventListener('keydown', (event) => {
      const options = [...list.querySelectorAll('[data-palette-command]')];
      const current = options.findIndex((option) => option.getAttribute('aria-selected') === 'true');
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const offset = event.key === 'ArrowDown' ? 1 : -1;
        const next = (current + offset + options.length) % options.length;
        options.forEach((option, index) => option.setAttribute('aria-selected', String(index === next)));
        options[next]?.scrollIntoView({ block: 'nearest' });
      } else if (event.key === 'Enter' && options.length) {
        event.preventDefault();
        options[Math.max(0, current)]?.click();
      }
    });
    list.addEventListener('click', (event) => {
      const button = event.target.closest('[data-palette-command]');
      if (!button) return;
      const [kind, value] = button.dataset.paletteCommand.split(':');
      document.getElementById('cmd-backdrop').classList.remove('open');
      document.getElementById('cmd-backdrop').setAttribute('aria-hidden', 'true');
      if (kind === 'view') switchView(value);
      else if (kind === 'action' && ['income', 'expense'].includes(value)) openQuick(value);
      else if (kind === 'action' && value === 'transfer') openQuick('transfer');
      else if (kind === 'action' && value === 'import') modal('csv-import-backdrop', true);
      else if (kind === 'action' && value === 'export') openStatementFromPalette();
      else if (kind === 'action' && value === 'freeze') document.querySelector('[data-card-action="freeze"]')?.click();
      else if (kind === 'category') {
        switchView('transactions');
        const select = document.getElementById('category-filter');
        if (select) { select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); }
      } else if (kind === 'transaction') {
        const target = getTransactions().find((item) => item.id === value);
        switchView('transactions');
        const search = document.getElementById('history-search');
        if (search && target) { search.value = target.description; search.dispatchEvent(new Event('input', { bubbles: true })); }
      }
    });
    render();
  };

  function openQuick(type = 'expense') {
    modal('quick-transaction-backdrop', true);
    const button = document.querySelector(`[data-quick-type="${type}"]`);
    button?.click();
  }
  function openStatementFromPalette() {
    window.vaultFlowOpenStatement?.();
  }

  const initEvents = () => {
    const openQuickCapture = (event) => {
      const target = event.target.closest('#topbar-new-tx, #hero-quick-add, [data-dashboard-action="income"], [data-dashboard-action="expense"], [data-dashboard-action="transfer"]');
      if (!target) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const type = target.dataset.dashboardAction || 'expense';
      openQuick(type === 'transfer' ? 'transfer' : type);
    };
    document.addEventListener('click', openQuickCapture, true);
    document.addEventListener('click', (event) => {
      if (event.target.closest('#hero-export, [data-dashboard-action="report"], [data-report-action="pdf"]')) {
        event.preventDefault();
        event.stopImmediatePropagation();
        openStatementFromPalette();
      }
    }, true);
    document.querySelectorAll('[data-modal-close]').forEach((button) => button.addEventListener('click', () => {
      const backdrop = button.closest('.finance-backdrop');
      if (backdrop) modal(backdrop.id, false);
    }));
    document.querySelectorAll('.finance-backdrop').forEach((backdrop) => backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) modal(backdrop.id, false);
    }));
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') document.querySelectorAll('.finance-backdrop.open').forEach((element) => modal(element.id, false));
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') requestAnimationFrame(() => document.getElementById('cmd-input')?.select());
    });
    document.getElementById('market-convert-amount')?.addEventListener('focus', () => switchView('markets'));
    document.getElementById('market-trade-form')?.addEventListener('focusin', () => switchView('markets'), { once: true });
  };

  const start = () => {
    initQuickTransaction();
    initCards();
    initStatement();
    initCSVImport();
    initMarkets();
    initPalette();
    initEvents();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();