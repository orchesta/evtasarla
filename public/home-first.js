// Runs where the static home block of index.html stands: says what that block should show before the app is there.
(function () {
  var data = document.documentElement.dataset;
  if (location.pathname !== '/') { data.hmAway = ''; return; }
  try {
    if (localStorage.getItem('evtasarla.province')) data.hmChosen = '';
    for (var i = 0; i < localStorage.length; i++) {
      var key = localStorage.key(i);
      if (key.indexOf('evtasarla.draft.') === 0 && !JSON.parse(localStorage.getItem(key)).meta.published) { data.hmDraft = ''; break; }
    }
  } catch (e) { /* storage blocked or damaged: the plain page */ }
})();
