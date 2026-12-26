window.ATELIER_SETTINGS = {
  instagramUrl: '',
  businessEmail: '',
  // Use a same-origin /api deployment or configure the separate API origin.
  apiBaseUrl: '/api',
  // Keep these empty until secure server routes are deployed.
  secretCollectionEndpoint: '',
  collectorMembershipEndpoint: '',
  // Replace the sample files in assets/studio, then set studioDemo to false.
  // Captions are ordered English, French, Ukrainian.
  studioDemo: true,
  studioPhotos: [
    {src: 'assets/studio/studio.jpg', caption: ['The workroom', 'L’espace de travail', 'Робочий простір']},
    {src: 'assets/studio/easel.jpg', caption: ['At the easel', 'Au chevalet', 'Біля мольберта']},
    {src: 'assets/studio/painting.jpg', caption: ['A painting in progress', 'Une œuvre en cours', 'Процес створення картини']}
  ]
};
