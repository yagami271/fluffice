# Fluffice

**Un bureau de peluches sur ton deuxième écran, qui montre quelle session Claude Code a besoin de toi.**

[![Fluffice en 30 secondes](docs/demo.webp)](https://cdn.jsdelivr.net/gh/yagami271/fluffice@main/docs/demo.mp4)

[Voir avec le son](https://cdn.jsdelivr.net/gh/yagami271/fluffice@main/docs/demo.mp4) · [Read in English](README.md)

Avec plusieurs sessions Claude Code en même temps, on ne sait plus laquelle a fini et laquelle est bloquée. Fluffice fait de chaque session un petit collègue. Ceux qui travaillent restent tranquilles à leur bureau. Ceux qui ont besoin de toi viennent devant, avec une pancarte.

## Deux façons de l'utiliser

- **Dans un onglet du navigateur** : tout le bureau, sur un écran libre. C'est la vidéo ci-dessus.
- **En app** : quelques peluches se tiennent au bord de ton écran, au-dessus du Dock ou de la barre des tâches, et les autres attendent dans un panier.

![L'app : une peluche tient sa pancarte au-dessus du Dock, trois autres dépassent du panier](docs/strip.png)

## Installer

### Dans un onglet du navigateur

Il te faut [Claude Code](https://code.claude.com) et Node.js 20 ou plus récent.

**Essayer une fois**

```bash
npx github:yagami271/fluffice
```

**Le garder, comme plugin Claude Code**

```bash
claude plugin marketplace add yagami271/fluffice && claude plugin install fluffice@fluffice
```

Le bureau démarre alors avec ta prochaine session Claude Code, et s'ouvre dans ton navigateur la première fois. Ensuite, tape `/fluffice:open` pour le voir et `/fluffice:stop` pour le fermer. Pour mettre à jour : `claude plugin update fluffice@fluffice`.

Il n'y a rien à configurer. Mets la page sur un écran libre, en plein écran.

### En app

Elle n'a besoin de rien d'autre : ni Node.js, ni plugin.

- **macOS** (puce Apple) : [télécharge-la depuis sa page](https://yagami271.github.io/fluffice/fr/), ouvre le `.dmg`, glisse Fluffice dans Applications, puis ouvre-la. L'app est signée et vérifiée par Apple : la première fois, macOS te demande seulement de confirmer.
- **Windows** (avant-première, pas encore signée) : lance l'installeur de la [version d'avant-première](https://github.com/yagami271/fluffice/releases/tag/app-v0.2.0-preview). Si SmartScreen l'arrête, clique sur *Informations complémentaires*, puis *Exécuter quand même*.

Fluffice vit ensuite dans la barre des menus, ou dans la zone de notification sous Windows. C'est là qu'on la quitte.

Elle joue les deux mêmes alertes que le bureau : trois notes montantes quand une session a fini, un toc-toc à la porte quand une autre a besoin de toi. Pour les couper, décoche *Son* dans son menu.

- Au plus cinq peluches restent dehors : celles qui ont besoin de toi, puis celles qui ont fini, puis celles qui travaillent. Les autres attendent dans le panier, et son étiquette compte celles que tu ne vois pas.
- Une peluche qui a besoin de toi fait coucou. Celle qui a fini tient une pancarte. Celle qui travaille tape sur un ordi portable qui affiche son projet.
- **Clique sur une peluche pour aller à sa session.** Son onglet de Terminal ou d'iTerm passe devant, sinon l'app où elle tourne (PhpStorm, VS Code, l'app Claude). La peluche attend ensuite dans le panier que sa session ait du nouveau. Le premier clic demande l'autorisation de contrôler Terminal ou iTerm.
- Clique sur le panier pour voir qui est dedans, avec leurs noms, puis sur l'une d'elles pour aller à sa session.
- Partout ailleurs, tes clics passent à la fenêtre en dessous.

Aller à une session ne marche que sur macOS pour l'instant, et la version Windows n'a pas encore été essayée sur un vrai PC.

## Ce que tu vois

| Session | Dans le bureau |
| --- | --- |
| Au travail | À sa place, lampe allumée, presque immobile |
| Terminée | Vient sur le tapis avec une pancarte verte |
| Attend ton accord, ou te pose une question | Vient encore plus près avec une pancarte jaune, et fait signe |
| Vue, il y a moins de 2 heures | De retour à sa place, lampe éteinte |
| Inactive depuis plus longtemps | Dort sur l'étagère |

- **La couleur et le motif désignent le projet, l'accessoire désigne la session.** Une session garde son apparence toute sa vie, et celles d'un même projet s'assoient côte à côte.
- **Les noms viennent de Claude Code.** Fluffice reprend le titre que Claude Code donne déjà à chaque session, ou le tien si tu l'as renommée.
- **Seul ce qui t'attend bouge.** Les sessions au travail restent calmes exprès, pour que ton œil aille au bon endroit.
- **Survoler pour lire, cliquer pour répondre.** La bulle montre ce que la session a dit en dernier : le résumé que l'app desktop écrit après chaque tour, et le début de la réponse. Un clic ouvre sa carte : *Répondre dans Claude* ouvre la session dans l'app desktop, et *Vu, au repos* envoie une session terminée se reposer.
- **Répondre suffit.** Dès qu'une session reprend le travail, son personnage aussi.
- **La pièce suit ta journée**, de la lumière du matin aux lampes du soir.

### Avec beaucoup de sessions

La scène garde la même taille à 9 ou à 200 sessions. Cinq personnages au plus se tiennent devant, les demandes d'abord, et le suivant avance quand tu en traites un. Au-delà de neuf sessions au travail, les bureaux sont partagés par projet. Les plus anciens dormeurs vont dans le coffre à peluches.

### Le son

Dans le navigateur, le son est coupé tant que tu n'as pas cliqué sur *Son coupé*, car les navigateurs exigent un clic. Chaque projet a sa note : tu apprends à le reconnaître sans regarder. Deux sons seulement sont des alertes : trois notes qui montent quand une session a fini, et quelqu'un qui frappe à la porte quand elle a besoin de toi. Tous les sons sont fabriqués dans la page, sans fichier audio. Le volume baisse de moitié entre 22 h et 8 h.

## Vie privée

- Fluffice tourne sur ta machine et n'écoute que `127.0.0.1`. Il n'envoie rien, et la page ne charge rien depuis Internet.
- Il lit les fichiers de session dans `~/.claude/sessions`, les fichiers que l'app desktop garde pour chaque session, et la fin de chaque transcription pour trouver le titre et la dernière réponse de Claude. Ce que tu as écrit n'est jamais lu, et rien n'est enregistré. Avec `FLUFFICE_NO_SUMMARY=1`, aucun mot de tes sessions n'apparaît dans la page.
- Les sites que tu visites ne peuvent pas le lire. Les autres comptes du même ordinateur peuvent voir tes noms de projets et titres de sessions : évite-le sur une machine partagée.
- Il retient les apparences, les places et ce que tu as vu dans `~/.fluffice/memory.json`.
- L'app fonctionne de la même façon. Elle ne fait aucune requête réseau, et retient ses propres choix dans `~/.fluffice/strip.json`.

## Options

| Commande | |
| --- | --- |
| `fluffice --no-open` | Démarrer sans ouvrir le navigateur |
| `fluffice --background` | Démarrer en arrière-plan, s'il ne tourne pas déjà |
| `fluffice --stop` | Arrêter le bureau lancé en arrière-plan |
| `PORT=4800 fluffice` | Utiliser un autre port |

Avec `npx`, écris `npx github:yagami271/fluffice --no-open`.

Dans la barre d'adresse, `?demo=1` montre des sessions d'exemple, `?lang=en` ou `?lang=fr` choisit la langue, et `?hour=22` règle l'heure.

## Bon à savoir

- Les fichiers de session sont internes à Claude Code et non documentés. Une mise à jour peut les changer, et Fluffice devra alors suivre.
- Il couvre les sessions du terminal et de l'app desktop de cette machine, pas les sessions cloud. L'app desktop arrête une session peu après son tour : Fluffice lit alors les fichiers de l'app, et la session reste dans le bureau jusqu'à ce que tu l'archives, ou pendant 7 jours.
- On ne peut pas répondre à une session du terminal depuis la page : réponds-lui dans son terminal.
- Il est développé et utilisé sur macOS, et utilisé aussi sous Windows. Linux devrait marcher, mais n'a pas été testé.

## Contribuer

Il n'y a ni étape de construction ni dépendance à installer.

```bash
git clone https://github.com/yagami271/fluffice.git
cd fluffice
npm run dev
npm test
```

| Fichier | Rôle |
| --- | --- |
| `server.mjs` | Lit les sessions et les envoie à la page |
| `public/js/assign.js` | Qui ressemble à quoi et se tient où |
| `public/js/main.js` | Mise en scène, texte et interaction |
| `public/js/room.js`, `creature.js` | La pièce et ses habitants |
| `public/js/sound.js` | Les sons |
| `public/js/i18n.js` | Anglais et français. Les autres langues sont bienvenues |
| `public/js/strip.js` | La bande de l'app : la rangée de peluches et le panier |
| `app/src-tauri/` | L'app, en Rust avec [Tauri](https://tauri.app) : lit les sessions, place la bande, ouvre une session. `cargo test` lance ses tests |

## Licence

[MIT](LICENSE). Le projet embarque [three.js](https://threejs.org) (MIT) et [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) (SIL Open Font License).

Fluffice est un projet indépendant, sans lien avec Anthropic.
