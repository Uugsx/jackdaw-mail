// Язык как на главной странице: сохранённый выбор, иначе язык браузера
(() => {
  const KEY = 'jackdaw-language';
  const toggle = document.querySelector('[data-switch-language]');
  let language;
  try {
    language = localStorage.getItem(KEY);
  } catch (_error) {
    // Хранилище может быть недоступно
  }
  if (language !== 'ru' && language !== 'en') {
    language = navigator.language?.toLowerCase().startsWith('ru') ? 'ru' : 'en';
  }

  function apply() {
    document.documentElement.lang = language;
    document.querySelectorAll('[data-content]').forEach((section) => {
      section.hidden = section.dataset.content !== language;
    });
    toggle.textContent = language === 'ru' ? 'English' : 'Русский';
  }

  toggle.addEventListener('click', (event) => {
    event.preventDefault();
    language = language === 'ru' ? 'en' : 'ru';
    try {
      localStorage.setItem(KEY, language);
    } catch (_error) {
      // Страница работает и без сохранения
    }
    apply();
  });
  apply();
})();
