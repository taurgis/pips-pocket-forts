/* Pip's Pocket Forts — classic compatibility bootstrap (ES5 syntax only).
 *
 * Loaded in index.html as a CLASSIC script, immediately before the deferred
 * module bundle, so it runs first on every browser — including browsers that
 * cannot parse the ES2022 module bundle at all. It probes the syntax and APIs
 * the production bundle needs (floor: Safari/iOS 15, Chrome/Edge 111,
 * Firefox 114 — lowered from 16.4 on 2026-12-21 at the user's request; see
 * docs/research/compatibility-audit.md).
 *
 * If any probe fails it:
 *   1. sets window.__PIP_UNSUPPORTED__ = true (src/main.js reads this flag and
 *      skips boot(), so the 3D app never starts on an unsupported browser),
 *   2. hides #loading and shows #unsupported with a localized message
 *      (all sixteen languages of the game, nl when the language is unknown),
 * so old browsers never hang on the loading spinner.
 *
 * On supported browsers it changes nothing; the module bundle boots normally.
 *
 * Keep this file strictly ES5: tools/compat-lint.mjs parses it with acorn at
 * ecmaVersion 5 and tests/compat-bootstrap.test.js exercises it with stubs.
 * Only reference window, document, navigator and (guarded) window.console.
 */
(function () {
  'use strict';

  var FLOOR = 'Chrome/Edge 111+, Firefox 114+, Safari 15+ (iPhone/iPad: iOS 15+)';

  var MESSAGES = {
    nl: {
      title: 'Je browser heeft een update nodig',
      text: 'Pocket Forts is een 3D-spel en heeft een moderne browser met WebGL 2 nodig. Gebruik ' + FLOOR + '. Op dit apparaat kan de 3D-versie niet starten.',
      detail: 'Ontbrekende ondersteuning'
    },
    fr: {
      title: 'Votre navigateur doit être mis à jour',
      text: 'Pocket Forts est un jeu 3D qui nécessite un navigateur moderne avec WebGL 2. Utilisez ' + FLOOR + '. Sur cet appareil, la version 3D ne peut pas démarrer.',
      detail: 'Support manquant'
    },
    de: {
      title: 'Dein Browser braucht ein Update',
      text: 'Pocket Forts ist ein 3D-Spiel und benötigt einen modernen Browser mit WebGL 2. Nutze ' + FLOOR + '. Auf diesem Gerät kann die 3D-Version nicht starten.',
      detail: 'Fehlende Unterstützung'
    },
    en: {
      title: 'Your browser needs an update',
      text: 'Pocket Forts is a 3D game and needs a modern browser with WebGL 2. Use ' + FLOOR + '. The 3D version cannot start on this device.',
      detail: 'Missing support'
    },
    es: {
      title: 'Tu navegador necesita una actualización',
      text: 'Pocket Forts es un juego 3D y necesita un navegador moderno con WebGL 2. Usa ' + FLOOR + '. En este dispositivo la versión 3D no puede arrancar.',
      detail: 'Falta compatibilidad'
    },
    pt: {
      title: 'Seu navegador precisa de atualização',
      text: 'Pocket Forts é um jogo 3D e precisa de um navegador moderno com WebGL 2. Use ' + FLOOR + '. Neste aparelho a versão 3D não consegue iniciar.',
      detail: 'Suporte ausente'
    },
    it: {
      title: 'Il tuo browser va aggiornato',
      text: 'Pocket Forts è un gioco 3D e richiede un browser moderno con WebGL 2. Usa ' + FLOOR + '. Su questo dispositivo la versione 3D non può partire.',
      detail: 'Supporto mancante'
    },
    pl: {
      title: 'Przeglądarka wymaga aktualizacji',
      text: 'Pocket Forts to gra 3D i potrzebuje nowoczesnej przeglądarki z WebGL 2. Użyj: ' + FLOOR + '. Na tym urządzeniu wersja 3D nie może się uruchomić.',
      detail: 'Brakuje obsługi'
    },
    id: {
      title: 'Browser perlu diperbarui',
      text: 'Pocket Forts adalah game 3D dan memerlukan browser modern dengan WebGL 2. Gunakan ' + FLOOR + '. Di perangkat ini versi 3D tidak bisa dijalankan.',
      detail: 'Dukungan yang kurang'
    },
    tr: {
      title: 'Tarayıcının güncellenmesi gerekiyor',
      text: 'Pocket Forts bir 3D oyundur ve WebGL 2 destekli modern bir tarayıcı ister. Şunu kullan: ' + FLOOR + '. Bu cihazda 3D sürüm açılamıyor.',
      detail: 'Eksik destek'
    },
    ru: {
      title: 'Нужно обновить браузер',
      text: 'Pocket Forts — это 3D-игра, ей нужен современный браузер с WebGL 2. Используйте ' + FLOOR + '. На этом устройстве 3D-версия не запускается.',
      detail: 'Не поддерживается'
    },
    ar: {
      title: 'متصفحك يحتاج إلى تحديث',
      text: 'Pocket Forts لعبة ثلاثية الأبعاد وتحتاج إلى متصفح حديث يدعم WebGL 2. استخدم ' + FLOOR + '. لا يمكن تشغيل النسخة ثلاثية الأبعاد على هذا الجهاز.',
      detail: 'دعم مفقود'
    },
    hi: {
      title: 'आपके ब्राउज़र को अपडेट चाहिए',
      text: 'Pocket Forts एक 3D खेल है और इसे WebGL 2 वाला नया ब्राउज़र चाहिए। ' + FLOOR + ' इस्तेमाल करें। इस डिवाइस पर 3D संस्करण शुरू नहीं हो सकता।',
      detail: 'यह सुविधा नहीं है'
    },
    zh: {
      title: '浏览器需要更新',
      text: 'Pocket Forts 是一款 3D 游戏，需要支持 WebGL 2 的新版浏览器。请使用 ' + FLOOR + '。这台设备无法运行 3D 版本。',
      detail: '缺少支持'
    },
    ja: {
      title: 'ブラウザの こうしんが 必要です',
      text: 'Pocket Forts は 3D ゲームで、WebGL 2 に対応した新しいブラウザが必要です。' + FLOOR + ' をお使いください。この端末では 3D 版を起動できません。',
      detail: '対応していない機能'
    },
    ko: {
      title: '브라우저를 업데이트해야 해요',
      text: 'Pocket Forts는 3D 게임이라 WebGL 2를 지원하는 최신 브라우저가 필요합니다. ' + FLOOR + '를 사용해 주세요. 이 기기에서는 3D 버전을 시작할 수 없습니다.',
      detail: '지원되지 않는 기능'
    }
  };

  // Syntax probes: new Function() only parses, so a browser without the
  // feature throws SyntaxError here. The names mention the Safari version
  // that introduced the feature. Static class fields/blocks (16.4) are NOT
  // probed: the build lowers them (build.target safari15), so iOS 15 can run.
  var SYNTAX_PROBES = [
    ['optional chaining (13.1+)', 'var x = a?.b;'],
    ['nullish coalescing (13.1+)', 'var x = a ?? b;'],
    ['logical assignment (14+)', 'var x; x ||= 1;'],
    ['class fields (14.1+)', 'class A { x = 1; }'],
    ['private class fields (14.1+)', 'class A { #x = 1; }'],
    ['private methods (15+)', 'class A { #m() {} }'],
    ['private brand checks (15+)', 'class A { #x; static h(o) { return #x in o; } }']
  ];

  // The first language of the device that the game speaks, as the game itself picks it.
  function detectLocale() {
    var lang = 'nl';
    try {
      var list = navigator.languages && navigator.languages.length
        ? navigator.languages
        : [navigator.language || navigator.userLanguage || 'nl'];
      for (var i = 0; i < list.length; i++) {
        lang = String(list[i] || '').toLowerCase().split(/[-_]/)[0];
        if (MESSAGES[lang]) break;
      }
    } catch (e) {
      lang = 'nl';
    }
    return MESSAGES[lang] ? lang : 'nl';
  }

  function probeSyntax(source) {
    try {
      new Function(source);
      return true;
    } catch (e) {
      return false;
    }
  }

  function collectFailures() {
    var failures = [];
    var i;
    try {
      if (!('noModule' in document.createElement('script'))) failures.push('ES modules (10.1+)');
    } catch (e) { failures.push('ES modules (10.1+)'); }
    for (i = 0; i < SYNTAX_PROBES.length; i++) {
      if (!probeSyntax(SYNTAX_PROBES[i][1])) failures.push(SYNTAX_PROBES[i][0]);
    }
    try {
      var canvas = document.createElement('canvas');
      if (typeof canvas.getContext !== 'function' || !canvas.getContext('webgl2')) failures.push('WebGL 2 (15+)');
    } catch (e) { failures.push('WebGL 2 (15+)'); }
    try {
      if (!('PointerEvent' in window)) failures.push('Pointer Events (13+)');
    } catch (e) { failures.push('Pointer Events (13+)'); }
    try {
      if (!('ResizeObserver' in window)) failures.push('ResizeObserver (13.1+)');
    } catch (e) { failures.push('ResizeObserver (13.1+)'); }
    try {
      if (typeof document.createElement('div').replaceChildren !== 'function') failures.push('Element.replaceChildren (14+)');
    } catch (e) { failures.push('Element.replaceChildren (14+)'); }
    try {
      if (typeof window.matchMedia !== 'function') failures.push('matchMedia');
      else if (typeof window.matchMedia('(min-width: 0px)').addEventListener !== 'function') failures.push('MediaQueryList.addEventListener (14+)');
    } catch (e) { failures.push('MediaQueryList.addEventListener (14+)'); }
    try {
      if (typeof window.Promise !== 'function') failures.push('Promise');
    } catch (e) { failures.push('Promise'); }
    return failures;
  }

  function showUnsupported(failures) {
    // Set the flag FIRST: src/main.js must never boot, even if the DOM
    // update below fails for any reason.
    window.__PIP_UNSUPPORTED__ = true;
    var locale = detectLocale();
    var msg = MESSAGES[locale];
    try {
      var loading = document.getElementById('loading');
      var unsupported = document.getElementById('unsupported');
      if (loading && loading.classList) loading.classList.add('is-hidden');
      if (unsupported) {
        if (unsupported.setAttribute) {
          unsupported.setAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
          unsupported.setAttribute('lang', locale === 'zh' ? 'zh-Hans' : locale);
        }
        if (unsupported.classList) unsupported.classList.remove('is-hidden');
        var title = unsupported.getElementsByTagName('h1')[0];
        var text = unsupported.getElementsByTagName('p')[0];
        if (title) title.textContent = msg.title;
        if (text) text.textContent = msg.text;
        var detail = document.getElementById('unsupported-detail');
        if (!detail) {
          detail = document.createElement('p');
          detail.id = 'unsupported-detail';
          detail.className = 'unsupported-detail';
          unsupported.appendChild(detail);
        }
        detail.textContent = msg.detail + ': ' + failures.join(', ');
      }
    } catch (e) {
      if (window.console && typeof window.console.warn === 'function') {
        window.console.warn('Pocket Forts: unsupported-melding kon niet worden getoond.', e);
      }
    }
  }

  // [title, text, button] for a game that could not be downloaded; the same
  // words as bootError in src/ui/locales, which never loaded in that case.
  var LOAD_ERRORS = {
    nl: ['Het starten is niet gelukt', 'Er ging iets mis bij het laden van Pocket Forts. Laad de pagina opnieuw om het nog eens te proberen.', 'Opnieuw laden'],
    fr: ['Impossible de démarrer le jeu', 'Un problème est survenu lors du chargement de Pocket Forts. Recharge la page pour réessayer.', 'Recharger'],
    de: ['Spiel konnte nicht gestartet werden', 'Beim Laden von Pocket Forts ist etwas schiefgelaufen. Lade die Seite neu, um es noch einmal zu versuchen.', 'Neu laden'],
    en: ['Couldn’t start the game', 'Something went wrong while loading Pocket Forts. Reload the page to try again.', 'Reload'],
    es: ['No se pudo iniciar el juego', 'Algo salió mal al cargar Pocket Forts. Recarga la página para intentarlo de nuevo.', 'Recargar'],
    it: ['Impossibile avviare il gioco', 'Qualcosa è andato storto durante il caricamento di Pocket Forts. Ricarica la pagina per riprovare.', 'Ricarica'],
    pt: ['Não foi possível iniciar o jogo', 'Algo deu errado ao carregar Pocket Forts. Recarregue a página para tentar novamente.', 'Recarregar'],
    pl: ['Nie udało się uruchomić gry', 'Coś poszło nie tak podczas ładowania Pocket Forts. Odśwież stronę, aby spróbować ponownie.', 'Odśwież'],
    ru: ['Не удалось запустить игру', 'Что-то пошло не так при загрузке Pocket Forts. Перезагрузи страницу и попробуй снова.', 'Перезагрузить'],
    tr: ['Oyun başlatılamadı', 'Pocket Forts yüklenirken bir sorun oluştu. Tekrar denemek için sayfayı yenile.', 'Yenile'],
    id: ['Tidak bisa memulai permainan', 'Terjadi kesalahan saat memuat Pocket Forts. Muat ulang halaman untuk mencoba lagi.', 'Muat ulang'],
    ar: ['تعذّر بدء اللعبة', 'حدث خطأ أثناء تحميل Pocket Forts. أعد تحميل الصفحة للمحاولة مجددًا.', 'إعادة التحميل'],
    hi: ['गेम शुरू नहीं हो सका', 'Pocket Forts लोड करते समय कुछ गड़बड़ हो गई। फिर से कोशिश करने के लिए पेज को फिर से लोड करें।', 'फिर से लोड करें'],
    'zh-Hans': ['无法启动游戏', '加载 Pocket Forts 时出错了。请重新加载页面再试一次。', '重新加载'],
    ja: ['ゲームを開始できませんでした', 'Pocket Forts の読み込み中に問題が発生しました。ページを再読み込みしてもう一度お試しください。', '再読み込み'],
    ko: ['게임을 시작할 수 없어요', 'Pocket Forts를 불러오는 중 문제가 발생했어요. 페이지를 새로고침해 다시 시도해 주세요.', '새로고침']
  };

  function showLoadError() {
    try {
      var lang = detectLocale();
      if (lang === 'zh') lang = 'zh-Hans';
      var words = LOAD_ERRORS[lang] || LOAD_ERRORS.nl;
      var loading = document.getElementById('loading');
      var screen = document.getElementById('boot-error');
      var title = document.getElementById('boot-error-title');
      var text = document.getElementById('boot-error-text');
      var button = document.getElementById('boot-error-reload');
      if (loading) loading.classList.add('is-hidden');
      if (!screen || !title || !text || !button) return;
      screen.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
      screen.setAttribute('lang', lang);
      title.textContent = words[0];
      text.textContent = words[1];
      button.getElementsByTagName('span')[0].textContent = words[2];
      button.onclick = function () { window.location.reload(); };
      screen.classList.remove('is-hidden');
    } catch (e) {
      if (window.console && typeof window.console.warn === 'function') {
        window.console.warn('Pocket Forts: load error screen failed.', e);
      }
    }
  }

  // A module bundle that fails to download (weak connection, or files a new
  // version removed) never runs, so it cannot report that itself.
  if (window.addEventListener) {
    window.addEventListener('error', function (event) {
      var target = event && event.target;
      if (target && target.tagName === 'SCRIPT' && target.type === 'module') showLoadError();
    }, true);
  }

  var failures = collectFailures();
  if (failures.length > 0) showUnsupported(failures);
})();
