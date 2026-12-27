(() => {
  const A = Atelier,
    { $, t, cad, handle, api } = A,
    form = $("#commission-form");
  let data = null,
    day = "",
    files = [];
  function available() {
    const slots = data?.slots || [];
    $("#commission-login").innerHTML =
      data && !data.authenticated ? A.signIn() : "";
    $("#estimate-note").textContent = data
      ? ""
      : t("Sample calculation", "Exemple de calcul", "Приклад розрахунку");
    if (!slots.includes(day)) day = "";
    $("#slots-help").textContent = !data
      ? t(
          "Dates require a connection to the studio.",
          "Connectez-vous à l’atelier pour voir les dates.",
          "Для перегляду дат потрібне з’єднання зі студією.",
        )
      : !slots.length
        ? t(
            "No dates open. Contact the studio.",
            "Aucune date libre. Contactez l’atelier.",
            "Вільних дат поки немає. Напишіть у студію.",
          )
        : t(
            "Select a highlighted start date.",
            "Choisissez une date de début en surbrillance.",
            "Оберіть виділену дату початку роботи.",
          );
    function choose(d) {
      day = d;
      $("#slot-choice").textContent = day ? A.date(day) : "";
      form.querySelector("[type=submit]").disabled = !day;
    }
    A.calendar($("#commission-dates"), slots, choose, day);
    choose(day);
  }
  function price() {
    const f = form.elements,
      r = data?.rates || { base: 5000, area: 8, pet: 3500, deposit: 30 };
    f.photos.required = f.kind.value === "portrait";
    const n =
      r.base +
      Number(f.width.value) * Number(f.height.value) * r.area +
      (f.photos.required ? r.pet : 0);
    $("#estimate").textContent =
      f.width.validity.valid && f.height.validity.valid
        ? `${cad(n)} · ${t("Deposit", "Acompte", "Аванс")} ${r.deposit}% ≈ ${cad(Math.round((n * r.deposit) / 100))}`
        : "—";
  }
  function draw() {
    const state = Object.fromEntries(new FormData(form));
    $("#commission-intro").innerHTML =
      `<p>${t("Choose a size for an estimate. The artist confirms the price before you pay a deposit. Review sketches and chat in your account.", "Choisissez un format pour une estimation. L’artiste confirme le prix avant l’acompte. Validez les croquis et échangez dans votre compte.", "Виберіть розмір для розрахунку. Художник підтвердить ціну до передоплати. Переглядайте ескізи й обговорюйте деталі в кабінеті.")}</p>
  <a href="account.html#studio-panel" class="text-link">${t("My commissions", "Mes commandes personnalisées", "Мої індивідуальні замовлення")} ↗</a>
  <figure class="al-pet"><img loading="lazy" src="assets/artworks/sunset-trees.jpg" alt="${t("Two dogs on pink", "Deux chiens sur fond rose", "Двоє собак на рожевому тлі")}"><figcaption>${t("Pet portraits from your photographs", "Portraits animaliers d’après vos photos", "Портрети улюбленців за вашими фото")}</figcaption></figure>`;
    form.innerHTML = `<p id="commission-login"></p><label>${t("Subject", "Sujet", "Сюжет")}<select name="kind"><option value="painting">${t("Custom painting", "Œuvre sur mesure", "Індивідуальна картина")}</option><option value="portrait">${t("Pet portrait from a photo", "Portrait animalier sur photo", "Портрет улюбленця за фото")}</option></select></label>
   <div class="al-pair"><label>${t("Width", "Largeur", "Ширина")} (${t("cm", "cm", "см")})<input type="number" name="width" min="10" max="200" value="40" required></label>
   <label>${t("Height", "Hauteur", "Висота")} (${t("cm", "cm", "см")})<input type="number" name="height" min="10" max="200" value="50" required></label></div>
   <div class="al-estimate"><small>${t("Estimated price", "Estimation", "Орієнтовна вартість")}</small><output id="estimate"></output><small id="estimate-note"></small></div>
   <label>${t("Palette or style", "Palette ou style", "Кольори або стиль")}<input name="palette" maxlength="250"></label>
   <label>${t("Tell the artist about your idea", "Décrivez votre projet", "Опишіть задум художнику")}<textarea name="brief" minlength="3" maxlength="4000" required rows="3"></textarea></label>
   <label id="file-label">${t("Reference photos · up to 5 × 5 MB, required for portraits", "Photos de référence · 5 × 5 Mo maximum, obligatoires pour les portraits", "Фото для художника · до 5 файлів по 5 МБ, для портрета обов’язково")}<input name="photos" type="file" multiple accept="image/jpeg,image/png,image/webp"></label>
   <div class="al-photos" id="reference-preview"></div>
   <div><h3>${t("Studio availability", "Dates disponibles", "Вільні дати")}</h3><p id="slots-help"></p><div class="al-cal" id="commission-dates"></div></div><strong id="slot-choice"></strong>
   <button type="submit" class="button primary">${t("Request this date", "Demander cette date", "Подати заявку на цю дату")} ↗</button>
   <p role="status" id="commission-status"></p>`;
    for (const k of ["kind", "width", "height", "palette", "brief"])
      if (state[k] !== undefined) form.elements[k].value = state[k];
    if (files.length) {
      const dt = new DataTransfer();
      files.forEach((f) => dt.items.add(f));
      form.elements.photos.files = dt.files;
      preview();
    }
    available();
    price();
  }
  function preview() {
    const input = form.elements.photos;
    files = Array.from(input.files);
    input.setCustomValidity(
      files.length > 5 || files.some((f) => f.size > 5242880)
        ? A.error(new Error("upload_invalid"))
        : "",
    );
    $("#reference-preview").replaceChildren(
      ...files.slice(0, 5).map((f) => {
        const img = new Image();
        img.alt = f.name;
        img.src = URL.createObjectURL(f);
        img.onload = img.onerror = () => URL.revokeObjectURL(img.src);
        return img;
      }),
    );
  }
  form.addEventListener("input", price);
  form.addEventListener("change", (e) => {
    if (e.target.name === "photos") preview();
  });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const status = $("#commission-status");
    if (!day) return;
    await handle(
      status,
      async () => {
        const d = new FormData(form);
        d.set("day", day);
        if (!files.length) d.delete("photos");
        await api("/commissions", "POST", d);
        data.slots = data.slots.filter((x) => x !== day);
        form.reset();
        files = [];
        $("#reference-preview").replaceChildren();
        day = "";
        price();
        status.innerHTML = `<a class="text-link" href="account.html#studio-panel">${t("Request sent. Open your project", "Demande envoyée. Voir le projet", "Заявку надіслано. Відкрити замовлення")} ↗</a>`;
      },
      e.submitter,
    );
    available();
  };
  draw();
  A.studio.then((r) => {
    data = r;
    available();
    price();
  });
  document.addEventListener("change", (e) => {
    if (e.target.matches("#language,#footer-language")) draw();
  });
})();
