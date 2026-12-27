(() => {
  const config = window.ATELIER_SETTINGS || {},
    base = (config.apiBaseUrl || "/api").replace(/\/$/, "");
  const $ = (s) => document.querySelector(s),
    language = () =>
      $("#admin-language")?.value ||
      $("#account-language")?.value ||
      localStorage.getItem("atelier-lang") ||
      "en";
  const t = (en, fr, ua) => ({ en, fr, ua })[language()] || en;
  const locale = () => t("en-CA", "fr-CA", "uk-UA");
  const esc = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const pick = (v) =>
    esc(typeof v === "string" ? v : v?.[language()] || v?.en || "");
  const date = (d, opts = { dateStyle: "long" }) =>
    new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleString(
      locale(),
      opts,
    );
  const rates = { ...config.displayRates, CAD: 1 };
  const currency = () =>
    Object.hasOwn(rates, localStorage.getItem("atelier-currency"))
      ? localStorage.getItem("atelier-currency")
      : "CAD";
  const money = (n, unit = currency()) =>
    new Intl.NumberFormat(locale(), {
      style: "currency",
      currency: unit,
      currencyDisplay: "code",
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(n * rates[unit]);
  const cad = (cents) => money(cents / 100, "CAD");
  const formats = () => ({
    original: t("Original", "Original", "Оригінал"),
    print: t("Art print", "Reproduction", "Репродукція"),
    poster: t("Poster", "Affiche", "Постер"),
    postcard: t("Postcard", "Carte postale", "Листівка"),
    limited: t("Limited edition", "Édition limitée", "Лімітований тираж"),
    gift: t("Gift card", "Carte cadeau", "Сертифікат"),
    deposit: t("Deposit", "Acompte", "Передоплата"),
  });
  const signIn = () =>
    `<a class="text-link" href="account.html">${t("Sign in to continue", "Connectez-vous pour continuer", "Увійти для продовження")} ↗</a>`;
  const failed = () =>
    t(
      "The studio is offline. Please try again later.",
      "L’atelier est hors ligne. Réessayez plus tard.",
      "Немає зв’язку зі студією. Спробуйте пізніше.",
    );
  const error = (e) =>
    ({
      offline: failed(),
      authentication_required: t(
        "Sign in first.",
        "Connectez-vous.",
        "Спочатку увійдіть в обліковий запис.",
      ),
      date_unavailable: t(
        "Please choose another date.",
        "Choisissez une autre date.",
        "Оберіть іншу дату.",
      ),
      photo_required: t("Add a photo.", "Ajoutez une photo.", "Додайте фото."),
      invalid_photo: t(
        "Choose a valid JPEG, PNG or WebP.",
        "Choisissez un JPEG, PNG ou WebP valide.",
        "Виберіть коректне фото JPEG, PNG або WebP.",
      ),
      upload_invalid: t(
        "Up to 5 photos, 5 MB each.",
        "5 photos maximum, 5 Mo chacune.",
        "До 5 фото по 5 МБ.",
      ),
      payment_unavailable: t(
        "Checkout is unavailable. Please contact the studio.",
        "Paiement indisponible. Contactez l’atelier.",
        "Оплата недоступна. Зв’яжіться зі студією.",
      ),
      invalid_promo: t(
        "Code invalid or ineligible for this basket.",
        "Code invalide pour ce panier.",
        "Невірний код або знижка недоступна для цього кошика.",
      ),
      invalid_gift: t(
        "Gift card invalid or empty.",
        "Carte cadeau invalide ou épuisée.",
        "Сертифікат недійсний або вичерпаний.",
      ),
      mail_unavailable: t(
        "Email delivery is unavailable.",
        "Envoi indisponible.",
        "Надсилання листів недоступне.",
      ),
      stage_changed: t(
        "The order changed. Refresh the page.",
        "Commande modifiée. Actualisez la page.",
        "Стан замовлення змінився. Оновіть сторінку.",
      ),
      artwork_unavailable: t(
        "A work is no longer available.",
        "Une œuvre est indisponible.",
        "Одна з робіт уже недоступна.",
      ),
      auction_locked: t(
        "Reserved for the auction winner.",
        "Réservé au gagnant de la vente.",
        "Зарезервовано для переможця аукціону.",
      ),
      bid_too_low: t(
        "Bid too low or bidding closed.",
        "Enchère trop basse ou vente terminée.",
        "Ставка замала або торги завершено.",
      ),
      payment_pending: t(
        "Payment already in progress.",
        "Paiement en cours.",
        "Оплата вже триває.",
      ),
      not_found: t(
        "This link is no longer valid.",
        "Ce lien n’est plus valide.",
        "Посилання більше не дійсне.",
      ),
      rate_limit_exceeded: t(
        "Please try later.",
        "Réessayez plus tard.",
        "Спробуйте пізніше.",
      ),
    })[e.message] ||
    t(
      "Check the details and try again.",
      "Vérifiez les données et réessayez.",
      "Перевірте дані та повторіть спробу.",
    );
  async function api(path, method = "GET", data) {
    if (location.protocol === "file:") throw new Error("offline");
    const headers = {};
    if (method !== "GET")
      headers["X-CSRF-Token"] = (await api("/security/csrf")).token;
    const files = data instanceof FormData;
    if (data && !files) headers["Content-Type"] = "application/json";
    let response;
    try {
      response = await fetch(base + path, {
        method,
        credentials: "include",
        headers,
        body: files ? data : JSON.stringify(data),
        cache: "no-store",
      });
    } catch {
      throw new Error("offline");
    }
    const result = response.headers
      .get("content-type")
      ?.includes("application/json")
      ? await response.json()
      : null;
    if (!response.ok || (!result && method === "GET"))
      throw new Error(result?.error || "offline");
    return result;
  }
  async function handle(node, action, button) {
    if (button) button.disabled = true;
    node.textContent = "…";
    try {
      await action();
      if (node.textContent === "…") node.textContent = "";
    } catch (e) {
      if (e.message === "authentication_required") node.innerHTML = signIn();
      else node.textContent = error(e);
    } finally {
      if (button) button.disabled = false;
    }
  }
  const checkout = async (data) => {
    const { checkoutUrl, orderId } = await api("/checkout/session", "POST", {
      locale: language(),
      ...data,
    });
    sessionStorage.setItem("atelier-order", orderId);
    location.assign(checkoutUrl);
  };
  const photo = (id) => `${esc(base)}/photos/${esc(id)}`;
  const images = (arr) =>
    `<div class="al-photos">${arr.map((id) => `<a href="${photo(id)}" target="_blank" rel="noopener"><img loading="lazy" src="${photo(id)}" alt="${t("View photo", "Voir la photo", "Переглянути фото")}"></a>`).join("")}</div>`;
  const inputPhotos = () =>
    `<label>${t("Photos · 1–5 files up to 5 MB each", "Photos · 1 à 5 fichiers de 5 Mo chacun", "Фото · 1–5 файлів до 5 МБ кожен")}<input name="photos" type="file" accept="image/png,image/webp,image/jpeg" multiple required></label>`;
  const phase = (key) =>
    ({
      requested: t("Request received", "Demande reçue", "Заявку отримано"),
      quoted: t("Quote ready", "Devis prêt", "Пропозиція готова"),
      funded: t("Deposit paid", "Acompte versé", "Передоплату внесено"),
      sketch: t("Review sketch", "Croquis à valider", "Узгодження ескізу"),
      revision: t("Changes requested", "Révision demandée", "Потрібні зміни"),
      approved: t("Sketch approved", "Croquis approuvé", "Ескіз погоджено"),
      painting: t("Painting", "En création", "У роботі"),
      ready: t("Ready", "Prête", "Готово"),
      completed: t("Completed", "Terminée", "Завершено"),
      cancelled: t("Cancelled", "Annulée", "Скасовано"),
      paid: t("Paid", "Payée", "Оплачено"),
      pending_payment: t(
        "Awaiting payment",
        "En attente de paiement",
        "Очікує оплати",
      ),
      processing: t("Processing", "En préparation", "Опрацьовується"),
      shipped: t("Shipped", "Expédiée", "Відправлено"),
      refunded: t("Refunded", "Remboursée", "Кошти повернено"),
    })[key] || esc(key);
  function receipt(o) {
    return `<div class="al-receipt"><p class="eyebrow">${date(o.created_at)} · ${phase(o.status)}</p>
  ${o.items.map((i) => `<p>${pick(i.title)} ${i.quantity > 1 ? "× " + i.quantity : ""} ${i.format === "deposit" || i.format === "gift" ? "" : `· ${formats()[i.format] || ""}`} ${i.number ? `№ ${i.number}/${i.size}` : ""} ${i.certificate ? `<a class="text-link" href="index.html?certificate=${i.certificate}">${t("Authenticity", "Authenticité", "Автентичність")} ↗</a>` : ""}</p>`).join("")}
  <strong>${cad(o.total_cents)}</strong> <small> · ${esc(o.id)}</small>
  ${o.fulfillment_reference ? `<p>${t("Tracking", "Suivi", "Відстеження")} · ${o.tracking_url ? `<a class="text-link" href="${esc(o.tracking_url)}" target="_blank" rel="noopener noreferrer">${esc(o.fulfillment_reference)} ↗</a>` : esc(o.fulfillment_reference)}</p>` : ""}</div>`;
  }
  const season = () => {
    const value = localStorage.getItem("atelier-season") || "auto";
    document.body.dataset.season =
      value === "auto"
        ? ["winter", "spring", "summer", "autumn"][
            Math.floor(((new Date().getMonth() + 1) % 12) / 3)
          ]
        : value;
  };
  season();
  const studio =
    $("#journal") || $(".work-page") ? api("/studio").catch(() => null) : null;
  const A = (window.Atelier = {
    $,
    language,
    locale,
    t,
    pick,
    esc,
    api,
    handle,
    signIn,
    error,
    date,
    base,
    rates,
    money,
    cad,
    currency,
    formats,
    failed,
    checkout,
    photo,
    images,
    inputPhotos,
    receipt,
    phase,
    season,
    studio,
  });
  if (!studio) return;
  let entries = [];
  function audioHTML(work) {
    const audio = entries.find((e) => e.kind === "audio" && e.slug === work.id);
    if (audio)
      return `<div class="al-narration"><p>${pick(audio.title)}</p><audio controls preload="none" src="${esc(audio.media)}"></audio><p>${pick(audio.body)}</p></div>`;
    return `<div class="al-narration"><button type="button" class="text-button" data-narrate="${esc(work.id)}">▷ ${t("Listen · device voice", "Écouter · voix de synthèse", "Прослухати · синтезований голос")}</button><small role="status"></small></div>`;
  }
  A.audioHTML = audioHTML;
  studio.then(async (data) => {
    entries = data?.entries || [];
    if (!data || !entries.some((x) => x.kind === "audio")) return;
    if (document.readyState === "loading")
      await new Promise((resolve) =>
        document.addEventListener("DOMContentLoaded", resolve, { once: true }),
      );
    const work = artworks.find(
      (a) =>
        a.id ===
        (document.body.dataset.art || $("#artwork-modal")?.dataset.art),
    );
    if (work && $(".al-narration"))
      $(".al-narration").outerHTML = audioHTML(work);
  });
  let talking;
  function stop() {
    if (talking) {
      talking.removeAttribute("aria-pressed");
      talking = null;
      window.speechSynthesis?.cancel();
    }
    document.querySelectorAll(".al-narration audio").forEach((a) => a.pause());
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-narrate]");
    if (!b) return;
    const was = talking === b;
    stop();
    if (was) return;
    const a = artworks.find((x) => x.id === b.dataset.narrate);
    if (!a) return;
    const problem = () =>
      (b.nextElementSibling.textContent = t(
        "Speech unavailable on this device.",
        "Synthèse vocale indisponible.",
        "Озвучення недоступне на цьому пристрої.",
      ));
    if (!window.speechSynthesis) return problem();
    const narrator = document.createElement("textarea");
    narrator.innerHTML = [
      a.title,
      artworkText(a).description,
      ARTWORK_INSPIRATION[language()]?.[a.id],
    ]
      .filter(Boolean)
      .join(". ")
      .replace(/\.{2,}/g, ".");
    const text = narrator.value;
    const voice = new SpeechSynthesisUtterance(text);
    voice.lang = locale();
    voice.rate = 0.93;
    talking = b;
    b.setAttribute("aria-pressed", "true");
    voice.onend = () => {
      if (talking === b) stop();
    };
    voice.onerror = () => {
      if (talking === b) {
        stop();
        problem();
      }
    };
    window.speechSynthesis.speak(voice);
  });
  $("#artwork-modal")?.addEventListener("close", stop);
  window.addEventListener("pagehide", stop);
  document.addEventListener("change", (e) => {
    if (e.target.matches("#language,#footer-language")) stop();
  });
})();
