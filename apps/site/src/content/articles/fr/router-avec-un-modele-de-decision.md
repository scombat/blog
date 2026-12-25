---
title: "Router avec un modèle de décision : de la prédiction à la politique"
description: "Router des requêtes entre LLM à partir d'un score de complexité :
  ce que la gateway fait d'une décision, le recalage des bornes, une première
  mesure de capacité et un relevé de dépense, avec S1D1 dans LiteLLM."
date: 2026-12-18
tags: [routage-modeles, inference, llm, classification, open-source]
dossier: s1d1-decider-avant-d-inferer
episode: 6
seoTitle: Router avec un modèle de décision
draft: false
---

S1D1 route mes propres requêtes entre plusieurs LLM à travers LiteLLM : j'appelle un seul nom de modèle et le routeur choisit lequel solliciter. Dans ce dernier article du dossier, nous verrons ce que j'ai dû régler pour y arriver et ce qu'il me reste à mesurer.

Entre un score de complexité et le choix d'un modèle, il a fallu regarder ce que la gateway faisait de chaque décision et recaler les bornes qui découpent le score en paliers. J'ai ensuite mesuré ce que des modèles de tailles différentes réussissent selon la complexité de la demande, puis relevé une semaine de mes dépenses. Le recalage fait passer l'accord avec les cas de test de LiteLLM de 27 à 44 sur 80 sans réentraîner le modèle. La première mesure de capacité confirme que la réussite baisse avec le palier. Elle reste trop étroite pour écrire une politique.

Cet article s'adresse à ceux qui exploitent une gateway LLM et veulent savoir ce qu'un routage par complexité change avant de l'activer pour tous.

## 1. Le trajet d'une requête

Le déploiement de référence de ce dossier place trois composants entre l'utilisateur et le modèle :

```mermaid
flowchart LR
  accTitle: Trajet d'une requête routée
  U[Requête] --> S[S1D1 : caractériser]
  S --> P[Politique : décider]
  P --> G[Gateway : exécuter]
  G --> M[Modèle retenu]
```

S1D1 prédit la complexité d'une demande, avec sa tâche et son besoin d'outils. L'intégration LiteLLM étudiée ici exploite surtout la complexité.

Suivons le prompt de l'incident de l'article 4. S1D1 lui donne une complexité de 0,516. Ce score est la prédiction, la seule opération qui appartient au modèle. Les deux suivantes appartiennent au déploiement : ses bornes rangent 0,516 dans le palier `COMPLEX` (la discrétisation), puis sa table associe à ce palier un modèle avec son effort de raisonnement (l'allocation). Chacune se modifie sans toucher aux autres.

L'allocation tient en quelques lignes de configuration :

```yaml
tiers: { SIMPLE: cheap, MEDIUM: medium, COMPLEX: strong, REASONING: reasoning }
```

L'utilisateur appelle un seul nom de modèle, celui du routeur. La gateway classe le message puis relaie la requête au modèle que la table désigne. Deux paliers peuvent partager un même modèle avec un effort de raisonnement différent : le catalogue déclare alors une entrée par couple.

`REASONING` est un nom de palier défini par LiteLLM. Pour S1D1, il correspond à la tranche la plus haute du score de complexité : nous avons vu dans l'article 2 l'abandon de la prédiction du raisonnement.

Cette table affirme que le modèle `medium` sait répondre aux demandes `MEDIUM` sans que rien ne le garantisse. Les sections 4 et 5 montrent comment je cherche à le vérifier.

### Pourquoi la politique reste hors du modèle

Dans l'article 2 nous avons vu que ma première grille définissait un palier par le modèle capable de répondre. Chaque évolution du catalogue aurait demandé d'annoter de nouveau le corpus puis de réentraîner. J'ai gardé cette leçon pour le routage : quand un fournisseur publie un modèle moins cher ou change ses tarifs, je veux revoir ma table sans toucher aux poids de S1D1.

### La complexité n'est pas la seule contrainte

Une demande triviale peut exiger un modèle capable pour des raisons étrangères à sa complexité :

- une fenêtre de contexte très longue ;
- une image ou un document à lire ;
- l'usage d'outils ;
- une sortie structurée ;
- une contrainte de confidentialité ou d'hébergement.

Ces contraintes forment un filtre d'éligibilité, appliqué avant tout calcul de coût. Un modèle incapable de traiter la requête n'est pas candidat, quel que soit son prix.

## 2. Ce que la gateway fait d'une décision

J'ai commencé par lire les journaux de dépense de LiteLLM pendant une session de l'agent de code OpenCode. Je voulais savoir ce que le classifieur recevait et à quelle fréquence il était appelé, puis ce que la gateway décidait quand il ne répondait pas. Une requête routée laisse dans ces journaux une entrée qui porte le palier retenu avec sa cause. Quand le classifieur est appelé, son appel a sa propre entrée.

Ces observations datent du 22 octobre 2026, sur LiteLLM 1.107 avec un classifieur de type `llm`. La gateway y était réglée en `classification_mode: user_turn`. Les comportements et les valeurs par défaut ont changé d'une version à l'autre.

### Que reçoit le classifieur ?

Une requête de 1 366 tokens dont 1 362 de system prompt a produit un appel de 36 tokens au classifieur : il ne reçoit que le dernier tour de l'utilisateur. Les deux décomptes viennent de deux entrées du journal, chacune comptée pour son propre appel. Je ne les ai pas rapprochés token par token. Dans ce déploiement, le contexte de la session est resté hors du score. C'est cohérent avec l'entraînement de S1D1, qui lit un message seul. Je ne l'ai pas vérifié sur d'autres configurations de LiteLLM.

### Quand LiteLLM réutilise une classification

Sept requêtes d'une même session ont produit un seul appel au classifieur. Les six suivantes portaient la décision de la première, avec la marque `conversation_continuing` dans le journal.

LiteLLM distingue trois mécanismes qui peuvent produire ce résultat :

| Mécanisme                        | Comportement                                                                    |
| -------------------------------- | ------------------------------------------------------------------------------- |
| Classification à chaque requête  | Un appel au classifieur par requête                                             |
| `classification_mode: user_turn` | Un appel par nouvelle demande de l'utilisateur, réutilisé sur les continuations |
| `session_affinity`               | Le modèle retenu est gardé pour la session, si le client envoie un `session_id` |

La marque du journal désigne des continuations. Avec le réglage `user_turn` de ce déploiement, un seul appel signifie que la gateway a vu une seule demande de l'utilisateur dans ces sept requêtes. Les six autres étaient des retours d'outils. Ce relevé ne montre pas une session qui garderait le palier de son premier message.

Le risque dépend du mécanisme. Avec `user_turn`, une nouvelle demande est classée de nouveau. Avec l'affinité de session, une conversation ouverte par « bonjour » garde un petit modèle quand la question difficile arrive.

Les agents de code compliquent ce tableau. Certains injectent des textes de service avec le rôle `user`, que la gateway prend pour de nouvelles demandes. Les notes de version de LiteLLM 1.111.0, du 25 novembre 2026, corrigent plusieurs comportements de ce type.

### Et si le classifieur ne répond pas ?

Quand tantive ne répond pas à temps, la gateway applique son repli : le modèle par défaut ou son heuristique à mots-clés. Dans l'incident de l'article 4, un prompt de 2 295 tokens a été classé `COMPLEX` par cette heuristique. La même image de tantive lancée en local lui donnait `MEDIUM`, avec un score de 0,516.

Le journal de routage indique qui a décidé. C'est la première chose que je regarde quand un routage me surprend.

### La mise à l'écart après un échec

Selon ses réglages, la gateway met un classifieur à l'écart après un échec. Dans le déploiement observé, un seul échec l'écartait cinq minutes. Pendant ce délai, toutes les requêtes passent par le repli. Un routage qui semble bloqué sur un modèle peut venir de là.

## 3. Caler les bornes des paliers

S1D1 rend un score entre 0,01 et 1. Les bornes qui découpent ce score en paliers appartiennent au déploiement. Les changer est une affaire de politique : aucun réentraînement n'est nécessaire.

### Une même prédiction, deux paliers

Le prompt de l'incident obtient 0,516. Sa place dépend des frontières :

| Jeu de bornes | Frontière `SIMPLE` / `MEDIUM` | Frontière `MEDIUM` / `COMPLEX` | Frontière `COMPLEX` / `REASONING` | Palier de 0,516 |
| ------------- | ----------------------------- | ------------------------------ | --------------------------------- | --------------- |
| D'origine     | 0,50                          | 0,60                           | 0,90                              | `MEDIUM`        |
| Recalées      | 0,30                          | 0,40                           | 0,75                              | `COMPLEX`       |

![Deux axes de score de 0 à 1 découpés en quatre paliers. Avec les bornes d'origine, le score 0,516 tombe dans MEDIUM. Avec les bornes recalées, il tombe dans COMPLEX.](./router-avec-un-modele-de-decision/bornes-paliers.svg "Bornes d'origine 0,50 / 0,60 / 0,90, bornes recalées 0,30 / 0,40 / 0,75")

### Les bornes d'origine envoyaient trop bas

Pour la première intégration dans LiteLLM, les bornes venaient d'une table de correspondance écrite à la main, celle que la documentation de tantive donnait en exemple. Je ne les avais pas mesurées. Quand je les ai confrontées aux 80 cas de test que LiteLLM publie pour son propre routeur, je n'ai retrouvé le palier attendu que 27 fois. Les 53 erreurs allaient toutes dans le même sens, vers un palier moins cher.

Le score de S1D1 se resserre vers le milieu de l'échelle, comme l'article 3 l'a montré. Les cas que LiteLLM attend en `MEDIUM` obtiennent un score médian de 0,30 : sous une première borne à 0,50, ils partaient tous en `SIMPLE`. Le défaut venait de ma lecture du score. Il fallait revoir les bornes avant d'envisager de toucher au modèle.

### Le recalage

Pour recaler, j'ai procédé en quatre étapes :

1. Trois juges locaux répondent à la question de palier de LiteLLM, avec l'instruction et les critères que la gateway envoie par défaut.
2. Ils annotent 90 prompts. La référence de chaque prompt est la médiane des trois votes.
3. Chaque prompt existe en quatre langues, soit 360 scores de S1D1 à découper.
4. Les bornes sont cherchées sur une grille de 0,01 selon trois critères, dont l'accord exact et le QWK.

Les bornes retenues sont un arrondi entre l'optimum de l'accord exact et celui du QWK.

### Le résultat sur les 80 cas

| Bornes    | Palier attendu | Palier trop bas | Palier trop haut | QWK   |
| --------- | -------------- | --------------- | ---------------- | ----- |
| D'origine | 27             | 53              | 0                | 0,288 |
| Recalées  | 44             | 32              | 4                | 0,608 |

L'accord passe de 33,75 % à 55 %, soit 21,25 points gagnés sans réentraînement. Les erreurs vers le bas reculent de 53 à 32. Elles restent huit fois plus nombreuses que les erreurs vers le haut : la sous-allocation demeure le premier risque de cette politique.

Ce résultat a quatre limites, que je préfère donner avec lui :

- **Les 80 cas décrivent un comportement attendu.** Ils disent quel palier LiteLLM attend. Ils ne prouvent pas que le modèle placé derrière ce palier répond correctement.
- **Les 90 prompts sont devenus un jeu de calibration.** Ils ont servi à choisir les bornes : ils ne peuvent plus en démontrer la performance.
- **Les 80 cas ont servi une fois avant le test.** Ils ont vérifié que les juges comprenaient la question de LiteLLM. Les bornes, elles, ne les ont jamais vus.
- **L'un des trois juges a étiqueté les données d'entraînement de S1D1.** Son accord avec le modèle est en partie acquis d'avance.

Cette correction se paie sur la facture. Sur le jeu de calibration, la part de `SIMPLE` passe de 75 % à 44 % : en réduisant les erreurs vers le bas, j'accepte d'envoyer plus de requêtes vers les paliers coûteux.

### Le palier du haut

`REASONING` reste rarement rendu. Sur le jeu de calibration, le score médian des prompts `REASONING` est de 0,46, sous celui des prompts `COMPLEX` à 0,60. Avec des médianes rangées dans cet ordre, je n'ai pas trouvé de borne qui isole ce palier. Le benchmark le disait déjà pour `expert`.

Deux réglages existent quand une question difficile mal servie coûte cher :

- placer le modèle le plus capable derrière les deux derniers paliers ;
- abaisser les dernières bornes, ce qui envoie plus de requêtes vers le haut.

Dans les deux cas, la répartition des décisions par palier se lit dans les métriques de tantive avant et après le changement.

## 4. Mesurer les capacités du catalogue

Jusqu'ici, tout le dossier cherchait à savoir si S1D1 caractérise correctement une demande. En recalant mes bornes, j'ai buté sur une question que le benchmark de l'article 3 laissait ouverte : le modèle que ma table place derrière un palier sait-il répondre aux demandes de ce palier ?

La réponse se lit sur les réponses des modèles. J'ai fait une première mesure le 18 décembre 2026 sur un catalogue réduit. Cette section dit d'abord ce que je cherche, puis ce que j'ai obtenu.

### Une courbe par modèle

Ce que je cherche est une courbe de capacité : pour chaque modèle du catalogue, la part de réponses acceptables selon la complexité de la demande. Un petit modèle tient sur les demandes simples puis décroche : c'est l'endroit de ce décrochage que ma politique a besoin de connaître.

Cette relation dépend du catalogue et change avec lui, ce qui m'a fait la tenir hors de S1D1.

### La tâche compte autant que la complexité

Les capacités d'un modèle ne sont pas uniformes d'une tâche à l'autre. Un petit modèle spécialisé dans le code peut dépasser un modèle généraliste plus cher sur une demande de programmation et rester loin derrière lui en traduction.

La capacité se décrit par une fonction du modèle $m$, de la complexité $c$ et de la tâche $t$ :

$$
Q(m, c, t) = P(\text{réponse acceptable} \mid m, c, t)
$$

S1D1 prédit déjà les deux entrées qui ne dépendent pas du catalogue : la complexité et la tâche.

### Le protocole

Le protocole complet part d'un corpus de prompts représentatifs des tâches du déploiement, annotés par palier. Chaque modèle du catalogue répond aux mêmes prompts. Une réponse est vérifiée par un test déterministe quand il en existe un, par plusieurs juges sinon. On relève la qualité avec les tokens, le coût, la latence, les échecs et les relances.

Les modèles et les bornes se choisissent sur un premier ensemble. La politique complète se mesure ensuite sur un ensemble indépendant, avec des intervalles de confiance et des comparaisons appariées.

### Deux expériences distinctes

La première utilise les labels de complexité de référence. Elle demande si la grille de complexité suit bien les capacités nécessaires.

La seconde utilise les prédictions de S1D1. Elle mesure ce que ses erreurs coûtent en qualité et en dépense.

Une politique construite sur des annotations parfaites peut donner de bons résultats puis se dégrader avec les prédictions imparfaites du classifieur. L'écart entre les deux expériences est la part du résultat qui revient à S1D1.

### Une première mesure

Pour cette première mesure, je suis parti de quatre tailles de Gemma 4 que je pouvais servir en local avec MLX, en 8 bits, réflexion désactivée. Rester dans une seule famille visait à faire de la taille la principale différence entre candidats. Le 12B y fait exception : son architecture et son moteur d'exécution diffèrent de ceux des trois autres.

Les quatre candidats répondent aux 90 prompts anglais du benchmark de l'article 3, déjà annotés par palier. Deux juges d'autres familles, Qwen3.8 27B et gpt-oss-20b, lisent chaque réponse : elle est acceptable si les deux l'acceptent. Sur 11 prompts à réponse fermée, une clé déterministe décide à leur place. Les parts sont données avec des intervalles de Wilson à 95 % et les écarts entre tailles voisines par bootstrap apparié.

La grille d'acceptation et les clés ont été écrites avant le passage complet. Gemma 4 31B est juge dans le benchmark de l'article 3. Il est écarté du jury ici : il noterait sa propre famille.

Première expérience, part de réponses acceptables par palier de référence :

| Palier (prompts) | e2b  | e4b  | 12B  | 31B   |
| ---------------- | ---- | ---- | ---- | ----- |
| `trivial` (17)   | 88 % | 88 % | 94 % | 100 % |
| `low` (29)       | 55 % | 55 % | 55 % | 79 %  |
| `medium` (29)    | 45 % | 62 % | 62 % | 66 %  |
| `high` (13)      | 8 %  | 8 %  | 23 % | 31 %  |

Le palier `expert` ne compte que 2 prompts anglais. Aucun candidat n'y obtient de réponse acceptable et il n'est pas interprété.

Seconde expérience, par palier prédit par S1D1 (variante full) :

| Palier (prompts) | e2b  | e4b  | 12B  | 31B   |
| ---------------- | ---- | ---- | ---- | ----- |
| `trivial` (13)   | 77 % | 85 % | 92 % | 100 % |
| `low` (40)       | 73 % | 70 % | 65 % | 83 %  |
| `medium` (21)    | 19 % | 43 % | 62 % | 62 %  |
| `high` (16)      | 13 % | 13 % | 13 % | 25 %  |

![Deux graphiques côte à côte pour quatre tailles de Gemma 4. À gauche, par palier de référence, la part de réponses acceptables baisse de trivial à high : de 88 à 8 % pour le e2b, de 100 à 31 % pour le 31B. À droite, par palier prédit par S1D1, la même baisse apparaît : de 77 à 13 % pour le e2b, de 100 à 25 % pour le 31B.](./router-avec-un-modele-de-decision/courbes-capacite.svg "Gemma 4 en MLX 8 bits, jury de deux modèles, barres verticales : intervalles de Wilson à 95 %")

![Quatre graphiques, un par taille de Gemma 4. Chacun trace la part de réponses acceptables par palier, selon le palier de référence puis selon le palier prédit par S1D1. Les deux courbes se confondent presque pour le 31B. Pour le e2b, elles s'écartent sur low (55 % contre 73 %) et sur medium (45 % contre 19 %).](./router-avec-un-modele-de-decision/reference-et-prediction.svg "Palier de référence en pointillé, palier prédit par S1D1 en trait plein")

### Que disent ces résultats ?

Le premier résultat qui m'intéresse est la baisse de la part de réponses acceptables à mesure que le palier monte. Elle apparaît pour les quatre candidats, avec les annotations de référence comme avec les prédictions de S1D1. La grille de complexité de ce dossier porte bien une information sur la capacité requise.

Sur les demandes que S1D1 classe `medium`, Gemma 4 e2b n'obtient que 19 % de réponses acceptées par le jury, contre 62 % pour le 12B et le 31B. C'est le palier où l'écart entre tailles est le plus large.

La seconde figure superpose les deux lectures pour chaque candidat. Les courbes se suivent de près pour le 31B et s'écartent davantage pour le e2b.

Sur l'ensemble des 90 prompts, seul le passage de 12B à 31B dépasse le bruit : 11 points d'écart, avec un intervalle de 4 à 19 points. Le résultat le plus gênant pour une politique est celui du palier `high`, où aucun candidat n'atteint une réponse acceptable sur trois. Avec ce seul catalogue, monter d'une taille à chaque palier ne suffirait pas.

### Peut-on en tirer une politique ?

Pas encore. Je n'ai fixé aucun seuil de qualité et 90 prompts ne départagent pas deux tailles voisines sur un palier.

Les effectifs sont le premier frein : 13 prompts en `high`, 29 au plus par palier. À cette échelle, deux écarts entre tailles voisines seulement excluent zéro.

Le jury est le second. Les deux juges divergent sur 14 à 20 réponses par candidat, au point que compter un désaccord comme acceptable relève les parts de 10 à 35 points. Ils sont plus petits que le candidat 31B et ont accepté 4 fois une valeur que la clé rejetait : leur verdict est le moins fiable là où la tâche est la plus dure.

Gemma 4 a par ailleurs étiqueté les données d'entraînement de S1D1 et figure parmi les juges du palier de référence. Aucune des deux lectures n'est indépendante de cette famille. La mesure se limite enfin à un seul tour, en anglais, sans outils : les demandes agentiques n'y sont pas.

Une échelle Gemma locale montre la forme des courbes et la méthode. Le catalogue d'un déploiement reste à mesurer de la même façon, avec ses propres prompts.

## 5. Construire une politique de routage

Avec ces courbes, la politique devient un calcul. Parmi les modèles éligibles, elle retient le moins cher qui satisfait l'exigence de qualité :

$$
m^*(c, t) = \underset{m \in \mathcal{M}_{\text{éligibles}}}{\operatorname{argmin}}\; C(m, c, t)
\quad \text{sous la contrainte} \quad Q(m, c, t) \geq Q_{\min}
$$

$C$ est le coût d'une réponse et $Q_{\min}$ le seuil de qualité choisi par le déploiement. L'ensemble des modèles éligibles sort du filtre de la section 1.

Les chiffres de la section 4 donnent un exemple, à lire pour sa mécanique. Sur le palier `medium` prédit, le 12B et le 31B obtiennent tous deux 62 % de réponses acceptables. Leur temps de réponse médian sur ma machine, tous paliers confondus, est de 23 s pour le premier et de 50 s pour le second. Avec un seuil à 60 %, le calcul retiendrait le 12B. Avec un seuil à 80 %, aucun des quatre candidats ne passerait : ce palier devrait être servi par un modèle extérieur à ce catalogue.

Je traite ainsi le routage comme une allocation de ressources sous contraintes, dont la classification est la première étape.

La table de la section 1 est le cas particulier de ce calcul où la tâche est ignorée et où les quatre modèles sont posés à la main. Je n'ai pas implémenté de politique à deux dimensions dans LiteLLM. Cette formulation généralise l'architecture. Elle reste à implémenter.

La première mesure de la section 4 ne permet pas encore ce calcul. Ses intervalles sont trop larges pour départager deux modèles voisins sur un palier et son catalogue n'est pas celui d'un déploiement.

Une bonne politique se construit sur ses propres tests. Chaque déploiement gagne à mesurer son catalogue sur ses prompts, puis à ouvrir le routeur à ses équipes en leur demandant leurs retours. Une réponse jugée insuffisante est un signal à instruire : le modèle peut être trop petit pour le palier, mais le prompt, le contexte ou la spécialisation du modèle peuvent aussi être en cause. La section 6 décrit ce déploiement par étapes.

Le reste appartient au déploiement. Le seuil $Q_{\min}$ traduit le niveau de qualité que le métier exige. Le catalogue et l'éligibilité fixent ce qui peut être appelé : les modèles disponibles avec leurs prix et les contraintes techniques ou de confidentialité.

## 6. Déployer sans prendre de risque inutile

J'ai mené cette démarche sur deux instances. Sur l'instance LiteLLM de développement, nos plus gros consommateurs se sont portés volontaires comme bêta-testeurs.

Leurs retours ont changé presque tous les réglages. La stratégie de classification est passée en `user_turn`. Les bornes des paliers ont bougé, tout comme les modèles placés derrière eux. La latence nous a fait séparer les workers et passer le conteneur à 2 vCPU. Certains harness envoyaient plusieurs fois la même demande : un cache évite depuis de la reclasser. La variante small suffisait dans 99 % des cas, ce qui nous a fait quitter la full.

Tous les utilisateurs de cet essai ont trouvé le routage utile. Nous sommes passés en production en agrandissant l'instance qui sert S1D1. Le routeur y est un modèle parmi les autres du catalogue, ouvert aux équipes petit à petit : chacun peut encore appeler un modèle directement quand celui du routeur ne répond pas à son besoin.

Une étape peut précéder cet essai : le shadow routing. La décision est calculée sur le trafic réel sans être appliquée. Elle donne la répartition par palier du déploiement, celle qu'aucun corpus public ne fournit, avec une estimation de ce que la politique aurait changé. La politique se recalcule ensuite quand le catalogue ou les usages changent.

Le repli se choisit avant l'incident. L'article 4 a montré ce qui arrive quand le classifieur est délesté : la gateway décide seule. Un repli vers le modèle le plus capable protège la qualité et coûte plus cher. Un repli vers le modèle par défaut fait l'inverse.

## 7. Ce que le routage change réellement

### Une estimation avant d'activer

Avant de mesurer quoi que ce soit, j'avais posé un calcul de borne dans la fiche du modèle :

$$
\text{économie maximale} = p_{\text{routable}} \times \left(1 - \frac{C_{\text{petit}}}{C_{\text{grand}}}\right)
$$

La part routable est celle des demandes qu'un petit modèle peut prétendre servir. Dans la partie du corpus d'entraînement échantillonnée naturellement, 69 % des prompts sont `trivial` ou `low`. Avec un petit modèle au coût marginal proche de zéro, l'économie est bornée par cette part : environ 69 % de la dépense si toutes les requêtes coûtaient le même prix.

La borne monte quand le grand modèle raisonne longuement sur des demandes faciles : elles coûtent alors autant que les difficiles.

Cette borne est un plafond. Elle suppose que le petit modèle répond bien à ces demandes, ce qui n'est pas mesuré. Elle ignore les requêtes que le routeur place mal et le trafic réel du déploiement, qui n'a pas la composition d'un corpus public. Une répartition des requêtes n'est pas non plus une répartition des tokens. Le calcul sert à décider si l'essai vaut la peine.

### Un premier relevé

S1D1 route mes requêtes à travers la gateway. J'ai repris une semaine de journaux LiteLLM de décembre 2026 pour voir comment le routeur les avait réparties et ce que cela représentait en dépense.

Cette semaine-là mêlait un peu tous mes usages : des tâches agentiques, du code avec ses revues par mon outil limier, de la rédaction de PR et de messages de commit. S'y ajoutaient de la recherche dans la documentation ou sur le web et de la réflexion d'architecture et de cybersécurité.

Sur cette période, 76 % des requêtes sont parties vers des modèles moins chers que le plus capable. La dépense est jusqu'à 66 % inférieure à l'estimation du même trafic envoyé en entier à ce dernier.

| Indicateur                                                 | Valeur                                                      |
| ---------------------------------------------------------- | ----------------------------------------------------------- |
| Périmètre                                                  | Une personne, une semaine de décembre 2026                  |
| Requêtes routées                                           | 232                                                         |
| Tokens                                                     | 17,37 millions                                              |
| Catalogue                                                  | Trois modèles, du moins cher au plus capable                |
| Requêtes servies par le modèle le moins cher               | 58 %                                                        |
| Requêtes servies par le modèle intermédiaire               | 18 %                                                        |
| Requêtes servies par le modèle le plus capable             | 24 %                                                        |
| Tokens servis par un modèle moins cher que le plus capable | 80 %                                                        |
| Part du modèle le plus capable dans la dépense             | 60 %, pour 20 % des tokens                                  |
| Écart de dépense avec le scénario de référence             | Entre 40 % et 66 %                                          |
| Qualité des réponses                                       | Non mesurée ; aucune réponse insuffisante relevée à l'usage |
| Relances et replis                                         | Non comptés                                                 |

![Trois barres empilées. Les modèles moins chers servent 76 % des requêtes et 80 % des tokens pour 40 % de la dépense. Le modèle le plus capable sert 24 % des requêtes et 20 % des tokens pour 60 % de la dépense.](./router-avec-un-modele-de-decision/repartition-consommation.svg "Relevé d'une personne sur une semaine, parts lues dans les journaux de la gateway")

La fourchette vient de deux scénarios de référence. Le premier applique à tous les tokens le tarif moyen constaté sur le modèle le plus capable. Ses 20 % de tokens pèsent 60 % de la dépense : au même tarif, l'ensemble coûterait trois fois la dépense observée, soit un écart de 66 %.

Le second suppose que le modèle le plus capable coûte trois fois le moins cher à tokens égaux. Il garde sa dépense telle quelle et facture les autres tokens à ce tarif : l'écart tombe à 40 %. La différence entre les deux scénarios vient de la composition du trafic. Celui du petit modèle contient sans doute plus de tokens lus en cache, facturés une fraction du prix.

Le palier de chaque requête est déduit du modèle servi. Un repli ou une escalade par taille de contexte ont pu déplacer quelques requêtes.

Le scénario de référence est contrefactuel. Envoyé en entier au modèle le plus capable, ce trafic aurait pu produire un autre nombre de tokens, un autre taux de cache ou moins de relances. L'écart de 66 % compare une dépense à une estimation : la qualité des deux scénarios n'a pas été comparée.

Ces requêtes sont les miennes. Sur la semaine, je n'ai relevé aucune réponse insuffisante ni aucune demande à reformuler. C'est le constat d'un seul utilisateur, sans grille d'évaluation ni comparaison avec le modèle le plus capable.

### Ce qui est mesuré et ce qui ne l'est pas

| Affirmation                                                              | État                    |
| ------------------------------------------------------------------------ | ----------------------- |
| Le recalage des bornes améliore l'accord sur 80 cas                      | Mesuré                  |
| La gateway réutilise une décision sur les continuations                  | Observé sur une session |
| Le routage déplace 76 % des requêtes                                     | Relevé préliminaire     |
| La réussite d'une échelle de modèles locaux baisse avec le palier prédit | Mesuré sur 90 prompts   |
| Les modèles du catalogue déployé suffisent pour leur palier              | Non mesuré              |
| La qualité est conservée après routage                                   | Non mesuré              |

Je n'ai pas encore mesuré la latence. Le classifieur ajoute quelques millisecondes et le temps de réponse dépend ensuite du modèle retenu, de son fournisseur et de son infrastructure.

Les prompts dont la difficulté est dans le texte collé restent un point faible. Sur le prompt de l'incident, une relecture de rapport, S1D1 jugeait une analyse ordinaire là où la tâche demandait davantage.

## Décider avant d'inférer

Quand j'ai commencé à travailler sur S1D1, je cherchais avant tout à mieux employer les LLM. Pourquoi solliciter à chaque fois un modèle très capable pour des demandes qui ne mobilisent qu'une petite partie de ses capacités ?

En creusant cette question, je me suis retrouvé devant un problème bien plus intéressant : comment caractériser une demande sans y répondre ?

J'ai passé beaucoup plus de temps à définir ce que le modèle devait apprendre qu'à l'entraîner : la grille du juge a connu huit versions. J'ai abandonné la prédiction du raisonnement et revu mes critères d'évaluation. Un incident en production puis des bornes à recaler m'ont montré des problèmes que je n'avais pas anticipés. Le routage par complexité, qui paraît simple sur le papier, soulève des questions qui relèvent autant du machine learning que de l'architecture logicielle.

S1D1 est en production et route mes requêtes quotidiennes. Le premier relevé de dépense est encourageant. Il me reste à mesurer la qualité des réponses après routage et les capacités des modèles de mon catalogue.

C'est la suite qui m'intéresse le plus. Jusqu'ici, j'ai principalement exploité la prédiction de complexité. S1D1 caractérise aussi la tâche d'une demande et son besoin d'outils. Pourquoi se limiter au choix d'un LLM généraliste plus ou moins capable, quand on peut orienter une demande vers un modèle spécialisé, un agent, un workflow déterministe ou un programme sans LLM ?

C'est dans cette direction que j'aimerais poursuivre. Je ne sais pas encore jusqu'où un petit modèle discriminatif peut accompagner les décisions d'un système agentique, notamment quand elles dépendent d'un état qui évolue pendant l'exécution. S1D1 lit un message seul : mes prochaines expérimentations devront aborder cette question.

L'économie de tokens qui motivait une partie de ce projet n'est peut-être que le premier bénéfice de cette architecture. Ce qui m'intéresse maintenant est d'adapter la manière dont un système traite une demande à la nature de cette demande.
