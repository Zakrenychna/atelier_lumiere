(() => {
  const slider = $('.hero-art');
  const slides = ['afterglow', 'quiet-tide', 'wild-garden', 'soft-terrain']
    .map(id => artworks.find(a => a.id === id)).filter(Boolean);
  const image = $('#hero-photo');
  const play = $('#slide-play');
  const counter = $('.hero-index');
  const photos = settings.studioPhotos || [];
  let index = 0;
  let timer;
  let playing = !reducedMotion.matches;
  let hovering = false;
  let visible = true;

  function display(direction = 0) {
    const art = slides[index];
    const title = $('#hero-caption');
    title.textContent = art.title;
    title.href = $('#hero-link').href = artUrl(art);
    counter.textContent = `${numberLabel(index + 1)} — ${numberLabel(slides.length)}`;
    counter.setAttribute('aria-label', `${counter.textContent} · ${art.title}`);
    if (direction) moveImage(image, art.url.replace('w=900&q=85', 'w=1100&q=88'), art.title, direction);
  }
  function schedule() {
    clearTimeout(timer);
    play.setAttribute('aria-label', gt(playing ? 'pause' : 'play'));
    play.title = play.getAttribute('aria-label');
    play.classList.toggle('is-playing', playing);
    counter.setAttribute('aria-live', playing ? 'off' : 'polite');
    if (playing && visible && !hovering && !document.hidden && !document.querySelector('dialog[open]')) {
      timer = setTimeout(() => advance(1, true), 7000);
    }
  }
  function advance(direction, automatic = false) {
    if (!automatic) playing = false;
    index = (index + direction + slides.length) % slides.length;
    display(direction);
    schedule();
  }
  $('#slide-prev').onclick = () => advance(-1);
  $('#slide-next').onclick = () => advance(1);
  play.onclick = () => {
    playing = !playing;
    hovering = false;
    schedule();
  };
  slider.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') { hovering = true; schedule(); }
  });
  slider.addEventListener('pointerleave', () => { hovering = false; schedule(); });
  slider.addEventListener('focusin', event => {
    if (event.target.matches(':focus-visible') && event.target !== play) {
      playing = false;
      schedule();
    }
  });
  slider.addEventListener('keydown', event => arrowNavigation(event, advance));
  onSwipe($('.hero-frame'), advance);
  document.addEventListener('visibilitychange', schedule);
  reducedMotion.addEventListener('change', () => { playing = !reducedMotion.matches; schedule(); });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; schedule(); }).observe(slider);
  }
  $$('dialog').forEach(dialog => new MutationObserver(schedule).observe(dialog, {attributes: true, attributeFilter: ['open']}));
  display();

  $('#hero-full').onclick = () => openViewer(slides, index);
  $('#featured-full').onclick = () => openViewer(artworks);
  $('#catalog-full').onclick = () => {
    const filtered = $$('#catalog-grid [data-art]').map(card => artworks.find(a => a.id === card.dataset.art));
    openViewer(filtered);
  };
  $('.zoom-button').onclick = () => openViewer(artworks,
    artworks.findIndex(a => a.id === $('#artwork-modal').dataset.art));

  function studio() {
    $('#studio').hidden = !photos.length;
    $('.nav-more [href="#studio"]').hidden = !photos.length;
    $('#studio-demo').hidden = !settings.studioDemo;
    $('#studio .instagram-link').hidden = !instagramUrl;
    $('.studio-grid').replaceChildren(...photos.map((photo, i) => {
      const button = document.createElement('button');
      const img = new Image();
      img.loading = 'lazy';
      img.alt = localText(photo.caption);
      img.src = photo.src;
      const caption = document.createElement('span');
      caption.textContent = `${numberLabel(i + 1)}  /  ${img.alt}`;
      button.setAttribute('aria-label', `${gt('full')} · ${img.alt}`);
      button.append(img, caption);
      button.onclick = () => openViewer(photos, i);
      return button;
    }));
  }

  for (const button of $$('.filter-toggle')) {
    const controls = document.getElementById(button.getAttribute('aria-controls'));
    const update = () => {
      const count = [...controls.querySelectorAll('input,select')].filter(el =>
        el.tagName === 'SELECT' ? el.selectedIndex > 0 : el.value !== '').length;
      button.querySelector('.filter-count').textContent = count ? ` (${count})` : '';
    };
    button.onclick = () => button.setAttribute('aria-expanded', String(button.getAttribute('aria-expanded') !== 'true'));
    controls.addEventListener('input', update);
    controls.addEventListener('change', update);
    controls.addEventListener('keydown', event => {
      if (event.key === 'Escape' && button.offsetWidth) {
        button.setAttribute('aria-expanded', 'false');
        button.focus();
      }
    });
    document.addEventListener('click', event => {
      if (event.target.closest('.clear-filters, [data-relax-discovery]')) update();
    });
    update();
  }

  const more = $('.nav-more');
  document.addEventListener('click', event => {
    if (!event.target.closest('.nav-more summary')) more.open = false;
    if (!event.target.closest('.topbar') && $('.nav').classList.contains('open')) $('.menu-toggle').click();
    const inquiry = event.target.closest('[data-inquire]');
    if (inquiry) fillInquiry(inquiry.dataset.inquire);
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || $('dialog[open]')) return;
    if (more.open) { more.open = false; more.querySelector('summary').focus(); }
    else if ($('.nav').classList.contains('open')) { $('.menu-toggle').click(); $('.menu-toggle').focus(); }
  });

  function fillInquiry(id) {
    const art = artworks.find(a => a.id === id);
    if (!art) return;
    for (const dialog of $$('dialog[open]')) dialog.close();
    $('#message-form [name=subject]').value = `${gt('ask')} · ${art.title}`;
  }
  const params = new URLSearchParams(location.search);
  fillInquiry(params.get('inquiry'));
  const texture = artworks.find(a => a.id === params.get('texture'));
  if (texture) {
    showArt(texture.id);
    $('#artwork-modal [data-texture]').click();
  }

  function refresh() {
    translateGallery();
    $('#hero-title').innerHTML = localText([
      '<span>Art that makes</span><span>a space feel <em>like home.</em></span>',
      '<span>Des œuvres pour</span><span>se sentir <em>chez soi.</em></span>',
      '<span>Мистецтво,</span><span>що дарує <em>відчуття дому.</em></span>'
    ]);
    studio();
    schedule();
    syncHearts();
  }
  document.addEventListener('change', event => {
    if (event.target.matches('#language, #footer-language')) refresh();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) {
      const stored = localStorage.getItem('atelier-lang');
      if (stored && stored !== lang) {
        $('#language').value = stored;
        $('#language').dispatchEvent(new Event('change', {bubbles: true}));
      }
      if ((localStorage.getItem('atelier-theme') === 'dark') !== document.body.classList.contains('dark') &&
          localStorage.getItem('atelier-theme')) $('.theme-toggle').click();
      syncHearts();
    }
  });
  refresh();
})();
