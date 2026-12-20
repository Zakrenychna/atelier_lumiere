(() => {
  const index = artworks.findIndex(work => work.id === document.body.dataset.art);
  const art = artworks[index];
  const photo = $('#work-photo');
  const previous = artworks[(index + artworks.length - 1) % artworks.length];
  const next = artworks[(index + 1) % artworks.length];
  const theme = $('.theme-toggle');

  function applyTheme(dark) {
    document.body.classList.toggle('dark', dark);
    theme.textContent = dark ? '☼' : '☾';
  }
  function draw() {
    document.documentElement.lang = lang === 'ua' ? 'uk' : lang;
    $('#language').value = lang;
    translateGallery();
    $('.modal-info').innerHTML = artInfo(art);
    $('#work-prev').href = artUrl(previous);
    $('#work-next').href = artUrl(next);
    $('#work-prev').textContent = `← ${previous.title}`;
    $('#work-next').textContent = `${next.title} →`;
    $('.work-index').textContent = `${numberLabel(index + 1)} / ${numberLabel(artworks.length)}`;
  }
  photo.onerror = () => { photo.onerror = null; photo.src = art.url; };
  $('.work-expand').onclick = () => openViewer(artworks, index);
  $('.modal-info').addEventListener('click', event => {
    if (event.target.closest('[data-wish]')) {
      toggleWish(art.id);
      syncHearts();
    }
  });
  $('#language').onchange = event => {
    lang = event.target.value;
    localStorage.setItem('atelier-lang', lang);
    draw();
  };
  theme.onclick = () => {
    const dark = !document.body.classList.contains('dark');
    applyTheme(dark);
    localStorage.setItem('atelier-theme', dark ? 'dark' : 'light');
  };
  const navigate = direction => location.assign(artUrl(direction === 1 ? next : previous));
  document.addEventListener('keydown', event => {
    if (!$('dialog[open]') && !event.target.closest('select')) arrowNavigation(event, navigate);
  });
  onSwipe($('.work-expand'), navigate);
  function restore() {
    lang = localStorage.getItem('atelier-lang') || lang;
    applyTheme((localStorage.getItem('atelier-theme') || preferredTheme) === 'dark');
    draw();
  }
  window.addEventListener('pageshow', event => { if (event.persisted) restore(); });
  restore();
  try {
    const recent = JSON.parse(localStorage.getItem('atelier-recent-art') || '[]');
    localStorage.setItem('atelier-recent-art', JSON.stringify([art.id, ...recent.filter(id => id !== art.id)].slice(0, 6)));
  } catch { /* Browsing also works without a saved history. */ }
})();
