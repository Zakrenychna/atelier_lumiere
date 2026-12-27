(() => {
  const A = Atelier,
    { $, t, api, handle, cad, date, esc, pick, images, phase } = A,
    host = $("#studio-panel"),
    admin = !!$("#admin-dashboard");
  const title = () =>
    t(
      "Custom commissions",
      "Commandes personnalisées",
      "Індивідуальні замовлення",
    );
  const save = () => t("Save", "Enregistrer", "Зберегти");
  const saved = () => t("Saved", "Enregistré", "Збережено");
  const remove = () => t("Remove", "Supprimer", "Видалити");
  const button = (label, name = "", value = "") =>
    `<button class="button outline" name="${name}" value="${value}">${label}</button>`;
  const status = '<p role="status"></p>';
  const wrap = (id, fields) =>
    `<form class="al-form" id="${id}">${fields}${status}</form>`;
  function submit(form, callback) {
    form.onsubmit = (e) => {
      e.preventDefault();
      const data = new FormData(form),
        node = form.querySelector("[role=status]");
      handle(
        node,
        async () =>
          callback(Object.fromEntries(data), e.submitter?.value, node, data),
        e.submitter,
      );
    };
  }
  const amount = (name, label, value = "") =>
    `<label>${label} · CAD<input name="${name}" type="number" min="0.50" max="1000000" step=".01" required value="${value}"></label>`;
  function projectActions(c) {
    if (admin) {
      const next = {
        requested: "quoted",
        funded: "sketch",
        revision: "sketch",
        approved: "painting",
        painting: "ready",
        ready: "completed",
      }[c.stage];
      return `${next === "quoted" ? amount("quote", t("Final quote", "Devis final", "Погоджена вартість"), c.estimate / 100) : ""}
   ${next === "sketch" ? `<label>${t("Sketch", "Croquis", "Ескіз")}<input name="photos" type="file" accept="image/jpeg,image/png,image/webp" required></label>` : ""}
   <div class="al-inline">${next ? button(next === "quoted" ? t("Send quote", "Envoyer le devis", "Надіслати пропозицію") : next === "sketch" ? t("Send sketch", "Envoyer le croquis", "Надіслати ескіз") : phase(next), "stage", next) : ""}
   ${["requested", "quoted"].includes(c.stage) && !c.pending ? `<button class="text-link" name="stage" value="cancelled" formnovalidate>${t("Cancel request", "Annuler la demande", "Скасувати заявку")}</button>` : ""}</div>`;
    }
    if (c.stage === "quoted") {
      return c.pending
        ? phase("pending_payment")
        : `<label>${t("Gift code (optional)", "Code cadeau facultatif", "Код сертифіката (за бажанням)")}<input name="gift" maxlength="80" autocomplete="off"></label>
    ${button(t("Pay deposit", "Verser l’acompte", "Внести передоплату") + " · " + cad(c.deposit), "stage", "pay")}`;
    }
    if (c.stage === "sketch")
      return `<div class="al-inline">${button(t("Approve sketch", "Valider le croquis", "Погодити ескіз"), "stage", "approved")}${button(t("Request changes", "Demander des modifications", "Попросити зміни"), "stage", "revision")}</div>`;
    return "";
  }
  function project(c) {
    const steps = [
      "requested",
      "quoted",
      "funded",
      "sketch",
      "approved",
      "painting",
      "ready",
      "completed",
    ];
    const pos = steps.indexOf(c.stage === "revision" ? "sketch" : c.stage);
    return `<article class="al-project" data-project="${c.id}">
   <p class="eyebrow">${date(c.day)} · ${esc(c.display_name)}</p>
   <h3>${c.kind === "portrait" ? t("Pet portrait", "Portrait animalier", "Портрет улюбленця") : t("Painting", "Tableau", "Картина")} · ${c.width_cm} × ${c.height_cm} cm</h3>
   <strong>${phase(c.stage)}</strong>
   <ol class="al-progress">${steps.map((k, i) => `<li class="${i <= pos ? "done" : ""}" ${i === pos ? 'aria-current="step"' : ""}>${phase(k)}</li>`).join("")}</ol>
   <p>${esc(c.palette)}</p><p>${esc(c.brief)}</p>${images(c.photos)}
   <p>${t("Estimate", "Estimation", "Оцінка")} · ${cad(c.estimate)}</p>
   ${c.quote ? `<p>${t("Quote", "Devis", "Ціна")} · ${cad(c.quote)} / ${t("Deposit", "Acompte", "Передоплата")} · ${cad(c.deposit)}</p>` : ""}
   ${c.sketch_id ? `<h4>${t("Latest sketch", "Dernier croquis", "Останній ескіз")}</h4><a href="${A.photo(c.sketch_id)}" rel="noopener" target="_blank"><img class="al-sketch" alt="${phase("sketch")}" src="${A.photo(c.sketch_id)}"></a>` : ""}
   ${wrap(`action-${c.id}`, projectActions(c))}
   <details class="al-chat"><summary>${t("Studio chat", "Échanger avec l’atelier", "Чат із майстернею")}</summary><div class="al-thread" role="log"></div>
   ${wrap(`chat-${c.id}`, `<label>${t("Message", "Message", "Повідомлення")}<textarea name="message" maxlength="2500" rows="2" required></textarea></label>${button(t("Send", "Envoyer", "Надіслати"))}`)}</details></article>`;
  }
  async function history(article) {
    const container = article.querySelector(".al-thread");
    const messages = await api(
      `/commissions/${article.dataset.project}/messages`,
    );
    if (container.dataset.size === String(messages.length)) return;
    container.dataset.size = messages.length;
    container.innerHTML = messages
      .map(
        (m) =>
          `<div class="al-bubble ${m.artist ? "artist" : ""}"><small>${m.artist ? t("Artist", "Artiste", "Художник") : t("Client", "Client", "Замовник")} · ${date(m.created_at, { dateStyle: "short", timeStyle: "short" })}</small><div>${esc(m.message)}</div></div>`,
      )
      .join("");
    container.scrollTop = container.scrollHeight;
  }
  setInterval(() => {
    if (!document.hidden && !host.hidden)
      host
        .querySelectorAll(".al-chat[open]")
        .forEach((d) => history(d.closest("article")).catch(() => {}));
  }, 6000);
  async function projects() {
    const rows = await api("/commissions" + (admin ? "?all=1" : ""));
    $("#projects").innerHTML =
      rows.map(project).join("") ||
      `<p>${t("No requests yet.", "Aucune demande.", "Заявок поки немає.")}</p>`;
    for (const c of rows) {
      const article = $(`[data-project="${c.id}"]`);
      const chat = article.querySelector("details");
      chat.ontoggle = () => {
        if (chat.open)
          history(article).catch(
            (e) =>
              (article.querySelector(".al-thread").textContent = A.error(e)),
          );
      };
      submit($("#chat-" + c.id), async (data) => {
        await api(`/commissions/${c.id}/messages`, "POST", data);
        $("#chat-" + c.id).reset();
        await history(article);
      });
      submit($("#action-" + c.id), async (data, stage, node, body) => {
        if (!stage) return;
        if (stage === "pay")
          return A.checkout({
            kind: "deposit",
            commission: c.id,
            gift: data.gift || undefined,
          });
        if (admin) {
          if (
            stage === "cancelled" &&
            !confirm(
              t(
                "Cancel this request?",
                "Annuler la demande ?",
                "Скасувати заявку?",
              ),
            )
          )
            return;
          body.set("stage", stage);
          if (data.quote)
            body.set("quote", Math.round(Number(data.quote) * 100));
          await api(`/admin/commissions/${c.id}/stage`, "POST", body);
        } else
          await api(`/commissions/${c.id}/decision`, "POST", {
            stage,
            sketch: c.sketch_id,
          });
        await projects();
      });
    }
  }
  function reviewForm(o) {
    if (
      o.kind !== "sale" ||
      !["paid", "processing", "shipped", "completed"].includes(o.status)
    )
      return "";
    const label = t("Photo review", "Avis avec photos", "Відгук із фото");
    return `<details><summary>${label}</summary>${wrap(
      `review-${o.id}`,
      o.review
        ? button(t("Withdraw review", "Retirer l’avis", "Відкликати відгук"))
        : `
   <label>${t("Public name", "Nom affiché", "Публічне ім’я")}<input name="author" maxlength="100" required></label>
   <label>${t("Rating", "Note", "Оцінка")}<select name="rating">${[5, 4, 3, 2, 1].map((n) => `<option value="${n}">${"★".repeat(n)}</option>`).join("")}</select></label>
   <label>${label}<textarea name="body" minlength="3" maxlength="4000" rows="3" required></textarea></label>${A.inputPhotos()}
   <label class="al-check"><input name="consent" type="checkbox" required>${t("I agree to publish my name, review and photos in the gallery.", "J’autorise la publication de mon nom, de mon avis et de mes photos.", "Даю згоду на публікацію мого імені, відгуку й фото в галереї.")}</label>
   ${button(t("Submit for review", "Envoyer pour modération", "Надіслати на модерацію"))}`,
    )}</details>`;
  }
  function orders(list) {
    $("#account-orders").innerHTML =
      list.map((o) => A.receipt(o) + reviewForm(o)).join("") || "—";
    for (const o of list) {
      const f = $("#review-" + o.id);
      if (!f) continue;
      submit(f, async (_, __, node, body) => {
        if (o.review) await api("/reviews/" + o.review, "DELETE");
        else {
          body.set("order", o.id);
          await api("/reviews", "POST", body);
        }
        orders((await api("/orders")).orders);
        $("#account-status").textContent = saved();
      });
    }
  }
  async function account(list) {
    orders(list);
    await panel();
    const { notifications } = await api("/notifications");
    $("#panel-extra").innerHTML =
      `<details><summary>${t("Notifications", "Notifications", "Сповіщення")} · ${notifications.length}</summary>${notifications.map((n) => `<p>${date(n.created_at)} · ${pick(n.title)} · ${pick(n.body)}</p>`).join("")}</details>`;
    if (["#studio-panel", "#account-orders"].includes(location.hash))
      $(location.hash).scrollIntoView();
  }
  async function panel() {
    host.innerHTML = `<h2>${title()}</h2><div class="al-inline">${admin ? "" : `<a class="text-link" href="index.html#custom-form">${t("New request", "Nouvelle demande", "Нова заявка")} ↗</a>`}<button class="text-link" id="refresh-projects">${t("Refresh", "Actualiser", "Оновити")} ↻</button></div>
    <div id="projects"></div><div id="panel-extra"></div><p id="panel-status" role="status"></p>`;
    $("#refresh-projects").onclick = () => handle($("#panel-status"), projects);
    await projects();
    if (admin) await manage();
  }

  async function manage(openId) {
    const [studio, reviews, promos, art] = await Promise.all([
      api("/studio"),
      api("/admin/reviews"),
      api("/admin/promotions"),
      api("/admin/artworks"),
    ]);
    const kinds = {
      journal: t("Journal", "Journal", "Щоденник"),
      film: t("Video", "Vidéo", "Відео"),
      event: t("Event", "Événement", "Подія"),
      year: t("Timeline", "Parcours", "Історія за роками"),
      audio: t("Narration", "Récit audio", "Аудіорозповідь"),
    };
    const day = `<label>${t("Date", "Date", "Дата")}<input name="day" type="date" required></label>`;
    const section = (id, label, html) =>
      `<details id="${id}" ${openId === id ? "open" : ""}><summary>${label}</summary>${html}</details>`;
    $("#panel-extra").innerHTML =
      section(
        "dates",
        t("Available dates", "Dates disponibles", "Вільні дати"),
        wrap("dates-form", day + button(save())) +
          studio.slots
            .map(
              (d) =>
                `<button class="al-small" data-close-day="${d}">${date(d)} ×</button>`,
            )
            .join(""),
      ) +
      section(
        "entries",
        t(
          "Journal, dates & media",
          "Journal, dates et médias",
          "Щоденник, події та медіа",
        ),
        wrap(
          "entries-form",
          `
    <label>${t("Type", "Type", "Тип")}<select name="kind">${Object.entries(
      kinds,
    )
      .map(([k, v]) => `<option value="${k}">${v}</option>`)
      .join("")}</select></label>${day}
    ${["en", "fr", "ua"].map((l) => `<label>${t("Title", "Titre", "Заголовок")} · ${l.toUpperCase()}<input name="title-${l}" ${l === "en" ? "required" : ""} maxlength="180"></label><label>${t("Text", "Texte", "Текст")} · ${l.toUpperCase()}<textarea rows="2" name="body-${l}" maxlength="8000"></textarea></label>`).join("")}
    <label>${t("Direct HTTPS media or event URL", "Adresse HTTPS du fichier ou événement", "Пряме HTTPS-посилання на файл або подію")}<input name="media" type="url" pattern="https://.+" maxlength="1500"></label>
    <label>${t("Artwork ID for audio", "Identifiant de l’œuvre pour l’audio", "Код картини для аудіо")}<input name="slug" placeholder="AL-001" list="known-slugs"><datalist id="known-slugs">${art.artworks.map((a) => `<option value="${esc(a.slug)}">`).join("")}</datalist></label>
    ${button(t("Publish", "Publier", "Опублікувати"))}`,
        ) +
          studio.entries
            .map(
              (r) =>
                `<p>${kinds[r.kind]} · ${date(r.day)} · ${pick(r.title)} <button class="al-small" data-remove="${r.id}">${remove()}</button></p>`,
            )
            .join(""),
      ) +
      section(
        "moderation",
        t("Photo reviews", "Avis et photos", "Відгуки та фото") +
          " · " +
          reviews.length,
        reviews
          .map(
            (
              r,
            ) => `<article><p>${esc(r.author)} · ${r.rating}/5</p>${images(r.photos)}<p>${esc(r.body)}</p>
    <button class="al-small" data-approve="${r.id}">${r.approved ? t("Hide", "Masquer", "Приховати") : t("Publish", "Publier", "Опублікувати")}</button>
    <button class="al-small" data-delete-review="${r.id}">${remove()}</button></article>`,
          )
          .join(""),
      ) +
      section(
        "promos",
        t("Promo codes", "Promotions", "Промокоди"),
        wrap(
          "promos-form",
          `
     <label>${t("Code", "Code", "Код")}<input name="code" required minlength="3" maxlength="80"></label>
     <label>%<input name="percent" type="number" required min="1" max="95"></label>
     <label>${t("Valid through", "Valide jusqu’au", "Діє до")}<input name="expires" type="date" required></label>
     ${button(save())}`,
        ) +
          promos
            .map(
              (p, i) => `<p>${esc(p.code)} · ${p.percent}% · ${date(p.expires)}
     <button class="al-small" data-toggle-promo="${i}">${p.active ? t("Disable", "Désactiver", "Вимкнути") : t("Enable", "Activer", "Увімкнути")}</button></p>`,
            )
            .join(""),
      ) +
      section(
        "lots",
        t("Start auction", "Lancer une enchère", "Відкрити аукціон"),
        wrap(
          "lots-form",
          `
     <label>${t("Original", "Original", "Оригінал")}<select name="artwork" required>${art.artworks
       .filter(
         (a) =>
           a.status === "available" &&
           a.inventory_count === 1 &&
           a.format === "original",
       )
       .map((a) => `<option value="${a.id}">${pick(a.title)}</option>`)
       .join("")}</select></label>
     ${amount("opening", t("Opening bid", "Mise à prix", "Стартова ціна"))}${amount("increment", t("Bid increment", "Pas d’enchère", "Крок ставки"))}
     <label>${t("End · local time", "Fin · heure locale", "Завершення за місцевим часом")}<input name="ends" type="datetime-local" required></label>${button(save())}`,
        ),
      );
    const update = async (id, path, method, body) => {
      await api("/admin/" + path, method, body);
      await manage(id);
      $("#panel-status").textContent = saved();
      if ($("#" + id + "-form [role=status]"))
        $("#" + id + "-form [role=status]").textContent = saved();
    };
    submit($("#dates-form"), (v) =>
      update("dates", "slots/" + v.day, "PUT", { open: true }),
    );
    submit($("#promos-form"), (v) =>
      update("promos", "promotions", "PUT", {
        ...v,
        percent: Number(v.percent),
        active: true,
      }),
    );
    submit($("#entries-form"), (v) => {
      const read = (k) =>
        Object.fromEntries(["en", "fr", "ua"].map((l) => [l, v[k + "-" + l]]));
      return update("entries", "entries", "POST", {
        kind: v.kind,
        title: read("title"),
        body: read("body"),
        day: v.day,
        media: v.media || undefined,
        slug: v.slug || undefined,
      });
    });
    const ef = $("#entries-form").elements;
    ef.kind.onchange = () => {
      ef.media.required = ["film", "audio"].includes(ef.kind.value);
      ef.slug.required = ef.kind.value === "audio";
    };
    submit($("#lots-form"), (v) =>
      update("lots", "auctions", "POST", {
        artwork: v.artwork,
        ends: new Date(v.ends).toISOString(),
        increment: Math.round(v.increment * 100),
        opening: Math.round(v.opening * 100),
      }),
    );
    $("#panel-extra").onclick = (e) => {
      const b = e.target.closest(
        "button[data-close-day],button[data-toggle-promo],button[data-approve],button[data-remove],button[data-delete-review]",
      );
      if (!b) return;
      const d = b.dataset;
      handle(
        $("#panel-status"),
        async () => {
          if (d.closeDay)
            return update("dates", "slots/" + d.closeDay, "PUT", {
              open: false,
            });
          if (d.togglePromo !== undefined) {
            const p = promos[d.togglePromo];
            return update("promos", "promotions", "PUT", {
              ...p,
              active: !p.active,
            });
          }
          if (d.approve)
            return update("moderation", "reviews/" + d.approve, "PATCH", {
              approved: !reviews.find((r) => r.id === d.approve).approved,
            });
          if (confirm(remove() + "?")) {
            if (d.remove)
              return update("entries", "entries/" + d.remove, "DELETE");
            await api("/reviews/" + d.deleteReview, "DELETE");
            await manage("moderation");
          }
        },
        b,
      );
    };
  }
  function product() {
    if (!admin) return;
    $("#studio-tab").textContent = t("Studio", "Atelier", "Майстерня");
    $("#product-type").innerHTML =
      `<label>${t("Format", "Format", "Формат")}<select name="format">${Object.entries(
        A.formats(),
      )
        .slice(0, 5)
        .map(([k, l]) => `<option value="${k}">${l}</option>`)
        .join("")}</select></label>
    <label hidden>${t("Edition size", "Tirage", "Розмір тиражу")}<input name="edition" type="number" min="1" max="10000"></label>`;
    const f = $("#admin-artwork-form").elements;
    f.format.onchange = () => {
      f.edition.required = f.format.value === "limited";
      f.edition.parentNode.hidden = !f.edition.required;
    };
  }
  function discount(u) {
    const div = document.createElement("div");
    div.innerHTML = wrap(
      "personal-" + u.id,
      `<label>${t("Discount", "Remise", "Знижка")} %<input type="number" name="percent" min="0" max="95" value="${u.discount_percent}" required></label>${button(save())}`,
    );
    submit(div.querySelector("form"), async (v, _, n) => {
      await api(`/admin/customers/${u.id}/discount`, "PUT", {
        percent: Number(v.percent),
      });
      n.textContent = saved();
    });
    return div;
  }
  function tracking(o) {
    if (
      o.kind !== "sale" ||
      !["paid", "processing", "shipped", "completed"].includes(o.status)
    )
      return "—";
    const box = document.createElement("div");
    const addr = o.shipping_address || {};
    box.innerHTML =
      `<small>${esc([addr.name, ...Object.values(addr.address || {})].filter(Boolean).join(", "))}</small>` +
      wrap(
        "tracking-" + o.id,
        `
   <label>${t("Status", "État", "Стан")}<select name="status">${["paid", "processing", "shipped", "completed"].map((k) => `<option value="${k}" ${o.status === k ? "selected" : ""}>${phase(k)}</option>`).join("")}</select></label>
   <label>${t("Tracking number", "Numéro de suivi", "Трек-номер")}<input name="fulfillmentReference" maxlength="160" value="${esc(o.fulfillment_reference)}"></label>
   <label>${t("Carrier tracking URL", "URL du transporteur", "Посилання перевізника")}<input type="url" name="trackingUrl" pattern="https://.+" value="${esc(o.tracking_url)}"></label>${button(save())}`,
      );
    submit(box.querySelector("form"), async (v, _, n) => {
      await api("/admin/orders/" + o.id, "PATCH", {
        ...v,
        trackingUrl: v.trackingUrl || null,
      });
      n.textContent = saved();
    });
    return box;
  }
  A.panel = { account, panel, discount, tracking, product };
  product();
})();
