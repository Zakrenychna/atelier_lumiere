(() => {
  const A = Atelier,
    { $, t, pick, esc, cad, api, handle, language, checkout } = A;
  let shop = null,
    catalog = [],
    quoteKey = 0,
    cart = [],
    timer,
    closing,
    format = "";
  const params = new URLSearchParams(location.search);
  const cartKey = "atelier-cart-v1",
    modal = $("#checkout-modal"),
    form = $("#checkout-form");
  try {
    const saved = JSON.parse(localStorage.getItem(cartKey));
    if (Array.isArray(saved)) cart = saved.filter((x) => typeof x === "string");
  } catch {}
  const counts = () =>
    [...new Set(cart)].map((slug) => ({
      slug,
      quantity: cart.filter((x) => x === slug).length,
    }));

  const text = () => ({
    cart: t("Shopping cart", "Panier", "Кошик"),
    shipping: t("Shipping", "Livraison", "Доставка"),
    country: t("Ship to", "Destination", "Країна доставки"),
    gift: t("Gift card code", "Code de carte cadeau", "Код сертифіката"),
    email: t("Your email", "Votre courriel", "Ваша пошта"),
    promo: t("Promo code", "Code promo", "Промокод"),
    balance: t("Balance", "Solde", "Залишок"),
    total: t("Total before tax", "Total avant taxes", "Сума до податків"),
    savings: t("Discount", "Réduction", "Знижка"),
    apply: t("Calculate", "Calculer", "Розрахувати"),
    pay: t("Continue to Stripe", "Continuer vers Stripe", "Перейти до Stripe"),
    auction: t("Auction", "Enchère", "Аукціон"),
    bid: t("Place bid", "Enchérir", "Зробити ставку"),
    charge: t(
      "Charged in CAD. Taxes calculated at checkout.",
      "Paiement en CAD. Taxes calculées à la caisse.",
      "Оплата в CAD. Податки розраховуються під час оплати.",
    ),
  });
  const choices = (map, value) =>
    Object.entries(map)
      .map(
        ([k, label]) =>
          `<option value="${esc(k)}" ${value === k ? "selected" : ""}>${esc(label)}</option>`,
      )
      .join("");
  const auction = (a) => shop?.auctions.find((x) => x.slug === a.id);
  A.purchase = (a) =>
    auction(a)?.ended && !auction(a).leading
      ? ""
      : auction(a) && !auction(a).ended
        ? `<a class="text-link" href="#auctions" data-lot>${text().auction} ↗</a>`
        : `<button type="button" class="button outline cart-add" data-cart-add="${esc(a.id)}">${t("Add to cart", "Ajouter au panier", "У кошик")}</button>`;
  function preferences() {
    const currencies = Object.keys(A.rates);
    $("#shop-preferences").innerHTML = `
   <label>${t("Format", "Format", "Формат")}<select id="product-filter">${choices({ "": t("All", "Tous", "Усі"), ...Object.fromEntries(Object.entries(A.formats()).slice(0, 5)) }, format)}</select></label>
   <label>${t("Price display", "Prix en", "Валюта")}<select id="currency">${choices(Object.fromEntries(currencies.map((c) => [c, c])), A.currency())}</select></label>
   <label>${t("Season", "Saison", "Сезон")}<select id="season">${choices({ auto: t("Automatic", "Automatique", "Автоматично"), classic: t("Classic", "Classique", "Класичне"), spring: t("Spring", "Printemps", "Весна"), summer: t("Summer", "Été", "Літо"), autumn: t("Autumn", "Automne", "Осінь"), winter: t("Winter", "Hiver", "Зима") }, localStorage.getItem("atelier-season") || "auto")}</select></label>
   <button class="text-link" id="shipping-button" type="button">${t("Shipping calculator", "Calcul de livraison", "Розрахунок доставки")} ↗</button>
   ${A.currency() === "CAD" ? "" : `<small>${t("Approximate conversion", "Conversion indicative", "Орієнтовний курс")} · 1 CAD ≈ ${A.rates[A.currency()]} ${A.currency()} · ${text().charge}</small>`}`;
    $("#currency").onchange = (e) => {
      localStorage.setItem("atelier-currency", e.target.value);
      preferences();
      render();
      renderDiscoveryResults();
      renderQuiz();
      drawLots();
      renderCart();
    };
    $("#season").onchange = (e) => {
      localStorage.setItem("atelier-season", e.target.value);
      A.season();
    };
    $("#product-filter").onchange = (e) => {
      format = e.target.value;
      render();
    };
    $("#shipping-button").onclick = shippingCalculator;
    for (const option of $("#price-filter").options)
      if (option.value) option.textContent = money(Number(option.value));
  }
  function popup(html) {
    const dialog = $("#al-dialog");
    $("#al-dialog-body").innerHTML = html;
    if (!dialog.open) dialog.showModal();
  }
  function countries() {
    const names = new Intl.DisplayNames(A.locale(), { type: "region" });
    return Object.fromEntries(
      Object.keys(shop?.rates || {}).map((c) => [c, names.of(c)]),
    );
  }
  function shippingCalculator() {
    const rates = shop?.rates || {
      CA: { base: 1500, extra: 500 },
      US: { base: 2500, extra: 800 },
    };
    popup(`<h2>${text().shipping}</h2><div class="al-form"><label>${text().country}<select id="ship-country">${choices(shop ? countries() : { CA: "Canada", US: "USA" })}</select></label>
  <label>${t("Number of works", "Nombre d’œuvres", "Кількість робіт")}<input type="number" min="1" max="20" required value="1" id="ship-n"></label>
  <output id="ship-result"></output>${!shop ? `<small>${t("Sample rates · studio offline", "Exemple de tarifs · hors ligne", "Приклад тарифів · студія офлайн")}</small>` : ""}</div>`);
    function update() {
      const rate = rates[$("#ship-country").value],
        input = $("#ship-n");
      $("#ship-result").textContent = input.checkValidity()
        ? cad(rate.base + rate.extra * (Number(input.value) - 1))
        : "—";
    }
    $("#ship-country").onchange = $("#ship-n").oninput = update;
    update();
  }
  window.addEventListener("storage", (e) => {
    if (e.key !== cartKey) return;
    try {
      const ids = JSON.parse(e.newValue || "[]");
      if (Array.isArray(ids)) {
        cart = ids.filter((x) => typeof x === "string");
        renderCart();
      }
    } catch {}
  });
  function renderCart() {
    ++quoteKey;
    const v = text(),
      prev = Object.fromEntries(new FormData(form));
    $(".cart-count").textContent = cart.length;
    $("#checkout-title").textContent = v.cart;
    $("#cart-lines").innerHTML = cart.length
      ? counts()
          .map(({ slug: id, quantity }) => {
            const a = artworks.find((x) => x.id === id && x.live);
            return `<div class="al-cart-line"><span>${a?.title || esc(id)}<small>${a ? cad(Math.round(a.price * 100) * quantity) : t("Unavailable", "Indisponible", "Недоступно")}</small></span>${a && ["poster", "postcard", "print"].includes(a.format) ? `<input aria-label="${t("Quantity", "Quantité", "Кількість")}" data-quantity="${esc(id)}" type="number" min="1" max="${Math.min(20, a.stock)}" value="${quantity}">` : ""}<button type="button" aria-label="${t("Remove", "Retirer", "Видалити")}" data-cart-remove="${esc(id)}">×</button></div>`;
          })
          .join("")
      : t("Your cart is empty.", "Votre panier est vide.", "Кошик порожній.");
    form.hidden = !cart.length;
    if (!cart.length) {
      form.innerHTML = "";
      return;
    }
    if (!shop) {
      form.innerHTML = `<p>${A.failed()}</p>`;
      return;
    }
    form.innerHTML = `<label>${v.email}<input type="email" name="email" value="${esc(prev.email || shop.account)}" autocomplete="email" required></label>
   <label>${v.country}<select name="country">${choices(countries(), prev.country)}</select></label>
   <div class="al-pair"><label>${v.promo}<input name="promo" maxlength="80" value="${esc(prev.promo)}"></label>
   <label>${v.gift}<input name="gift" autocomplete="off" maxlength="80" value="${esc(prev.gift)}"></label></div>
   <small>${t("The higher of your personal discount and promo applies. Auctions excluded.", "La meilleure remise s’applique, hors enchères.", "Діє більша з персональної знижки та промокоду. Аукціонні лоти виключено.")}</small>
   <button type="button" id="refresh-quote" class="text-link">${v.apply} ↻</button>
   <div class="al-bill" aria-live="polite" id="cart-total"></div>
   ${shop.installments ? `<label class="al-check"><input type="checkbox" name="installments"> ${t("Pay in installments with Klarna, subject to eligibility", "Paiement fractionné Klarna, sous réserve d’admissibilité", "Оплата частинами через Klarna за умови схвалення")}</label>` : ""}
   <small>${v.charge}</small><p role="status" id="checkout-status"></p>
   <button class="button primary" type="submit" disabled>${v.pay} ↗</button>`;
    $("#refresh-quote").onclick = quote;
    if (modal.open) quote();
  }
  function payload() {
    const fields = Object.fromEntries(new FormData(form));
    for (const k of ["promo", "gift"]) if (!fields[k]?.trim()) delete fields[k];
    return { ...fields, items: counts(), installments: !!fields.installments };
  }
  async function quote() {
    clearTimeout(timer);
    if (!cart.length || !shop || !modal.open) return;
    const current = ++quoteKey,
      v = text(),
      out = $("#cart-total"),
      pay = form.querySelector("button[type=submit]");
    pay.disabled = true;
    out.textContent = "…";
    try {
      const { email, ...p } = payload();
      const q = await api("/checkout/quote", "POST", p);
      if (current !== quoteKey) return;
      out.innerHTML = [
        [t("Art", "Œuvres", "Роботи"), q.subtotal],
        [v.shipping, q.shipping],
        [v.savings, -q.discount],
        [v.gift, -q.credit],
        [v.total, q.total],
        [v.balance, q.remaining],
      ]
        .filter(([, n], i) => n !== null && (![2, 3].includes(i) || n !== 0))
        .map(
          ([key, n]) =>
            `<div><span>${key}</span><strong>${cad(n)}</strong></div>`,
        )
        .join("");
      pay.disabled = false;
    } catch (e) {
      if (current === quoteKey) out.textContent = A.error(e);
    }
  }
  $("#cart-lines").onchange = (e) => {
    const field = e.target,
      id = field.dataset.quantity;
    if (!id) return;
    if (field.value && field.checkValidity()) {
      const n = Number(field.value);
      const pos = cart.indexOf(id);
      cart = cart.filter((x) => x !== id);
      cart.splice(pos, 0, ...Array(n).fill(id));
      save();
    }
    renderCart();
    document.querySelector(`[data-quantity="${CSS.escape(id)}"]`)?.focus();
  };
  form.oninput = (e) => {
    if (e.target.name === "email") return;
    quoteKey++;
    clearTimeout(timer);
    form.querySelector("button[type=submit]").disabled = true;
    timer = setTimeout(quote, 450);
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    handle($("#checkout-status"), () => checkout(payload()), e.submitter);
  };
  function openCart() {
    $("#artwork-modal").close();
    renderCart();
    modal.showModal();
    quote();
  }
  function save() {
    localStorage.setItem(cartKey, JSON.stringify(cart));
  }
  document.addEventListener("click", (e) => {
    let add = e.target.closest("[data-cart-add]"),
      remove = e.target.closest("[data-cart-remove]");
    if (add) {
      if (!cart.includes(add.dataset.cartAdd)) cart.push(add.dataset.cartAdd);
      save();
      openCart();
    }
    if (remove) {
      cart = cart.filter((s) => s !== remove.dataset.cartRemove);
      save();
      renderCart();
    }
    if (e.target.closest(".cart-open")) openCart();
    if (e.target.closest("[data-lot]")) $("#artwork-modal").close();
    if (e.target.closest(".clear-filters")) format = "";
  });
  function gifts() {
    const v = text(),
      gift = $("#gift-card-form");
    $("#gift-info").innerHTML =
      `<p>${t("Sent by email after payment. Redeem in the cart or toward a commission deposit.", "Envoi par courriel après paiement. Utilisable au panier ou pour un acompte.", "Код надійде на пошту після оплати. Застосуйте його в кошику чи для передоплати індивідуальної роботи.")}</p>${!shop?.gift ? `<small>${t("Gift checkout is not configured yet.", "Achat de cartes non configuré.", "Продаж сертифікатів ще не налаштовано.")}</small>` : ""}`;
    const old = Object.fromEntries(new FormData(gift));
    gift.innerHTML = `<fieldset><legend>${t("Value", "Montant", "Номінал")}</legend><div class="gift-options">${[75, 150, 300].map((n) => `<label><input type="radio" name="amount" value="${n * 100}" ${Number(old.amount || 7500) === n * 100 ? "checked" : ""}><span>${n} CAD</span></label>`).join("")}</div></fieldset>
   <label>${v.email}<input name="email" type="email" required value="${esc(old.email || shop?.account)}"></label>
   <label>${t("Recipient’s email", "Courriel du destinataire", "Пошта одержувача")}<input name="recipient" type="email" required value="${esc(old.recipient)}"></label>
   <label>${t("Your note", "Votre message", "Побажання")}<textarea name="message" rows="2" maxlength="800">${esc(old.message)}</textarea></label>
   <button class="button primary" type="submit" ${shop?.gift ? "" : "disabled"}>${v.pay} ↗</button><p role="status"></p>`;
    gift.onsubmit = (e) => {
      e.preventDefault();
      const fields = Object.fromEntries(new FormData(gift));
      handle(
        gift.querySelector("[role=status]"),
        () =>
          checkout({ ...fields, kind: "gift", amount: Number(fields.amount) }),
        e.submitter,
      );
    };
    const check = $("#gift-balance");
    check.innerHTML = `<label>${v.gift}<input name="code" required maxlength="80" autocomplete="off"></label><button class="text-link">${v.balance} ↗</button><output></output>`;
    check.onsubmit = (e) => {
      e.preventDefault();
      const out = check.querySelector("output");
      handle(
        out,
        async () => {
          out.textContent = cad(
            (
              await api("/gifts/balance", "POST", {
                code: check.elements.code.value,
              })
            ).balance,
          );
        },
        e.submitter,
      );
    };
  }

  function drawLots() {
    clearTimeout(closing);
    const next = shop?.auctions.find((b) => !b.ended);
    if (next) {
      const wait = new Date(next.ends_at) - Date.now() + 1200;
      closing = setTimeout(
        () => refresh().catch(() => {}),
        Math.max(10000, Math.min(wait, 2147483647)),
      );
    }
    const v = text();
    $("#auctions").innerHTML =
      `<p class="eyebrow">ATELIER LUMIÈRE · ${t("Originals", "Originaux", "Оригінали")}</p><h2>${t("Live auctions", "Ventes aux enchères", "Аукціони")}</h2>
  <div class="al-lots">${
    shop?.auctions
      .filter((b) => !b.ended || b.leading)
      .map((b) => {
        const min = b.highest ? b.highest + b.increment : b.opening;
        return `<article>${b.image ? `<img loading="lazy" src="${esc(b.image)}" alt="">` : ""}<h3>${pick(b.title)}</h3>
   <p>${A.date(b.ends_at, { dateStyle: "medium", timeStyle: "short" })}</p><strong>${cad(b.highest || b.opening)}</strong>
   ${
     b.ended
       ? `<button class="button primary" data-cart-add="${esc(b.slug)}">${t("You won · check out", "Adjudication · payer", "Ви перемогли · оплатити")} ↗</button>`
       : `<form class="al-form" data-bid="${b.id}">${b.leading ? `<p>${t("Your bid leads", "Votre offre est en tête", "Ваша ставка найвища")}</p>` : ""}
    <label>${t("Minimum", "Minimum", "Мінімум")} · ${cad(min)}<input name="amount" type="number" min="${min / 100}" max="1000000" step="0.01" value="${min / 100}" required></label>
    <button class="button outline">${v.bid} ↗</button><p role="status"></p></form>`
   }</article>`;
      })
      .join("") ||
    `<p>${t("No open lots at the moment.", "Aucun lot ouvert en ce moment.", "Зараз немає відкритих лотів.")}</p>`
  }</div>
  <button class="text-link" id="reload-lots">${t("Refresh", "Actualiser", "Оновити")} ↻</button><span role="status" id="lot-status"></span>
  <div id="waiting">${shop?.waiting.map((w) => `<div class="al-inline"><strong>${pick(w.title)}</strong><button class="text-link release-notify" data-release="${esc(w.slug)}"></button></div>`).join("") || ""}</div>`;
    $("#reload-lots").onclick = () => handle($("#lot-status"), refresh);
    document.querySelectorAll("[data-bid]").forEach(
      (f) =>
        (f.onsubmit = (e) => {
          e.preventDefault();
          handle(
            f.querySelector("[role=status]"),
            async () => {
              await api(`/auctions/${f.dataset.bid}/bids`, "POST", {
                amount: Math.round(Number(f.elements.amount.value) * 100),
              });
              await refresh();
            },
            e.submitter,
          );
        }),
    );
    document.querySelectorAll("[data-release]").forEach((button) => {
      const slug = button.dataset.release,
        subscribed = shop?.alerts.includes(slug);
      button.textContent = subscribed
        ? t("Turn off alert", "Désactiver l’alerte", "Скасувати сповіщення")
        : t(
            "Notify me when available",
            "M’avertir de la mise en vente",
            "Повідомити про появу в продажу",
          );
      button.setAttribute("aria-pressed", String(!!subscribed));
      button.onclick = () => {
        const status = button.closest("#waiting")
          ? $("#lot-status")
          : $(".release-status-message");
        handle(
          status,
          async () => {
            await api("/alerts/" + encodeURIComponent(slug), "PUT", {
              active: !subscribed,
            });
            await refresh();
          },
          button,
        );
      };
    });
  }
  function renderCatalog() {
    if (!catalog.length) return;
    const next = catalog.map((x) => {
      const lot = shop?.auctions.find((b) => b.slug === x.slug);
      const photo = x.images?.find((i) => i.primary) || x.images?.[0];
      return {
        live: true,
        id: x.slug,
        title: pick(x.title) || esc(x.slug),
        price: Number(lot?.highest || lot?.opening || x.price_cents) / 100,
        width: Number(x.width_cm),
        height: Number(x.height_cm),
        format: x.format,
        stock: x.inventory_count,
        size: x.width_cm < 35 ? "small" : x.width_cm >= 60 ? "large" : "medium",
        style: esc(x.style || ""),
        colors: x.colors.map(esc),
        moods: [],
        roomTypes: [],
        tags: x.colors.map(esc),
        year: new Date(x.created_at).getFullYear(),
        url: photo?.url || "assets/favicon.svg",
        desc: pick(x.description),
        technique: pick(x.technique),
        materials: pick(x.materials),
        availability: "available",
        status:
          lot?.ended && !lot.leading
            ? t("Sold at auction", "Adjugé", "Аукціон завершено")
            : lot && !lot.ended
              ? text().auction
              : `${A.formats()[x.format]}${x.edition_size ? ` · ${x.inventory_count}/${x.edition_size} ${t("left", "restants", "доступно")}` : ""}`,
      };
    });
    artworks.splice(0, artworks.length, ...next);
    for (const node of document.querySelectorAll(
      "#catalog .demo-label,#catalog .price-note",
    ))
      node.hidden = true;
    $("#availability-filter").innerHTML =
      `<option value="">${t("Available", "Disponibles", "У продажу")}</option>`;
    populateStyleFilter();
    render();
    selectOptions();
    renderMoodCards();
    renderDiscoveryResults();
    $("#room-artwork-select").innerHTML = next
      .map((a) => `<option value="${a.id}">${a.title}</option>`)
      .join("");
    renderRoomArtwork();
  }
  async function refresh() {
    const [info, data] = await Promise.all([api("/shop"), api("/artworks")]);
    shop = info;
    catalog = data.artworks.filter(
      (x) => x.inventory_count > 0 && x.currency.toUpperCase() === "CAD",
    );
    renderCatalog();
    drawLots();
  }
  function translateShop() {
    preferences();
    gifts();
    drawLots();
    renderCart();
    const f = $("#message-form");
    $("#contact-note").textContent = shop ? "" : A.failed();
    f.querySelector("button[type=submit]").textContent =
      t("Send message", "Envoyer", "Надіслати повідомлення") + " ↗";
  }
  $("#message-form").onsubmit = (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    if (!f.reportValidity()) return;
    const out = f.querySelector(".form-status");
    handle(
      out,
      async () => {
        await api("/inquiries", "POST", {
          ...Object.fromEntries(new FormData(f)),
          locale: language(),
        });
        f.reset();
        out.textContent = t("Sent.", "Envoyé.", "Надіслано.");
      },
      e.submitter,
    );
  };
  async function returnPage() {
    const token = params.get("receipt"),
      cert = params.get("certificate"),
      cancel = params.get("cancel");
    if (!token && !cert && !cancel) return;
    popup("…");
    await handle($("#al-dialog-body"), async () => {
      if (cancel) {
        await api(`/checkout/${encodeURIComponent(cancel)}/cancel`, "POST");
        popup(
          `<h2>${A.phase("cancelled")}</h2><p>${t("Your cart is saved.", "Votre panier est conservé.", "Кошик збережено.")}</p>`,
        );
        history.replaceState(null, "", location.pathname);
        return;
      }
      if (cert) {
        const c = await api(`/certificates/${encodeURIComponent(cert)}`);
        popup(`<div class="al-cert"><p class="eyebrow">ATELIER LUMIÈRE</p><h2>${t("Certificate of authenticity", "Certificat d’authenticité", "Сертифікат автентичності")}</h2><h3>${pick(c.title)}</h3>
     <p>${A.formats()[c.format]} ${c.edition_number ? `№ ${c.edition_number}/${c.edition_size}` : ""} · ${A.date(c.issued_at)}</p>
     <img alt="QR" src="${esc(c.qr)}"><small>${esc(c.token)}</small><button class="text-link" id="print-cert">${t("Print", "Imprimer", "Друкувати")}</button></div>`);
        $("#print-cert").onclick = () => window.print();
        return;
      }
      const load = async (attempt = 0) => {
        const o = await api(`/receipts/${encodeURIComponent(token)}`);
        if (
          ["paid", "processing", "shipped", "completed"].includes(o.status) &&
          o.kind === "sale" &&
          sessionStorage.getItem("atelier-order") === o.id
        ) {
          cart = [];
          save();
          renderCart();
          sessionStorage.removeItem("atelier-order");
        }
        popup(
          `${A.receipt(o)}<a href="account.html" class="text-link">${t("My account", "Mon compte", "Мій кабінет")} ↗</a>`,
        );
        if (o.status === "pending_payment" && attempt < 10)
          setTimeout(() => {
            if ($("#al-dialog").open) load(attempt + 1).catch(() => {});
          }, 2500);
      };
      await load();
    });
  }
  $(".clear-filters").addEventListener("click", () => (format = ""));
  document.addEventListener("change", (e) => {
    if (e.target.matches("#language,#footer-language")) {
      renderCatalog();
      translateShop();
    }
  });
  translateShop();
  refresh()
    .then(() => {
      translateShop();
      if (params.get("work")) showArt(params.get("work"));
    })
    .catch(() => {});
  returnPage();
})();
