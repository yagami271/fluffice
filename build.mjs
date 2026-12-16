// Writes index.html (English) and fr/index.html. Run: node build.mjs
// strip/ is a copy of the app's own plushes (public/ on main), running in demo mode, with fewer plushes waving.
import fs from 'node:fs';

const REPO = 'https://github.com/yagami271/fluffice';
const SITE = 'https://yagami271.github.io/fluffice/';
const DMG = `${REPO}/releases/download/app-v0.2.0-preview/Fluffice_0.2.0_aarch64.dmg`;

const texts = {
  en: {
    path: '', root: '', other: ['fr/', 'fr', 'Français'],
    title: 'Fluffice: your Claude Code sessions wave when they need you',
    about: 'A little plush on the edge of your Dock for each Claude Code session. It types, it is done, or it needs you. Free and open source, for macOS.',
    h1: 'Your Claude Code sessions wave at you',
    lead: 'Fluffice puts a plush on the edge of your Dock for each session. It is typing, it is done, or it needs you: you can tell at a glance, without switching windows.',
    get: 'Download for macOS', fits: 'Apple silicon, 2.3 MB<br>Free, version 0.2.0 (preview)',
    scene: 'Live demo: plushes standing on the Dock, and a basket for the others', hint: 'These are the real ones. Click a plush, or the basket.',
    poses: 'Three poses to know',
    work: ['It types on its laptop', 'The session is working. It stays quiet and lets you get on with your day.', 'A plush types on a small laptop that shows its project'],
    done: ['It holds a green sign', 'The session is done. Go and see it whenever you like.', 'A plush holds a green sign that says its session is done'],
    ask: ['It waves at you', 'The session is waiting for your OK or your answer. This is the one that wants your attention.', 'A plush waves behind a yellow sign that asks for your OK'],
    click: 'One click, and you are in the right session',
    clicks: ['Click a plush, and its Terminal or iTerm tab comes to the front. If the session runs somewhere else, that app does: VS Code, PhpStorm or the Claude app.', 'At most five plushes stand out. The others wait in the basket: click it to see who is inside.', 'Everywhere else, your clicks go through to the window below.'],
    basket: 'The basket is open: five plushes stand above it with the name of their project',
    install: 'Install Fluffice',
    steps: ['Open the <strong>.dmg</strong> file and drag Fluffice into <strong>Applications</strong>.', 'Open Fluffice. macOS says it cannot check it: click <strong>Done</strong>.', 'In <strong>System Settings</strong>, go to <strong>Privacy &amp; Security</strong> and click <strong>Open Anyway</strong>.', 'Start a Claude Code session. Its plush shows up.'],
    once: 'You do steps 2 and 3 only once. They will go away with the version checked by Apple, which is on its way. Fluffice lives in the menu bar: quit it from there.',
    private: 'Nothing leaves your Mac',
    privacy: ['Fluffice makes no network request. It reads the state of your sessions, and the end of their history to find their title. Your messages are never shown or stored.', `The code is open, under the MIT license: <a href="${REPO}">read it on GitHub</a>.`],
    foot: 'An independent open source project, not affiliated with Anthropic.', issue: 'Report a problem',
  },
  fr: {
    path: 'fr/', root: '../', other: ['../?en', 'en', 'English'],
    title: 'Fluffice : tes sessions Claude Code te font signe',
    about: 'Une petite peluche au bord de ton Dock pour chaque session Claude Code. Elle travaille, elle a fini, ou elle a besoin de toi. Gratuit et open source, pour macOS.',
    h1: 'Tes sessions Claude Code te font signe',
    lead: 'Fluffice pose une peluche au bord de ton Dock pour chaque session. Elle travaille, elle a fini, ou elle a besoin de toi : tu le vois d’un coup d’œil, sans changer de fenêtre.',
    get: 'Télécharger pour macOS', fits: 'Puce Apple, 2,3 Mo<br>Gratuit, version 0.2.0 (avant-première)',
    scene: 'Démo en direct : des peluches debout sur le Dock, et un panier pour les autres', hint: 'Ce sont les vraies. Clique sur une peluche, ou sur le panier.',
    poses: 'Trois poses à connaître',
    work: ['Elle tape sur son ordi', 'La session travaille. Elle reste discrète et te laisse tranquille.', 'Une peluche tape sur un petit ordinateur qui affiche son projet'],
    done: ['Elle tient une pancarte verte', 'La session a fini. Va la voir quand tu veux.', 'Une peluche tient une pancarte verte : sa session a terminé'],
    ask: ['Elle te fait coucou', 'La session attend ton accord ou ta réponse. C’est elle qui a besoin de ton attention.', 'Une peluche fait coucou derrière une pancarte jaune qui demande ton accord'],
    click: 'Un clic, et tu es dans la bonne session',
    clicks: ['Clique sur une peluche : son onglet Terminal ou iTerm passe devant. Si la session tourne ailleurs, c’est cette app qui s’affiche : VS Code, PhpStorm ou l’app Claude.', 'Cinq peluches au plus restent dehors. Les autres attendent dans le panier : clique dessus pour voir qui est là.', 'Partout ailleurs, tes clics passent à la fenêtre en dessous.'],
    basket: 'Le panier est ouvert : cinq peluches se tiennent au-dessus, avec le nom de leur projet',
    install: 'Installer Fluffice',
    steps: ['Ouvre le fichier <strong>.dmg</strong> et glisse Fluffice dans <strong>Applications</strong>.', 'Ouvre Fluffice. macOS dit qu’il ne peut pas la vérifier : clique sur <strong>Terminé</strong>.', 'Dans <strong>Réglages Système</strong>, va dans <strong>Confidentialité et sécurité</strong> et clique sur <strong>Ouvrir quand même</strong>.', 'Lance une session Claude Code. Sa peluche arrive.'],
    once: 'Les étapes 2 et 3 ne se font qu’une fois. Elles disparaîtront avec la version vérifiée par Apple, qui arrive. Fluffice vit dans la barre des menus : c’est là qu’on la quitte.',
    private: 'Rien ne quitte ton Mac',
    privacy: ['Fluffice ne fait aucune requête réseau. Elle lit l’état de tes sessions, et la fin de leur historique pour trouver leur titre. Tes messages ne sont ni affichés ni enregistrés.', `Le code est ouvert, sous licence MIT : <a href="${REPO}">lis-le sur GitHub</a>.`],
    foot: 'Un projet open source indépendant, sans lien avec Anthropic.', issue: 'Signaler un problème',
  },
};

// The Dock: felt squares, in the plushes' own colors.
const ICONS = [
  ['#6cb4e8', 'M3 5h18v14H3z M12 13 3.5 6h17z'], ['#d8543f', 'M9 4v10.2A3.5 3.5 0 1 0 11 17V8h7V4z'], ['#8fa352', 'M4 4h16v12h-9l-5 4v-4H4z'],
  ['#7b4b94', 'M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5-5.9-3.2-5.9 3.2 1.2-6.5L2.5 9.4l6.6-.9z'], ['#f2896b', 'M4 12h4v8H4z M10 4h4v16h-4z M16 8h4v12h-4z'], ['#4a68c8', 'M4 5l7 7-7 7-2-2 5-5-5-5z M11 17h10v3H11z'],
  ['#8d5b44', 'M4 4h7v16H4z M13 4h7v16h-7z'], ['#a888e0', 'M8 5h8l1.5 3H21v12H3V8h3.500z'], ['#f29bb7', 'M12 20.500 3.500 12A5 5 0 0 1 12 6.300 5 5 0 0 1 20.500 12z'], ['#7d8f8c', 'M5 7h14l-1.300 14H6.300z M9 3h6v2h5v1.500H4V5h5z'],
];

const pose = (t, lang, key) => `
        <li>
          <figure><img src="${t.root}img/${key}-${lang}.webp" width="600" height="${HEIGHTS[key]}" alt="${t[key][2]}" loading="lazy"></figure>
          <div><h3>${t[key][0]}</h3><p>${t[key][1]}</p></div>
        </li>`;
const HEIGHTS = { work: 570, done: 440, ask: 650 };

const page = (lang, t) => `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t.title}</title>
<meta name="description" content="${t.about}">
<meta name="theme-color" content="#f7bf98">
<link rel="canonical" href="${SITE}${t.path}">
<link rel="alternate" hreflang="en" href="${SITE}">
<link rel="alternate" hreflang="fr" href="${SITE}fr/">
<link rel="icon" href="${t.root}img/icon.png">
<meta property="og:type" content="website">
<meta property="og:url" content="${SITE}${t.path}">
<meta property="og:title" content="${t.title}">
<meta property="og:description" content="${t.about}">
<meta property="og:image" content="${SITE}img/share-${lang}.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
${lang === 'en' ? '<script src="lang.js"></script>\n' : ''}<link rel="preload" href="${t.root}strip/vendor/font/bricolage-grotesque.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${t.root}style.css">
</head>
<body>
<header class="desk">
  <div class="row bar"><strong>Fluffice</strong><a href="${t.other[0]}" hreflang="${t.other[1]}" lang="${t.other[1]}">${t.other[2]}</a><a href="${REPO}">GitHub</a></div>
  <div class="row pitch">
    <h1>${t.h1}</h1>
    <p class="lead">${t.lead}</p>
    <div class="offer">
      <a class="sign" href="${DMG}"><b aria-hidden="true"><span>fluffice</span></b><em>${t.get}</em></a>
      <p class="fits">${t.fits}</p>
    </div>
  </div>
  <div class="row stage">
    <iframe src="${t.root}strip/strip.html?demo&amp;lang=${lang}" title="${t.scene}"></iframe>
    <div class="dock" aria-hidden="true">${ICONS.map(([c, d]) => `<i style="--c:${c}"><svg viewBox="0 0 24 24"><path d="${d}"/></svg></i>`).join('')}</div>
  </div>
  <svg class="hills" viewBox="0 0 1440 330" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <path fill="var(--hill-far)" d="M0 330V120q60-52 130-18 48-62 128-26 60-58 142-10 70-40 128 14 66-48 140-2 62-66 150-16 54-40 120-2 70-56 146 2 56-36 116 4 64-50 138-6 50-30 102 2 V330z"/>
    <path fill="var(--hill)" d="M0 330V214q70-44 140-6 58-50 136-8 66-38 130 6 74-52 156-4 60-34 124 2 72-48 150 0 62-40 132 2 70-46 146 0 58-34 118 2 66-40 128-4 46-22 80-4 V330z"/>
  </svg>
</header>
<p class="hint">${t.hint}</p>
<main class="row below">
  <section class="poses">
    <h2>${t.poses}</h2>
    <ul>${['work', 'done', 'ask'].map((k) => pose(t, lang, k)).join('')}
    </ul>
  </section>
  <section class="click">
    <div><h2>${t.click}</h2>${t.clicks.map((p) => `<p>${p}</p>`).join('')}</div>
    <figure><img src="${t.root}img/basket-${lang}.webp" width="880" height="410" alt="${t.basket}" loading="lazy"></figure>
  </section>
  <section class="install">
    <h2>${t.install}</h2>
    <ol>${t.steps.map((s) => `<li><span>${s}</span></li>`).join('')}</ol>
    <p class="once">${t.once}</p>
  </section>
  <section class="private">
    <h2>${t.private}</h2>
    <div>${t.privacy.map((p) => `<p>${p}</p>`).join('')}</div>
  </section>
</main>
<footer><div class="row"><span>${t.foot}</span><a href="${REPO}/issues">${t.issue}</a></div></footer>
</body>
</html>
`;

for (const [lang, t] of Object.entries(texts)) {
  if (t.path) fs.mkdirSync(new URL(t.path, import.meta.url), { recursive: true });
  fs.writeFileSync(new URL(`${t.path}index.html`, import.meta.url), page(lang, t));
}
