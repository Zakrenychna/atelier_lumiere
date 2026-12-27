const artworks=[
 {id:'quiet-tide',title:'Quiet Tide',price:285,width:40,height:50,style:'Abstract',colors:'Blue · ochre',status:'Demo sample',year:2025,size:'medium',img:'photo-1541961017774-22349e4a1262',desc:'A study in stillness and movement, with layered blue and earth tones.',technique:'Acrylic & mixed media',materials:'Canvas, acrylic, natural pigments'},
 {id:'soft-terrain',title:'Soft Terrain',price:340,width:50,height:60,style:'Landscape',colors:'Sage · cream',status:'Demo sample',year:2025,size:'medium',img:'photo-1577083552431-6e5fd01aa342',desc:'A dreamlike landscape built from soft edges, warm light, and memory.',technique:'Acrylic on canvas',materials:'Canvas, acrylic'},
 {id:'afterglow',title:'Afterglow',price:195,width:30,height:40,style:'Abstract',colors:'Rose · rust',status:'Demo sample',year:2024,size:'small',img:'photo-1579783902614-a3fb3927b6a5',desc:'A warm, intuitive composition inspired by the last light of day.',technique:'Oil & cold wax',materials:'Canvas panel, oil paint, cold wax'},
 {id:'wild-garden',title:'Wild Garden',price:420,width:60,height:80,style:'Botanical',colors:'Green · coral',status:'Demo sample',year:2025,size:'large',img:'photo-1578301978693-85fa9c0320b9',desc:'An imagined garden where colour is free to wander.',technique:'Acrylic & collage',materials:'Canvas, acrylic, paper'},
 {id:'blue-hour',title:'Blue Hour',price:260,width:40,height:50,style:'Landscape',colors:'Blue · cream',status:'Demo sample',year:2023,size:'medium',img:'photo-1577083288073-40892c0860a4',desc:'A quiet horizon held between day and night.',technique:'Acrylic on canvas',materials:'Canvas, acrylic'},
 {id:'small-sun',title:'Small Sun',price:145,width:25,height:30,style:'Abstract',colors:'Yellow · rose',status:'Demo sample',year:2024,size:'small',img:'photo-1549490349-8643362247b5',desc:'A little burst of warmth for a favourite corner.',technique:'Oil on panel',materials:'Wood panel, oil paint'},
 {id:'AL-001',title:'The Little Forest Rabbit',price:50,width:20,height:30,style:'Contemporary · Expressive Painting',colors:'Forest green · earth · rose',status:'Available',year:null,size:'small',img:null,url:'assets/artworks/little-forest-rabbit.jpg',desc:'A charming rabbit portrait surrounded by deep forest green. Warm earthy tones and expressive brushstrokes create a peaceful, natural atmosphere.',technique:'Mixed Media',materials:'Details not supplied',category:'Animal Art',catalogColors:['green','earthy','pink'],tags:['rabbit','nature','forest','animal','green','cozy'],availability:'available',titleI18n:{en:'The Little Forest Rabbit',fr:'Le petit lapin de la forêt',ua:'Маленький лісовий зайчик'},descriptionI18n:{en:'A charming rabbit portrait surrounded by deep forest green. Warm earthy tones and expressive brushstrokes create a peaceful, natural atmosphere.',fr:'Un charmant portrait de lapin sur un fond vert forêt profond. Les tons chauds et les coups de pinceau expressifs créent une atmosphère paisible et naturelle.',ua:'Чарівний портрет зайчика на тлі насиченого лісового зеленого кольору. Теплі природні відтінки та виразні мазки створюють затишну атмосферу.'}},
 {id:'AL-002',title:'Goldfish and Cat',price:55,width:20,height:30,style:'Animal Art',colors:'Lavender · orange · charcoal',status:'Details to confirm',year:null,size:'small',url:'assets/artworks/goldfish-and-cat.jpg',desc:'A bright goldfish in a glass bowl catches the attention of a curious cat.',technique:'Details to confirm',materials:'Details to confirm',catalogColors:['blue','bright'],tags:['cat','goldfish','animal','playful'],availability:'details-to-confirm'},
 {id:'AL-003',title:'Two Dogs on Pink',price:75,width:20,height:30,style:'Animal Art',colors:'Pink · cream · charcoal',status:'Details to confirm',year:null,size:'small',url:'assets/artworks/sunset-trees.jpg',desc:'Two expressive dog portraits set against a vivid pink ground.',technique:'Details to confirm',materials:'Details to confirm',catalogColors:['pink'],tags:['dogs','animal','portrait','pink'],availability:'details-to-confirm'},
 {id:'AL-004',title:'Sunset Trees',price:50,width:20,height:30,style:'Landscape',colors:'Violet · magenta · red · gold',status:'Details to confirm',year:null,size:'small',url:'assets/artworks/two-dogs-on-pink.jpg',desc:'Dark tree silhouettes stand against a vivid sunset sky.',technique:'Details to confirm',materials:'Details to confirm',catalogColors:['pink','bright'],tags:['sunset','trees','landscape','dramatic'],availability:'details-to-confirm'},
 {id:'AL-005',title:'Winter Night',price:40,width:20,height:30,style:'Landscape',colors:'Violet · lavender · midnight blue',status:'Details to confirm',year:null,size:'small',url:'assets/artworks/winter-night.jpg',desc:'A snowy evergreen glows beneath a deep violet night sky, with warm lights in the distance.',technique:'Details to confirm',materials:'Details to confirm',catalogColors:['blue','pink'],tags:['winter','snow','evergreen','night','landscape'],availability:'details-to-confirm'}
].map(x=>({...x,url:x.url||`https://images.unsplash.com/${x.img}?auto=format&fit=crop&w=900&q=85`,availability:x.availability||'demo',moods:{'quiet-tide':['peaceful','mysterious','dreamy','elegant'],'soft-terrain':['peaceful','inspired','dreamy','nostalgic','fresh'],'afterglow':['romantic','cozy','dreamy','nostalgic','dramatic'],'wild-garden':['happy','inspired','bold','fresh'],'blue-hour':['peaceful','mysterious','dreamy','dramatic'],'small-sun':['happy','cozy','bold','elegant']}[x.id]||x.tags||[],colors:x.catalogColors||{'quiet-tide':['blue','earthy','cream'],'soft-terrain':['green','sage','cream','earthy'],'afterglow':['pink','earthy','cream'],'wild-garden':['bright','green','pink'],'blue-hour':['blue','cream'],'small-sun':['bright','pink','cream']}[x.id]||[],roomTypes:{'quiet-tide':['bedroom','office'],'soft-terrain':['living','bedroom'],'afterglow':['bedroom','hallway'],'wild-garden':['living','kitchen'],'blue-hour':['office','bedroom'],'small-sun':['kitchen','hallway']}[x.id]||[],tags:x.tags||[x.style.toLowerCase(),String(x.colors).toLowerCase(),x.size]}));

const styleLabels={en:{'Animal Art':'Animal Art',Abstract:'Abstract',Landscape:'Landscape',Botanical:'Botanical'},fr:{'Animal Art':'Animaux','Contemporary · Expressive Painting':'Peinture expressive contemporaine',Abstract:'Abstrait',Landscape:'Paysage',Botanical:'Botanique'},ua:{'Animal Art':'Анімалістика','Contemporary · Expressive Painting':'Сучасний експресивний живопис',Abstract:'Абстракція',Landscape:'Пейзаж',Botanical:'Ботаніка'}};
const money=n=>n==null?(lang==='fr'?'Prix à confirmer':lang==='ua'?'Ціну уточнюємо':'Price to be confirmed'):Atelier.money(n);

function artworkText(a) {
  if (lang === 'en'||a.live) return {description: a.desc, technique: a.technique, materials: a.materials};
  const details = lang==='fr'?'À confirmer':'Уточнюється';
  const translations = {
    'AL-001': [
      [a.descriptionI18n.fr,'Techniques mixtes',details],
      [a.descriptionI18n.ua,'Змішана техніка',details]
    ],
    'AL-002': [
      ['Un chat curieux observe le mouvement du poisson rouge dans son bocal rond.',details,details],
      ['Допитливий кіт стежить за золотою рибкою, що кружляє у круглому акваріумі.',details,details]
    ],
    'AL-003': [
      ['Deux chiens aux regards expressifs se détachent sur un fond rose vif.',details,details],
      ['Два виразні портрети собак на яскраво-рожевому тлі.',details,details]
    ],
    'AL-004': [
      ['Des silhouettes sombres se découpent sur les couleurs ardentes du soleil couchant.',details,details],
      ['Темні силуети дерев на тлі яскравого заходу сонця.',details,details]
    ],
    'AL-005': [
      ['Un sapin enneigé sous un ciel nocturne aux reflets violets.',details,details],
      ['Засніжена ялина під нічним небом із фіолетовими відблисками.',details,details]
    ],
    'quiet-tide': [
      ['Une étude du calme et du mouvement, en couches de bleu et de tons terreux.', 'Acrylique et techniques mixtes', 'Toile, acrylique, pigments naturels'],
      ['Дослідження спокою й руху в нашаруваннях синіх і земляних відтінків.', 'Акрил, змішана техніка', 'Полотно, акрил, природні пігменти']
    ],
    'soft-terrain': [
      ['Un paysage de rêve aux contours doux, empreint de lumière et de souvenirs.', 'Acrylique sur toile', 'Toile, acrylique'],
      ['Мрійливий пейзаж, зітканий із м’яких контурів, теплого світла й спогадів.', 'Акрил на полотні', 'Полотно, акрил']
    ],
    afterglow: [
      ['Une composition chaleureuse et intuitive inspirée des derniers rayons du jour.', 'Huile et cire froide', 'Toile sur panneau, huile, cire froide'],
      ['Тепла, інтуїтивна композиція, натхненна останніми променями дня.', 'Олія та холодний віск', 'Полотно на панелі, олійні фарби, холодний віск']
    ],
    'wild-garden': [
      ['Un jardin imaginaire où la couleur se promène librement.', 'Acrylique et collage', 'Toile, acrylique, papier'],
      ['Уявний сад, де барви вільно мандрують.', 'Акрил і колаж', 'Полотно, акрил, папір']
    ],
    'blue-hour': [
      ['Un horizon paisible entre le jour et la nuit.', 'Acrylique sur toile', 'Toile, acrylique'],
      ['Тихий обрій на межі дня і ночі.', 'Акрил на полотні', 'Полотно, акрил']
    ],
    'small-sun': [
      ['Une touche de chaleur pour un coin préféré.', 'Huile sur panneau', 'Panneau de bois, peinture à l’huile'],
      ['Трохи сонячного тепла для улюбленого куточка.', 'Олія на дереві', 'Дерев’яна панель, олійні фарби']
    ]
  };
  const [description, technique, materials] = translations[a.id]?.[lang === 'fr' ? 0 : 1] ||
    [a.desc, a.technique, a.materials];
  return {description, technique, materials};
}

