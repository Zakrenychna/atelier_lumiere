# Atelier Lumière

Static, multilingual art gallery built with HTML, CSS, and vanilla JavaScript. No build step is required: open `index.html` locally or publish the project directory to any static host.

## Before publishing

- Replace the Unsplash demo images, sample artwork records, and sample prices in `js/catalog.js` with confirmed artwork content. Keep the matching page in `artworks/<id>.html` in sync, including its title, description, social preview and main image.
- Replace the clearly marked demonstration archive and studio release entries in `index.html` when real work is available.
- Set verified public contact details in `js/settings.js`. Empty settings keep the Instagram and business email placeholders in place.
- Connect a secure form service before collecting contact, custom order, gift card, newsletter, or release alert requests. The current forms validate in the browser and do not send or save submissions.

The discovery quiz scores against artwork metadata in the shared catalog. Wishlist, language, theme, quiz progress, and saved preferences use browser storage.

## Gallery

Open a painting with its title or details link. Selecting the thumbnail opens a quick view. The full-screen viewer uses the current results and sort order when launched from the catalog. Use the arrows or swipe to navigate and Esc to leave. The home slideshow starts paused when the visitor prefers reduced motion.

## Studio photos

1. Put the studio photographs in `assets/studio/`. Replace `studio.jpg`, `easel.jpg` and `painting.jpg`, or change the paths in `studioPhotos` in `js/settings.js`.
2. Edit each caption in English, French and Ukrainian, in that order. The first photo is the lead image.
3. Set `studioDemo` to `false` when all sample photographs have been replaced. An empty photo list hides the section.

The sample photographs are from [Quiet Studio](https://unsplash.com/photos/an-artists-studio-filled-with-paintings-and-supplies-rI0X8REhZis), [Anastassia Anufrieva](https://unsplash.com/photos/a-wooden-easel-with-a-painting-on-top-of-it-nWsBD-MmC38) and [Vitaly Gariev](https://unsplash.com/photos/an-artist-is-painting-in-a-well-lit-studio-uXxczPE3tzk) on Unsplash.
