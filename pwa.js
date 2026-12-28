(function () {
  'use strict';

  const isNativeApp = Boolean(
    window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.iosBridge
  );
  if (isNativeApp) return;

  const isStandalone = Boolean(
    window.navigator.standalone === true ||
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
  );

  const ua = navigator.userAgent || '';
  const isIOS = /iP(hone|ad|od)/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafari = isIOS && !/CriOS|FxiOS|OPiOS|EdgiOS/i.test(ua);

  const COPY = {
    ru: {
      bannerTitle: 'Добавь My Finance на экран Домой',
      bannerSub: 'Откроется на весь экран без Safari и будет работать 100% оффлайн',
      step1Ios: 'Нажми «Поделиться» внизу Safari',
      step1NonSafari: 'Открой эту ссылку в Safari, затем нажми «Поделиться»',
      step2Ios: 'Пролистай вниз → «На экран «Домой»»',
      step3Ios: 'Нажми «Добавить» в правом верхнем углу',
      installBtn: 'Установить приложение',
      howBtn: 'Как добавить',
      secApp: 'Приложение (Web / iOS)',
      setHomeTitle: 'Добавить на экран Домой',
      setHomeSub: 'Полноэкранный режим + 100% оффлайн',
      setHomeDoneTitle: 'Установлено на экран Домой',
      setHomeDoneSub: 'Работает на весь экран и без интернета',
      setPrivTitle: '100% Оффлайн · Приватность',
      setPrivSub: 'Все данные хранятся только на этом телефоне. Без сервера и регистрации.',
      doneBadge: 'Активно ✓',
      verSuffix: ' · Web / Safari'
    },
    uk: {
      bannerTitle: 'Додай My Finance на екран «Додому»',
      bannerSub: 'Відкриється на весь екран без Safari і працюватиме 100% офлайн',
      step1Ios: 'Натисни «Поділитися» внизу Safari',
      step1NonSafari: 'Відкрий це посилання в Safari, потім натисни «Поділитися»',
      step2Ios: 'Прогорни вниз → «На екран «Додому»»',
      step3Ios: 'Натисни «Додати» у правому верхньому куті',
      installBtn: 'Встановити додаток',
      howBtn: 'Як додати',
      secApp: 'Додаток (Web / iOS)',
      setHomeTitle: 'Додати на екран «Додому»',
      setHomeSub: 'Повноекранний режим + 100% офлайн',
      setHomeDoneTitle: 'Встановлено на екран «Додому»',
      setHomeDoneSub: 'Працює на весь екран і без інтернету',
      setPrivTitle: '100% Офлайн · Приватність',
      setPrivSub: 'Усі дані зберігаються лише на цьому телефоні. Без сервера та реєстрації.',
      doneBadge: 'Активно ✓',
      verSuffix: ' · Web / Safari'
    },
    en: {
      bannerTitle: 'Add My Finance to Home Screen',
      bannerSub: 'Opens full-screen like a native app & works 100% offline',
      step1Ios: 'Tap the Share button at the bottom of Safari',
      step1NonSafari: 'Open this link in Safari, then tap the Share button',
      step2Ios: 'Scroll down → "Add to Home Screen"',
      step3Ios: 'Tap "Add" in the top-right corner',
      installBtn: 'Install App',
      howBtn: 'How to add',
      secApp: 'App (Web / iOS)',
      setHomeTitle: 'Add to Home Screen',
      setHomeSub: 'Full-screen mode + 100% offline',
      setHomeDoneTitle: 'Added to Home Screen',
      setHomeDoneSub: 'Running full-screen & offline-ready',
      setPrivTitle: '100% Offline · Private',
      setPrivSub: 'All data stays only on this device. No servers, no account needed.',
      doneBadge: 'Active ✓',
      verSuffix: ' · Web / Safari'
    },
    de: {
      bannerTitle: 'My Finance zum Home-Bildschirm',
      bannerSub: 'Vollbild wie eine echte App & funktioniert 100% offline',
      step1Ios: 'Tippe unten in Safari auf „Teilen“',
      step1NonSafari: 'Öffne diesen Link in Safari und tippe auf „Teilen“',
      step2Ios: 'Nach unten scrollen → „Zum Home-Bildschirm“',
      step3Ios: 'Oben rechts auf „Hinzufügen“ tippen',
      installBtn: 'App installieren',
      howBtn: 'Anleitung',
      secApp: 'App (Web / iOS)',
      setHomeTitle: 'Zum Home-Bildschirm',
      setHomeSub: 'Vollbildmodus + 100% offline',
      setHomeDoneTitle: 'Auf dem Home-Bildschirm',
      setHomeDoneSub: 'Läuft im Vollbild & komplett offline',
      setPrivTitle: '100% Offline · Datenschutz',
      setPrivSub: 'Alle Daten bleiben nur auf diesem Gerät. Kein Server, kein Konto.',
      doneBadge: 'Aktiv ✓',
      verSuffix: ' · Web / Safari'
    }
  };

  function getLang() {
    try {
      const raw = localStorage.getItem('my_finance_ios_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && COPY[parsed.lang]) return parsed.lang;
      }
    } catch (_) {}
    const htmlLang = (document.documentElement.lang || 'ru').slice(0, 2);
    return COPY[htmlLang] ? htmlLang : 'ru';
  }

  function t(key) {
    return (COPY[getLang()] || COPY.ru)[key] || COPY.ru[key];
  }

  // Register offline Service Worker
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
    });
  }

  // Keep iOS status bar & theme-color in sync with Dark / Light / Auto mode
  function syncThemeColor() {
    const meta = document.getElementById('meta-theme-color');
    if (!meta) return;
    const explicit = document.documentElement.getAttribute('data-theme');
    const prefersLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
    const isLight = explicit === 'light' || (!explicit && prefersLight);
    meta.setAttribute('content', isLight ? '#F2F2F7' : '#0D1015');
  }

  const themeObserver = new MutationObserver(syncThemeColor);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'lang'] });
  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', syncThemeColor);
  }
  syncThemeColor();

  // Hide native .ipa-only settings sections in Safari PWA (keep DOM intact so app.js never errors)
  function hideNativeOnlySettings() {
    ['sec-security-lbl', 'sec-notif-lbl', 'sec-ap-lbl'].forEach((id) => {
      const titleEl = document.getElementById(id);
      if (!titleEl) return;
      titleEl.classList.add('hidden');
      const next = titleEl.nextElementSibling;
      if (next && next.classList.contains('set-group')) {
        next.classList.add('hidden');
      }
    });

    // Update footer version label cleanly
    const settingsSec = document.getElementById('view-settings');
    if (settingsSec) {
      const divs = settingsSec.querySelectorAll('div');
      const lastDiv = divs[divs.length - 1];
      if (lastDiv && /My Finance · v/.test(lastDiv.textContent) && !lastDiv.dataset.pwaTagged) {
        lastDiv.dataset.pwaTagged = '1';
        lastDiv.dataset.baseVer = lastDiv.textContent.trim();
      }
    }
  }

  // Inject clean Safari PWA Home Screen & Offline Privacy group at top of Settings
  function ensureSettingsPwaCard() {
    const settingsSec = document.getElementById('view-settings');
    if (!settingsSec) return;
    if (!document.getElementById('pwa-settings-wrap')) {
      const wrap = document.createElement('div');
      wrap.id = 'pwa-settings-wrap';
      wrap.innerHTML = `
        <div class="set-group-title" id="pwa-sec-title"></div>
        <div class="set-group">
          <div class="set-row" id="pwa-home-row">
            <div class="set-row-left">
              <div class="set-squircle" style="background: var(--teal); color: #04130F;">📲</div>
              <div>
                <div class="set-label" id="pwa-home-title"></div>
                <div class="set-sub" id="pwa-home-sub"></div>
              </div>
            </div>
            <button class="pill-btn" id="pwa-home-btn" type="button"></button>
          </div>
          <div class="set-row">
            <div class="set-row-left">
              <div class="set-squircle" style="background: var(--green); color: #04130F;">🔒</div>
              <div>
                <div class="set-label" id="pwa-priv-title"></div>
                <div class="set-sub" id="pwa-priv-sub"></div>
              </div>
            </div>
          </div>
        </div>
      `;
      settingsSec.insertBefore(wrap, settingsSec.firstChild);

      document.getElementById('pwa-home-btn').addEventListener('click', () => {
        if (isStandalone) return;
        if (deferredPrompt) {
          triggerAndroidInstall();
        } else {
          openInstallSheet(true);
        }
      });
    }
  }

  // Android / Chromium beforeinstallprompt support
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    renderPwaUi();
  });

  function triggerAndroidInstall() {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    deferredPrompt.userChoice.finally(() => {
      deferredPrompt = null;
      closeInstallSheet();
      renderPwaUi();
    });
  }

  // Create sleek iOS Safari "Add to Home Screen" floating guide modal/banner
  const SHARE_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px; color:var(--teal);"><path d="M12 3v12"/><path d="M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>';

  function ensureInstallSheet() {
    if (document.getElementById('pwa-install-banner')) return;
    const banner = document.createElement('div');
    banner.id = 'pwa-install-banner';
    banner.className = 'pwa-banner hidden';
    banner.innerHTML = `
      <div class="pwa-banner-head">
        <img src="./apple-touch-icon.png" alt="My Finance" class="pwa-banner-ico" />
        <div class="pwa-banner-titles">
          <div class="pwa-banner-title" id="pwa-b-title"></div>
          <div class="pwa-banner-sub" id="pwa-b-sub"></div>
        </div>
        <button class="pwa-banner-close" id="pwa-b-close" type="button" aria-label="Close">×</button>
      </div>
      <div class="pwa-steps" id="pwa-b-steps"></div>
      <button class="btn-primary hidden" id="pwa-b-install" type="button" style="margin-top:10px;"></button>
      <div class="pwa-safari-arrow" id="pwa-b-arrow"></div>
    `;
    document.body.appendChild(banner);

    document.getElementById('pwa-b-close').addEventListener('click', () => {
      try { sessionStorage.setItem('mf_pwa_banner_closed', '1'); } catch (_) {}
      closeInstallSheet();
    });
    document.getElementById('pwa-b-install').addEventListener('click', triggerAndroidInstall);
  }

  function openInstallSheet(force) {
    ensureInstallSheet();
    renderPwaUi();
    if (!force) {
      if (isStandalone) return;
      try {
        if (sessionStorage.getItem('mf_pwa_banner_closed') === '1') return;
      } catch (_) {}
      const welcome = document.getElementById('welcome-backdrop');
      if (welcome && !welcome.classList.contains('hidden')) return;
    }
    const el = document.getElementById('pwa-install-banner');
    if (el) el.classList.remove('hidden');
  }

  function closeInstallSheet() {
    const el = document.getElementById('pwa-install-banner');
    if (el) el.classList.add('hidden');
  }

  function renderPwaUi() {
    ensureSettingsPwaCard();
    ensureInstallSheet();

    const secTitle = document.getElementById('pwa-sec-title');
    const homeTitle = document.getElementById('pwa-home-title');
    const homeSub = document.getElementById('pwa-home-sub');
    const homeBtn = document.getElementById('pwa-home-btn');
    const privTitle = document.getElementById('pwa-priv-title');
    const privSub = document.getElementById('pwa-priv-sub');

    if (secTitle) secTitle.textContent = t('secApp');
    if (privTitle) privTitle.textContent = t('setPrivTitle');
    if (privSub) privSub.textContent = t('setPrivSub');

    if (homeTitle && homeSub && homeBtn) {
      if (isStandalone) {
        homeTitle.textContent = t('setHomeDoneTitle');
        homeSub.textContent = t('setHomeDoneSub');
        homeBtn.textContent = t('doneBadge');
        homeBtn.style.background = 'var(--green-soft)';
        homeBtn.style.color = 'var(--green)';
        homeBtn.style.pointerEvents = 'none';
      } else {
        homeTitle.textContent = t('setHomeTitle');
        homeSub.textContent = t('setHomeSub');
        homeBtn.textContent = deferredPrompt ? t('installBtn') : t('howBtn');
        homeBtn.style.background = '';
        homeBtn.style.color = '';
        homeBtn.style.pointerEvents = '';
      }
    }

    const bTitle = document.getElementById('pwa-b-title');
    const bSub = document.getElementById('pwa-b-sub');
    const bSteps = document.getElementById('pwa-b-steps');
    const bInstall = document.getElementById('pwa-b-install');
    const bArrow = document.getElementById('pwa-b-arrow');

    if (bTitle) bTitle.textContent = t('bannerTitle');
    if (bSub) bSub.textContent = t('bannerSub');

    if (bSteps && bInstall && bArrow) {
      if (deferredPrompt) {
        bSteps.classList.add('hidden');
        bArrow.classList.add('hidden');
        bInstall.classList.remove('hidden');
        bInstall.textContent = t('installBtn');
      } else {
        bSteps.classList.remove('hidden');
        bInstall.classList.add('hidden');
        bArrow.classList.toggle('hidden', !isSafari);
        const step1 = isSafari || !isIOS ? t('step1Ios') : t('step1NonSafari');
        bSteps.innerHTML = `
          <div class="pwa-step"><span class="pwa-num">1</span><span>${step1} ${SHARE_SVG}</span></div>
          <div class="pwa-step"><span class="pwa-num">2</span><span>${t('step2Ios')}</span></div>
          <div class="pwa-step"><span class="pwa-num">3</span><span>${t('step3Ios')}</span></div>
        `;
      }
    }

    const settingsSec = document.getElementById('view-settings');
    if (settingsSec) {
      const tagged = settingsSec.querySelector('[data-pwa-tagged="1"]');
      if (tagged && tagged.dataset.baseVer) {
        tagged.textContent = tagged.dataset.baseVer + t('verSuffix');
      }
    }
  }

  function init() {
    hideNativeOnlySettings();
    renderPwaUi();

    // Re-localize automatically when language changes in Welcome or Settings
    const selLang = document.getElementById('sel-lang');
    if (selLang) selLang.addEventListener('change', () => setTimeout(renderPwaUi, 30));
    const wLangs = document.getElementById('w-langs');
    if (wLangs) wLangs.addEventListener('click', () => setTimeout(renderPwaUi, 30));

    // Show the Safari "Add to Home Screen" guide cleanly right after the user finishes Welcome
    const wStart = document.getElementById('w-start-btn');
    if (wStart) {
      wStart.addEventListener('click', () => {
        setTimeout(() => {
          renderPwaUi();
          if (!isStandalone) openInstallSheet(false);
        }, 450);
      });
    }

    // If user already completed Welcome earlier and opened in Safari (not yet standalone), show gentle prompt
    if (!isStandalone) {
      setTimeout(() => {
        const welcome = document.getElementById('welcome-backdrop');
        if (!welcome || welcome.classList.contains('hidden')) {
          openInstallSheet(false);
        }
      }, 900);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
