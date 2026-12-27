// Shared by the gallery, quick views and the six standalone artwork pages.
const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const settings = window.ATELIER_SETTINGS || {};
const preferredTheme = localStorage.getItem('atelier-theme') ||
  (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const storedLanguage = localStorage.getItem('atelier-lang');
let lang = ['en', 'fr', 'ua'].includes(storedLanguage) ? storedLanguage : 'en';

const galleryCopy = {
  // English, French, Ukrainian
  quick: ['Quick view', 'Aperçu', 'Швидкий перегляд'],
  details: ['View artwork', 'Voir l’œuvre', 'Деталі роботи'],
  full: ['Full screen', 'Plein écran', 'На весь екран'],
  previous: ['Previous', 'Précédent', 'Назад'],
  next: ['Next', 'Suivant', 'Далі'],
  close: ['Close', 'Fermer', 'Закрити'],
  pause: ['Pause slideshow', 'Suspendre le diaporama', 'Призупинити слайдер'],
  play: ['Play slideshow', 'Lancer le diaporama', 'Запустити слайдер'],
  slideshow: ['Featured paintings', 'Œuvres en vedette', 'Вибрані картини'],
  save: ['Save to wishlist', 'Ajouter aux favoris', 'До списку бажань'],
  saved: ['Saved', 'Enregistré', 'Збережено'],
  ask: ['Ask about this work', 'Contacter l’atelier', 'Запитати про роботу'],
  texture: ['Explore texture', 'Explorer la texture', 'Переглянути фактуру'],
  dimensions: ['Dimensions', 'Dimensions', 'Розміри'],
  technique: ['Technique', 'Technique', 'Техніка'],
  materials: ['Materials', 'Matériaux', 'Матеріали'],
  demo: ['Sample artwork', 'Œuvre de démonstration', 'Демонстраційна робота'],
  back: ['Back to collection', 'Retour à la collection', 'До колекції'],
  top: ['Back to top', 'Haut de page', 'На початок сторінки'],
  filters: ['Filters', 'Filtres', 'Фільтри'],
  more: ['Explore', 'Explorer', 'Більше'],
  studio: ['Inside the studio', 'Dans l’atelier', 'У майстерні'],
  studioIntro: ['A glimpse of the workspace, the tools and the painting process.',
    'Découvrez l’espace de travail, les outils et les gestes de la peinture.',
    'Робочий простір, інструменти та процес створення картин.'],
  studioDemo: ['Illustrative studio photos from Unsplash', 'Photos d’atelier illustratives sur Unsplash', 'Демонстраційні фото майстерень з Unsplash'],
  theme: ['Change colour theme', 'Changer le thème', 'Змінити тему'],
  error: ['Image unavailable', 'Image indisponible', 'Зображення недоступне']
};

const localText = values => values[{en: 0, fr: 1, ua: 2}[lang]] || values[0];
const gt = key => localText(galleryCopy[key]);
const artUrl = a => a.live ? `index.html?work=${a.id}#catalog` : `artworks/${a.id}.html`;
const largePhoto = a => a.url.replace('w=900', 'w=1600');
const numberLabel = n => String(n).padStart(2, '0');

function getWish() {
  try {
    const ids = JSON.parse(localStorage.getItem('atelier-wishlist') || '[]');
    return Array.isArray(ids) ? ids : [];
  } catch { return []; }
}

function toggleWish(id) {
  const ids = getWish();
  localStorage.setItem('atelier-wishlist', JSON.stringify(
    ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id]
  ));
}

function syncHearts() {
  const ids = getWish();
  if ($('.wish-count')) $('.wish-count').textContent = ids.length;
  $$('[data-wish]').forEach(button => {
    if (button.closest('.wishlist-item')) return;
    const active = ids.includes(button.dataset.wish);
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
    button.textContent = (active ? '♥' : '♡') +
      (button.matches('.heart') ? '' : ' ' + gt(active ? 'saved' : 'save'));
  });
}

function artInfo(a, quick = false) {
  const text = artworkText(a);
  const saved = getWish().includes(a.id);
  const heading = quick ? 'h2' : 'h1';
  return `<p class="eyebrow">${styleLabels[lang][a.style]||a.style}${a.year?' · '+a.year:''}</p>
    <${heading} id="work-title">${a.title}</${heading}>
    <p class="modal-price">${money(a.price)} <small>· ${a.live?Atelier.formats()[a.format]:gt('demo')}</small></p>
    <p>${text.description}</p>${Atelier.audioHTML(a)}
    <p class="modal-inspiration"><strong>${STORY_T[lang]['art.inspiration']}</strong><br>${ARTWORK_INSPIRATION[lang][a.id] || text.description}</p>
    <dl><dt>${gt('dimensions')}</dt><dd>${a.width && a.height ? `${a.width} × ${a.height} cm<br>${(a.width/2.54).toFixed(1)} × ${(a.height/2.54).toFixed(1)} in` : (lang==='fr'?'À confirmer':lang==='ua'?'Уточнюється':'To be confirmed')}</dd>
      <dt>${gt('technique')}</dt><dd>${text.technique}</dd>
      <dt>${gt('materials')}</dt><dd>${text.materials}</dd></dl>
    <div class="actions">
      ${a.live?Atelier.purchase(a):`<a class="button primary" href="${quick ? artUrl(a) : 'index.html?inquiry=' + a.id + '#contact-form'}">${gt(quick ? 'details' : 'ask')} <span>↗</span></a>`}
      <button class="button outline modal-wish" data-wish="${a.id}" aria-pressed="${saved}">${saved ? '♥' : '♡'} ${gt(saved ? 'saved' : 'save')}</button>
      ${quick ? `<button class="text-button" data-texture="${a.id}">${gt('texture')} ↗</button>
        <a class="text-link" data-inquire="${a.id}" href="#contact-form">${gt('ask')} ↗</a>` :
        `<a class="text-link" href="index.html?texture=${a.id}#catalog">${gt('texture')} ↗</a>`}
    </div>`;
}

// Swipe horizontally without taking over vertical scrolling or pinch gestures.
function onSwipe(element, step) {
  let start;
  element.addEventListener('touchstart', event => {
    start = event.touches.length === 1 ? event.touches[0] : null;
  }, {passive: true});
  element.addEventListener('touchend', event => {
    if (!start) return;
    const dx = event.changedTouches[0].clientX - start.clientX;
    const dy = event.changedTouches[0].clientY - start.clientY;
    start = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
  });
}

function arrowNavigation(event, step) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    step(event.key === 'ArrowLeft' ? -1 : 1);
  }
}

function moveImage(image, src, alt, direction) {
  image.alt = alt;
  image.src = src;
  if (!reducedMotion.matches && direction) {
    image.getAnimations().forEach(animation => animation.cancel());
    image.animate([
      { opacity: .18, transform: `translateX(${direction * 18}px) scale(.985)` },
      { opacity: 1, transform: 'none' }
    ], {duration: 480, easing: 'cubic-bezier(.22,1,.36,1)'});
  }
}

function createViewer() {
  const dialog = document.createElement('dialog');
  dialog.className = 'gallery-viewer';
  dialog.setAttribute('aria-labelledby', 'viewer-caption');
  dialog.innerHTML = `<div class="viewer-frame">
    <button class="round-control viewer-close" autofocus>×</button>
    <img class="viewer-photo" alt="" draggable="false">
    <div class="viewer-bar">
      <button class="round-control viewer-prev">←</button>
      <div id="viewer-caption" aria-live="polite"></div>
      <button class="round-control viewer-next">→</button>
    </div></div>`;
  document.body.append(dialog);
  const frame = dialog.firstElementChild;
  const photo = $('.viewer-photo');
  const caption = $('#viewer-caption');
  let items, index;
  function display(direction) {
    const item = items[index];
    const title = item.title || localText(item.caption);
    caption.textContent = `${numberLabel(index + 1)} / ${numberLabel(items.length)}   ·   ${title}`;
    moveImage(photo, item.id ? largePhoto(item) : item.src, title, direction);
  }
  function step(direction) {
    if (items.length < 2) return;
    index = (index + direction + items.length) % items.length;
    display(direction);
  }
  photo.onerror = () => {
    const item = items[index];
    if (item.url && photo.getAttribute('src') !== item.url) photo.src = item.url;
    else photo.alt = gt('error');
  };
  onSwipe(frame, step);
  dialog.addEventListener('keydown', event => arrowNavigation(event, step));
  $('.viewer-close').onclick = () => dialog.close();
  $('.viewer-prev').onclick = () => step(-1);
  $('.viewer-next').onclick = () => step(1);
  dialog.addEventListener('close', () => {
    if (document.fullscreenElement === frame) document.exitFullscreen().catch(() => {});
  });
  frame.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && dialog.open) dialog.close();
  });
  return (list, position = 0) => {
    if (!list.length) return;
    items = list;
    index = position;
    $('.viewer-close').ariaLabel = gt('close');
    $('.viewer-prev').ariaLabel = gt('previous');
    $('.viewer-next').ariaLabel = gt('next');
    $('.viewer-prev').disabled = $('.viewer-next').disabled = items.length < 2;
    display(0);
    dialog.showModal();
    // A dialog cannot itself request fullscreen. Its frame can, where supported.
    // The dialog already fills the viewport when the browser declines or lacks it.
    frame.requestFullscreen?.().catch(() => {});
  };
}
const openViewer = createViewer();

function initBackToTop() {
  const button = document.createElement('button');
  button.className = 'back-top round-control';
  button.dataset.galleryLabel = 'top';
  button.textContent = '↑';
  document.body.append(button);
  function update() { button.hidden = scrollY < Math.max(450, innerHeight * .8); }
  window.addEventListener('scroll', update, {passive: true});
  update();
  button.onclick = () => {
    window.scrollTo({top: 0, behavior: reducedMotion.matches ? 'instant' : 'smooth'});
    $('.brand').focus({preventScroll: true});
  };
}
initBackToTop();
function translateGallery() {
  $$('[data-gallery-text]').forEach(el => el.textContent = gt(el.dataset.galleryText));
  $$('[data-gallery-label]').forEach(el => el.setAttribute('aria-label', gt(el.dataset.galleryLabel)));
}
