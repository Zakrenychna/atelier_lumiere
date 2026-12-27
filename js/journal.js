(() => {
  const A = Atelier,
    { $, t, esc, pick, date, locale } = A;
  const key = (d) =>
    [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, "0"),
      String(d.getDate()).padStart(2, "0"),
    ].join("-");
  const today = key(new Date());
  function calendar(host, days, select, chosen) {
    let cursor = new Date(
      (chosen || days.find((d) => d >= today) || today).slice(0, 7) +
        "-01T12:00:00",
    );
    function draw() {
      const month = cursor.getMonth(),
        year = cursor.getFullYear(),
        blank = (cursor.getDay() + 6) % 7;
      const labels = Array.from({ length: 7 }, (_, n) =>
        new Date(2024, 0, 1 + n).toLocaleDateString(locale(), {
          weekday: "short",
        }),
      );
      const cells = Array.from(
        { length: new Date(year, month + 1, 0).getDate() },
        (_, n) => {
          const d = key(new Date(year, month, n + 1));
          return `<button type="button" aria-label="${date(d)}" ${days.includes(d) ? "" : "disabled"} aria-pressed="${d === chosen}" data-day="${d}">${n + 1}</button>`;
        },
      ).join("");
      host.innerHTML = `<div class="al-cal-head"><button type="button" aria-label="${t("Previous month", "Mois précédent", "Попередній місяць")}" data-month="-1">←</button><strong aria-live="polite">${cursor.toLocaleDateString(locale(), { month: "long", year: "numeric" })}</strong><button type="button" aria-label="${t("Next month", "Mois suivant", "Наступний місяць")}" data-month="1">→</button></div><div class="al-days">${labels.map((l) => `<span>${l}</span>`).join("")}${"<span></span>".repeat(blank)}${cells}</div>`;
    }
    host.onclick = (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.month) {
        cursor.setMonth(cursor.getMonth() + Number(b.dataset.month));
        draw();
        host.querySelector(`[data-month="${b.dataset.month}"]`).focus();
      }
      if (b.dataset.day) {
        chosen = b.dataset.day;
        draw();
        select(chosen);
        host.querySelector(`[data-day="${chosen}"]`).focus();
      }
    };
    draw();
  }
  A.calendar = calendar;
  let data = null;
  const head = (n, title) =>
    `<p class="eyebrow">ATELIER LUMIÈRE &nbsp; / &nbsp; ${n}</p><h2>${title}</h2>`;
  const list = (k) => (data?.entries || []).filter((e) => e.kind === k);
  function journal() {
    const nav = {
      journal: t("Artist’s journal", "Journal d’atelier", "Щоденник художника"),
      calendar: t(
        "Exhibitions & events",
        "Expositions et événements",
        "Виставки та події",
      ),
      care: t(
        "Caring for paintings",
        "Entretien des œuvres",
        "Догляд за картинами",
      ),
      reviews: t("Art at home", "L’art chez vous", "Картини в оселях"),
      gift: t("Gift card", "Carte cadeau", "Подарунковий сертифікат"),
      auctions: t("Auctions", "Enchères", "Аукціони"),
      account: t("Account", "Compte", "Кабінет"),
    };
    document
      .querySelectorAll("[data-al-nav]")
      .forEach((a) => (a.textContent = nav[a.dataset.alNav]));
    const posts = list("journal").concat([
      {
        title: t(
          "An hour of changing light",
          "Une heure de lumière changeante",
          "Година мінливого світла",
        ),
        body: t(
          "Sit by the same window at three different moments in the evening. Mix one colour for the sky and another for the shadows each time. Put the six swatches next to each other. The quietest pair often says the most about the day.",
          "Installez-vous trois fois près de la même fenêtre au crépuscule. Mélangez à chaque fois une couleur pour le ciel et une pour les ombres. Rapprochez ces six touches. Le duo le plus discret raconte parfois le mieux cette journée.",
          "Тричі за вечір підійдіть до того самого вікна. Щоразу змішайте одну барву для неба, другу для тіней. Викладіть шість мазків поруч. Найтихіша пара кольорів іноді найточніше передає настрій дня.",
        ),
      },
      {
        title: t(
          "What makes a portrait familiar?",
          "Ce détail qui rend un portrait familier",
          "Як упізнати улюбленця на портреті",
        ),
        body: t(
          "Look beyond a pet’s coat colour. Is one ear always folded? Does the head tilt at the sound of a key? A photo taken at eye level, with the animal resting at home, can capture the gesture behind the portrait.",
          "Au-delà de la couleur du pelage, observez une oreille pliée ou la tête qui penche au bruit des clés. Une photo prise chez vous, à hauteur du regard de votre compagnon, conserve ce geste familier.",
          "Вухо, яке завжди трохи загинається. Нахил голови, коли в замку повертається ключ. Знімайте улюбленця вдома, на рівні його очей. У такому кадрі легше помітити знайомий жест і передати його на полотні.",
        ),
      },
      {
        title: t(
          "Keeping a colour notebook",
          "Un carnet de couleurs",
          "Нотатник кольорів",
        ),
        body: t(
          "Save the last brushful of each mixture on a scrap of primed canvas. Write the pigments and the place that inspired them on the back. Revisit the samples in daylight before starting the next layer.",
          "Déposez le reste de chaque mélange sur une chute de toile préparée. Au dos, notez les pigments et le lieu qui les a inspirés. Observez-les à la lumière du jour avant la prochaine couche.",
          "Залишки кожного замісу перенесіть на клаптик ґрунтованого полотна. На звороті запишіть пігменти й місце, яке підказало ці кольори. Перед наступним шаром погляньте на зразки при денному світлі.",
        ),
      },
    ]);
    const films = list("film");
    if (!films.length)
      films.push({
        title: t(
          "Dusk on the lake",
          "Crépuscule sur le lac",
          "Сутінки на озері",
        ),
        body: t(
          "Illustrated time-lapse · from the first wash to the silhouettes of pines",
          "Accéléré illustré · des premiers aplats aux silhouettes des pins",
          "Демонстраційний таймлапс від перших мазків до силуетів сосен",
        ),
        media: "assets/studio/dusk.mp4",
      });
    const years = list("year").sort((a, b) => a.day.localeCompare(b.day));
    if (!years.length) {
      for (const [i, y] of [2023, 2024, 2025].entries())
        years.push({
          day: `${y}-01-01`,
          title: ["Blue Hour", "Afterglow", "Quiet Tide"][i],
          body: [
            t(
              "Soft edges dissolve the horizon into the sky.",
              "Le ciel et l’horizon se fondent à leur lisière.",
              "М’які краї розчиняють обрій у небі.",
            ),
            t(
              "Oil and cold wax add texture to the study of light.",
              "L’huile et la cire froide donnent du relief à la lumière.",
              "Олія й холодний віск додають рельєфу дослідженню світла.",
            ),
            t(
              "Acrylic and natural pigments bring movement to a quieter palette.",
              "Les pigments naturels et l’acrylique animent une palette apaisée.",
              "Акрил і природні пігменти додають руху стриманій палітрі.",
            ),
          ][i],
        });
    }
    $("#journal").innerHTML =
      `${head("01", nav.journal)}<div class="al-columns"><div class="al-films">${films.map((f) => `<figure><video ${f.media === "assets/studio/dusk.mp4" ? 'poster="assets/studio/dusk.webp"' : ""} controls playsinline preload="metadata" aria-label="${pick(f.title)}" src="${esc(f.media)}"></video><figcaption><h3>${pick(f.title)}</h3>${pick(f.body)}</figcaption></figure>`).join("")}</div><div class="al-notes">${posts.map((p, i) => `<details ${i === 0 ? "open" : ""}><summary><small>${p.day ? date(p.day) : "0" + (i + 1)}</small>${pick(p.title)}</summary>${p.media ? `<img loading="lazy" alt="" src="${esc(p.media)}">` : ""}<p>${pick(p.body)}</p></details>`).join("")}</div></div>
  <div class="al-timeline"><h3>${t("The studio through the years", "L’atelier au fil des ans", "Історія майстерні за роками")}</h3>
  ${!list("year").length ? `<small>${t("Example from the sample collection", "Exemple de la collection démo", "Приклад із демонстраційної колекції")}</small>` : ""}
  <div class="al-inline">${[...new Set(years.map((y) => y.day.slice(0, 4)))].map((y) => `<button type="button" data-year="${y}">${y}</button>`).join("")}</div><div aria-live="polite" id="year-story"></div></div>`;
    const tabs = [...document.querySelectorAll("#journal [data-year]")];
    tabs.forEach(
      (b) =>
        (b.onclick = () => {
          tabs.forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
          $("#year-story").innerHTML = years
            .filter((y) => y.day.startsWith(b.dataset.year))
            .map(
              (y) =>
                `<p><strong>${pick(y.title)}</strong> · ${pick(y.body)}</p>`,
            )
            .join("");
        }),
    );
    tabs[0].click();
    const events = list("event").sort((a, b) => a.day.localeCompare(b.day)),
      days = events.map((e) => e.day);
    $("#calendar").innerHTML =
      `${head("02", nav.calendar)}<div class="al-columns"><div class="al-cal"></div><div><div id="al-events" aria-live="polite"></div><button type="button" class="text-link" id="all-events">${t("Upcoming events", "Prochains événements", "Майбутні події")}</button></div></div>`;
    function show(d) {
      const selected = events.filter((e) => (d ? e.day === d : e.day >= today));
      $("#al-events").innerHTML =
        selected
          .map(
            (e) =>
              `<article><p class="eyebrow">${date(e.day)}</p><h3>${pick(e.title)}</h3><p>${pick(e.body)}</p>${e.media ? `<a class="text-link" href="${esc(e.media)}" target="_blank" rel="noopener">${t("Details", "Détails", "Деталі")} ↗</a>` : ""}</article>`,
          )
          .join("") ||
        `<p>${t("New exhibition dates will appear here.", "Les dates des prochaines expositions seront publiées ici.", "Тут з’являться дати наступних виставок.")}</p>`;
      $("#all-events").hidden = !d;
    }
    $("#all-events").onclick = () => {
      show();
      calendar($("#calendar .al-cal"), days, show);
    };
    $("#all-events").click();
    const reviews = data?.reviews || [];
    $("#reviews").innerHTML =
      `${head("03", nav.reviews)}<div class="al-homes">${reviews.map((r) => `<article>${A.images(r.photos)}<p aria-label="${r.rating}/5">${"★".repeat(r.rating)}${"☆".repeat(5 - r.rating)}</p><blockquote>${esc(r.body)}</blockquote><strong>${esc(r.author)}</strong></article>`).join("") || `<p>${t("No published collector photos yet. After a purchase, share your photo and review from your account.", "Aucune photo publiée pour le moment. Après un achat, partagez votre photo et votre avis depuis votre compte.", "Опублікованих фото поки немає. Після покупки ви можете додати відгук із фото у своєму кабінеті.")}</p>`}</div><a class="text-link" href="account.html#account-orders">${t("My purchases", "Mes achats", "Мої покупки")} ↗</a>`;
    const photos = reviews.flatMap((r) =>
      r.photos.map((id) => ({ src: A.photo(id), title: r.author })),
    );
    document.querySelectorAll("#reviews .al-photos a").forEach((a, i) => {
      a.onclick = (event) => {
        event.preventDefault();
        openViewer(photos, i);
      };
    });
    $("#care").innerHTML = `${head("04", nav.care)}<div class="al-care">${[
      [
        t("Choosing a wall", "Choisir un mur", "Вибір місця"),
        t(
          "Avoid direct sunlight, radiators, damp walls and sudden changes in humidity.",
          "Évitez le soleil direct, les radiateurs, les murs humides et les changements brusques d’humidité.",
          "Оберіть суху стіну подалі від прямого сонця, батарей і різких перепадів вологості.",
        ),
      ],
      [
        t("Dust & cleaning", "Poussière et nettoyage", "Пил і чищення"),
        t(
          "Dust the frame with a dry cloth. Keep water and cleaners away from the painted surface. Ask a conservator about stains or loose paint.",
          "Dépoussiérez le cadre à sec. Gardez eau et produits loin de la peinture. Pour les taches ou les écailles, consultez un restaurateur.",
          "Витирайте рамку сухою серветкою. Бережіть фарбу від води й засобів для чищення. Якщо є плями чи відшарування, зверніться до реставратора.",
        ),
      ],
      [
        t("Moving a work", "Déplacer une œuvre", "Перевезення"),
        t(
          "Hold the frame with both hands. Protect its corners and leave space between the wrapping and the painted surface.",
          "Tenez le cadre à deux mains. Protégez les coins et laissez un espace entre la peinture et l’emballage.",
          "Тримайте раму обома руками. Захистіть кути й залиште проміжок між пакуванням і фарбою.",
        ),
      ],
    ]
      .map(
        ([title, text], i) =>
          `<article><p class="eyebrow">0${i + 1}</p><h3>${title}</h3><p>${text}</p></article>`,
      )
      .join("")}</div>`;
  }
  journal();
  A.studio.then((r) => {
    if (r) {
      data = r;
      journal();
    }
  });
  document.addEventListener("change", (e) => {
    if (e.target.matches("#language,#footer-language")) journal();
  });
})();
