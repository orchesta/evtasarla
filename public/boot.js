// Sets the page language and the motion setting before the first paint. Same language rules as detectLang() in app/i18n.
(function () {
  var root = document.documentElement, ok = function (v) { return v === 'tr' || v === 'en'; };
  var asked = new URLSearchParams(location.search).get('lang'), saved = null, nav = navigator.language;
  try {
    saved = localStorage.getItem('evtasarla.lang');
    if (JSON.parse(localStorage.getItem('evtasarla.settings') || '{}').motion === 'less') root.setAttribute('data-motion', 'less');
  } catch (e) { /* storage blocked */ }
  root.lang = ok(asked) ? asked : ok(saved) ? saved : !nav || nav.toLowerCase().indexOf('tr') === 0 ? 'tr' : 'en';
})();
