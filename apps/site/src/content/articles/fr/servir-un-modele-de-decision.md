---
title: Servir un modèle de décision sous contrainte de latence
description: "Servir un petit modèle sur le chemin d'une requête : coût d'une
  passe, contrôle d'admission, prompts longs, quantification int8 et
  dimensionnement, appliqués à s1d1-tantive."
date: 2026-12-18
tags: [routage-modeles, inference, llm, classification, open-source]
dossier: s1d1-decider-avant-d-inferer
episode: 4
seoTitle: Servir un modèle sous contrainte de latence
draft: false
---

Un modèle de décision ajoute une inférence sur le chemin de chaque requête. Cet article montre comment servir S1D1 dans un délai fixé avec [s1d1-tantive](https://github.com/scombat/s1d1-tantive), le serveur qui le porte en production.

Sa règle de conception tient en une phrase : une décision qui arrive après son délai ne vaut plus rien. Le service mesure ce que lui coûte une passe du modèle sur la machine où il tourne. Il prédit ensuite l'attente de chaque requête et refuse tout de suite celles qu'il ne servira pas à temps. La gateway qui l'appelle bascule alors sur son secours.

Un incident sert de fil à l'épisode : un conteneur trop petit qui a mis le routage hors service sans qu'aucune alerte se déclenche. La méthode qui en sort vaut pour tout petit modèle placé devant une requête, un classifieur comme un guardrail.

## 1. Ce que coûte une décision

Les images de tantive servent S1D1 en ONNX int8 avec ONNX Runtime, sur CPU. Ce format tourne aussi bien dans le conteneur d'un cloud que sur le Mac d'un homelab. Le modèle existe aussi en PyTorch et en MLX pour d'autres usages.

### Une passe à la fois, sur tous les cœurs

Deux niveaux de threads cohabitent dans le service. Un thread de travail unique ordonne les passes : une seule s'exécute à un instant donné. À l'intérieur de cette passe, ONNX Runtime répartit le calcul des opérateurs sur un pool de threads que tantive dimensionne d'après le quota CPU du conteneur. Une passe active occupe ainsi tous les cœurs accordés.

Lancer deux passes en parallèle les ferait se disputer ces cœurs. Chacune finirait plus tard, à un moment difficile à prévoir. J'ai choisi la sérialisation pour la maîtrise de la file et de la latence. Des passes concurrentes ou un regroupement par lots donneraient peut-être un meilleur débit : je ne les ai pas mesurés.

Cette file a une propriété utile : son attente se calcule.

### Un modèle de coût mesuré au démarrage

Le service résume le coût d'une passe par une droite :

```text
coût_ms = fixe_ms + par_token_ms × tokens
```

Au démarrage, il classe trois textes synthétiques d'environ 16, 256 et 1 024 tokens. Chaque texte passe une première fois sans chronomètre puis deux fois avec. Le service garde le temps le plus court de chaque texte et ajuste les deux coefficients par moindres carrés. Le temps le plus court approche le coût nominal d'une passe, débarrassé du bruit de la machine. Il donne en retour une estimation optimiste : l'admission peut prédire une attente plus courte que la réelle. La sonde de disponibilité `/ready` ne répond 200 qu'après cet ajustement.

Les coefficients appartiennent à la machine. Sur un Mac M4 Max, par réplica :

| Variante | Fixe | Par token | 8 tokens | 180 tokens | 977 tokens | Mémoire |
| -------- | ---- | --------- | -------- | ---------- | ---------- | ------- |
| `full`   | 3 ms | 0,20 ms   | 5 ms     | 33 ms      | 204 ms     | 2 Gio   |
| `small`  | 2 ms | 0,105 ms  | 3 ms     | 21 ms      | 106 ms     | 1 Gio   |

Les trois colonnes de durées, celle de 8 tokens comprise, sont des médianes mesurées sur des prompts de ces longueurs. Les deux coefficients en sont un ajustement arrondi. Cette droite est une approximation empirique. Elle vaut dans la plage mesurée, de 16 à 1 024 tokens, sur ce matériel et ce runtime. L'attention d'un Transformer a un coût qui croît plus vite que la longueur du texte. Sur une fenêtre de 1 024 tokens, les points mesurés restent proches de la droite.

L'ajustement repose sur trois points. Le service n'expose pas encore l'écart entre le temps prédit et le temps mesuré d'une passe. Le contrôle d'admission dépend pourtant de cette prédiction : c'est la première mesure à ajouter.

## 2. Refuser vite plutôt que répondre tard

Une file bornée par un nombre de requêtes traite de la même façon un « bonjour » et un rapport de 1 000 tokens. tantive raisonne en travail engagé. Il additionne trois durées prédites :

$$
\widehat{T} = \widehat{T}_{\text{en cours}} + \sum_{i \in \text{file}} \widehat{T}_i + \widehat{T}_{\text{nouvelle}}
$$

![Deux cas face à un délai de 800 ms. Dans le premier, le reste de la passe en cours, la file et la nouvelle requête totalisent 620 ms : la requête est admise. Dans le second, ils totalisent 980 ms : la requête est refusée avec un 503.](./servir-un-modele-de-decision/controle-admission.svg "Exemple chiffré : les durées sont des prédictions du modèle de coût")

Le premier terme est ce qui reste de la passe en cours : son coût prédit moins le temps déjà écoulé. Le deuxième additionne les passes admises qui attendent. Le dernier est le coût de la requête qui arrive, calculé depuis son nombre de tokens.

La requête est admise quand ce total tient dans le délai configuré, 800 ms par défaut. Sinon le service répond 503 avec un en-tête `Retry-After` sans lancer de passe. Une seconde limite borne la file à 32 requêtes en attente.

La tokenisation tourne sur ses propres threads, hors de la file d'inférence. Un refus part ainsi tout de suite, même quand une passe longue est en cours.

### Prédire le délai sans le garantir

L'admission prédit que le délai sera tenu, sans pouvoir le promettre. Un quota CPU bridé par l'orchestrateur en cours de passe allonge un calcul déjà admis. L'erreur de la droite de coût s'y ajoute, comme la sérialisation de la réponse HTTP. La latence réelle se vérifie sur les métriques du service, décrites plus bas.

### Ce qu'un 503 change pour la gateway

Un classifieur qui échoue vite laisse la gateway appliquer son secours dans la foulée. Dans LiteLLM, ce secours dépend du réglage `classifier_fallback` : le modèle par défaut du routeur ou l'heuristique interne.

Voici ce que j'ai observé avec LiteLLM 1.106.6 et le secours réglé sur le modèle par défaut :

| Situation                        | Comportement observé                                                              |
| -------------------------------- | --------------------------------------------------------------------------------- |
| Service plus lent que le timeout | Un coupe-circuit s'ouvre 30 secondes. La première requête paie le timeout entier. |
| Service arrêté                   | Chaque requête retente puis bascule en quelques dizaines de millisecondes.        |
| 503 sous charge                  | Non provoqué dans ces essais.                                                     |

L'effet d'un 503 rapide sur le coupe-circuit reste une lecture du code de LiteLLM. Je ne l'ai pas démontré par l'expérience, pas plus que le secours par heuristique.

Le délai du service se règle sous le timeout de la gateway. Avec 1 000 ms côté LiteLLM, 800 ms laissent la place à l'aller-retour réseau.

## 3. Quand le routeur ne route plus

Sur un environnement de développement, un prompt de 2 295 tokens est parti vers un modèle coûteux. Le journal de routage de la gateway attribuait la décision à son heuristique interne, celle qui sert de secours. S1D1 n'avait pas été consulté.

Le service répondait pourtant à ses sondes. Aucune alerte ne s'était déclenchée.

### Le diagnostic

Le conteneur disposait d'un demi-vCPU. À cette taille, le service prédisait 2 838 ms pour une fenêtre pleine de 1 024 tokens, contre un délai de 800 ms. Tout prompt de plus de 290 tokens environ était refusé avant d'entrer dans la file.

La configuration de la gateway aggravait le cas. Un seul échec y mettait le classifieur à l'écart pendant 300 secondes. Les prompts courts qui suivaient partaient eux aussi à l'heuristique.

Mon hypothèse était que la longueur seule décidait du refus. Je l'ai vérifiée avec quatre prompts du même registre, calibrés à 118, 270, 422 et 1 006 tokens. Je les ai envoyés à la gateway puis à la même image lancée en local. Les décisions de la gateway suivaient la longueur. En local, le prompt de l'incident obtenait 0,516 : un palier sous celui que l'heuristique avait choisi.

### Dégrader la décision plutôt que la perdre

Trois décisions en sont sorties.

**Un avertissement au démarrage.** Si un texte qui remplit la limite d'entrée coûte plus que le délai, le service l'écrit dans ses logs avant de recevoir la première requête.

**Une limite d'entrée calculée.** Réglée sur `auto`, elle retient le plus grand nombre de tokens dont le coût prédit tient dans la moitié du délai. Un prompt plus long est classé sur son début et sa fin au lieu d'être refusé. La moitié laisse à une requête la place d'attendre derrière une autre de même taille.

C'est une dégradation contrôlée. Le service accepte de décider sur une partie du texte plutôt que de ne rien décider. La réponse le signale par un champ `truncated`.

La limite réduit les refus liés à la longueur sur un réplica au repos. Elle ne les supprime pas dans tous les cas :

| Limite                       | Valeur par défaut | Ce qui arrive au-delà      |
| ---------------------------- | ----------------- | -------------------------- |
| Délai                        | 800 ms            | 503                        |
| File d'attente               | 32 requêtes       | 503                        |
| Corps de la requête          | 2 Mio             | 413                        |
| Plancher de la limite `auto` | 128 tokens        | Avertissement au démarrage |

Sur une machine où 128 tokens coûtent déjà plus que la moitié du délai, le service démarre avec un avertissement et continue de délester.

**Un cache des sorties du modèle.** Un agent renvoie le tour de l'utilisateur à chaque appel d'outil. Le cache répond à ces répétitions sans passe, même quand la file est pleine.

### Ce que le cache garde

Le cache est désactivé par défaut. Il s'active par une durée de vie en secondes, avec un plafond de 10 000 entrées au-delà duquel la plus ancienne sort.

La clé est un SHA-256 du texte et de ce dont les sorties dépendent : la version du service, les poids, la politique des prompts longs et la limite d'entrée. La valeur contient les sorties du modèle, jamais un palier. Les paliers sont recalculés à chaque requête : la même entrée sert deux appelants qui n'ont pas les mêmes bornes. Le premier épisode séparait la caractérisation d'une requête de son exploitation. Le cache applique la même séparation.

Le cache garde l'empreinte et les sorties dans la mémoire du processus. Il n'écrit ni le texte ni l'empreinte dans un log ou une métrique. La capture facultative des prompts est un mécanisme distinct, traité dans le prochain épisode. L'empreinte d'un prompt court se retrouve par dictionnaire : un hash n'anonymise pas un texte de faible entropie.

## 4. Que faire d'un prompt trop long ?

La fenêtre de S1D1 compte 1 024 tokens. Un rapport collé dans un prompt la dépasse sans peine.

Prenons un prompt de 3 000 tokens : une consigne de deux lignes, un long fichier de logs puis une question finale. Garder les 1 024 premiers tokens perd la question. Garder les derniers perd la consigne. J'avais d'abord parié sur un découpage en fenêtres consécutives, chacune classée à part, avec le score le plus haut pour résultat. La partie difficile d'un long prompt pouvait se trouver n'importe où.

![Un prompt de 3 000 tokens fait d'une consigne, de logs puis d'une question. head lit les 1 022 premiers tokens, head_tail les 511 premiers et les 511 derniers, chunks quatre fenêtres consécutives qui se chevauchent de 64 tokens.](./servir-un-modele-de-decision/prompts-longs.svg "Ce que chaque politique lit d'un prompt de 3 000 tokens, avec les réglages par défaut de tantive")

J'ai comparé ces politiques sur 617 prompts annotés de plus de 1 024 tokens :

| Politique   | Ce qu'elle lit                           | QWK (small) | QWK (full) | Fenêtres par prompt |
| ----------- | ---------------------------------------- | ----------- | ---------- | ------------------- |
| `head`      | Les 1 022 premiers tokens utiles         | 0,480       | 0,569      | 1                   |
| `head_tail` | Les 511 premiers et les 511 derniers     | 0,539       | 0,612      | 1                   |
| `chunks`    | Des fenêtres consécutives, score maximal | 0,500       | 0,615      | 2,29                |

### Ce que 617 prompts permettent de conclure

Un rééchantillonnage apparié de 1 000 tirages donne l'intervalle à 95 % de chaque écart de QWK :

| Écart                  | small                    | full                     |
| ---------------------- | ------------------------ | ------------------------ |
| `head_tail` − `head`   | +0,059 [−0,007 ; +0,132] | +0,044 [−0,009 ; +0,105] |
| `chunks` − `head`      | +0,019 [−0,017 ; +0,063] | +0,046 [+0,010 ; +0,089] |
| `chunks` − `head_tail` | −0,039 [−0,085 ; +0,011] | +0,002 [−0,048 ; +0,046] |

Un seul écart exclut zéro : celui de `chunks` sur `head` pour la variante full. L'avantage de `head_tail` sur `head` a le même signe sur les deux variantes sans être établi. Entre `head_tail` et `chunks`, ces données ne tranchent pas.

Le coût a décidé. `head_tail` lit une seule fenêtre. `chunks` en lit 2,29 en moyenne sur ces prompts et jusqu'à 8. Le contrôle d'admission compte chaque fenêtre dans le coût prédit : un prompt long sous `chunks` est délesté plus tôt.

Cette expérience est exploratoire. Les 617 prompts viennent des jeux de validation et de test du modèle. Le jeu de test a participé ici à un choix de conception du service, sans toucher à l'entraînement. Une évaluation indépendante de la politique retenue reste à faire sur du trafic réel.

`head_tail` est le réglage par défaut. `chunks` reste disponible pour les cas où le milieu du texte compte.

## 5. Quantifier sans casser le modèle

La quantification int8 stocke chaque poids sur un octet. La variante full pèse alors 310 Mo et la small 56 Mo.

### Quand « hi » devient un problème d'expert

Sur une machine x86, la variante small donnait à « hi » un score de 1,0, le maximum. La même image sur un Mac rendait 0,01. Le fichier de poids était identique sur les deux machines. Seul le calcul différait.

La quantification dynamique produit par défaut des activations sur 8 bits non signés et des poids sur 8 bits signés. Sur un processeur x86 dépourvu de l'extension VNNI, ONNX Runtime emploie l'instruction vectorielle VPMADDUBSW, qui additionne deux de ces produits dans un entier signé de 16 bits. Le pire cas dépasse cet entier :

$$
255 \times 127 + 255 \times 127 = 64\,770 > 2^{15} - 1 = 32\,767
$$

Le résultat sature, sans erreur ni avertissement. La [documentation d'ONNX Runtime](https://onnxruntime.ai/docs/performance/model-optimizations/quantization.html) décrit ce cas et propose de réduire la plage des poids à 7 bits avec l'option `reduce_range`. Un poids va alors de −64 à +63, soit 64 au plus en valeur absolue :

$$
255 \times 64 + 255 \times 64 = 32\,640 \leq 32\,767
$$

![Pire somme de deux produits face à la limite d'un entier signé de 16 bits, 32 767. Avec des poids sur 8 bits elle atteint 64 770 et sature. Avec des poids sur 7 bits elle atteint 32 640 et tient.](./servir-un-modele-de-decision/saturation-int8.svg "Activations sur 8 bits non signés, poids signés sur 8 puis 7 bits")

Les poids restent stockés sur un octet. Leur plage rétrécit, la taille du fichier ne change pas.

### La mesure

J'ai comparé l'ancien fichier et le nouveau sur 203 prompts, dans un conteneur par architecture. La référence est le modèle non quantifié de la même variante :

| Variante small       | Accord de palier sur arm64 | Accord de palier sur amd64 |
| -------------------- | -------------------------- | -------------------------- |
| int8 d'origine       | 91,6 %                     | 49,3 %                     |
| int8 à plage réduite | 91,1 %                     | 90,1 %                     |

L'incident est apparu sur un déploiement Azure Container Apps : le score de 1,0 y a été vu la première fois. La mesure ci-dessus le reproduit dans d'autres conditions : l'émulation amd64 de Docker Desktop, avec AVX2 et sans VNNI. Je ne l'ai pas refaite sur une machine x86 réelle.

Les quatre variantes sont maintenant quantifiées avec cette option, y compris celles qui ne saturaient pas sur ces 203 prompts. Le prix mesuré sur la validation va de 0 à 0,015 point de QWK selon la variante.

La CI de tantive fait tourner chaque image sur amd64 et échoue si « hi » sort du palier le plus bas. Ce test garde contre le retour de cet incident. La parité numérique entre architectures demanderait une comparaison sur un jeu de prompts à chaque build.

## 6. Du score à la décision

Voici un appel, sur une image lancée en local :

```bash
curl -s localhost:8788/v1/systemone -H 'content-type: application/json' -d '{
  "state": "Write a Terraform module",
  "questions": {"tier": {"type": "choice", "criteria": {"TRIVIAL": "", "LOW": "", "MEDIUM": "", "HIGH": "", "EXPERT": ""}}}}'
```

```json
{
  "answers": {
    "tier": {
      "type": "choice",
      "choice": "MEDIUM",
      "probabilities": {
        "TRIVIAL": 0.005,
        "LOW": 0.214,
        "MEDIUM": 0.635,
        "HIGH": 0.139,
        "EXPERT": 0.008
      },
      "confidence": 0.407
    }
  },
  "usage": { "input_tokens": 7, "output_tokens": 0, "pieces": 1 },
  "routing": {
    "latency_ms": 4.5,
    "complexity_score": 0.485,
    "truncated": false,
    "pieces": 1
  }
}
```

Ce format, System One, est celui de TypeSafe. C'est aussi celui que l'Auto Router de LiteLLM envoie à un classifieur auto-hébergé.

### Trois prédictions, quatre questions

S1D1 produit trois prédictions. tantive en tire quatre types de questions, dont deux lisent la même prédiction de complexité :

| Prédiction du modèle        | Question exposée                                       | Réponse                                          |
| --------------------------- | ------------------------------------------------------ | ------------------------------------------------ |
| Complexité, une sortie      | Palier : un choix parmi un jeu de paliers déclaré      | Le palier du score et une probabilité par palier |
| Complexité, une sortie      | Score : une échelle ordonnée de 2 à 10 niveaux         | Une position sur l'échelle                       |
| Tâche, 19 sorties           | Un choix parmi les 19 tâches du modèle                 | La tâche la plus probable                        |
| Besoin d'outils, une sortie | Un prédicat nommé `needs_tools`, `tools` ou `tool_use` | La probabilité que le prompt demande un outil    |

Toute autre question reçoit une erreur 422 dont le message liste ce catalogue. Un service de décision qui inventerait une réponse à une question inconnue enverrait des requêtes au mauvais modèle sans que personne le voie.

### Comment un score devient-il des probabilités ?

S1D1 fait une régression : il rend un seul nombre pour la complexité, 0,485 dans l'exemple. Les probabilités par palier sont construites par tantive en quatre temps.

1. **Le score.** C'est la sortie du modèle.
2. **L'incertitude.** Le jeu de validation compte 4 914 prompts, dont 64 sans label de complexité. Sur les 4 850 restants, j'ai mesuré de combien le score s'écarte du label du juge. Cet écart-type, σ, vaut 0,1094 pour la variante small. Il est publié avec les poids.
3. **Les probabilités.** Le service place une courbe en cloche de largeur σ sur le score. La probabilité d'un palier est la part de la cloche qui tombe entre ses bornes.
4. **La confiance.** Elle vaut 1 moins l'entropie normalisée de ces probabilités.

![Courbe en cloche centrée sur le score 0,485 et coupée par les bornes des paliers : TRIVIAL 0,5 %, LOW 21,4 %, MEDIUM 63,5 %, HIGH 13,9 % et EXPERT 0,8 %.](./servir-un-modele-de-decision/score-probabilites.svg "Score 0,485, σ = 0,1094 (variante small), bornes 0,2 / 0,4 / 0,6 / 0,75")

L'exemple emploie les bornes 0,2, 0,4, 0,6 et 0,75, celles de la branche principale de tantive à la révision `440b4fc`. La version 0.9.0 publiée a d'autres bornes et rend d'autres probabilités pour le même score. La cloche met 63,5 % de sa masse dans `MEDIUM` et 21,4 % dans `LOW`. Un score posé près d'une borne partage sa masse entre deux paliers : à 0,59, `MEDIUM` reçoit 49,5 % et `HIGH` 39,2 %.

Deux précautions de lecture s'imposent. Ces probabilités découlent d'un modèle d'erreur gaussien : elles valent ce que vaut cette hypothèse sur un trafic donné. La confiance mesure la concentration de la répartition. Une confiance de 0,407 ne veut pas dire que le palier a 40,7 % de chances d'être le bon.

### Parler le format de l'appelant

Le noyau transforme un texte en 21 sorties puis en réponses du catalogue. Autour de lui, des adaptateurs traduisent la requête et la réponse :

| Format                     | Pour qui                                                          |
| -------------------------- | ----------------------------------------------------------------- |
| System One                 | L'Auto Router de LiteLLM et tout client System One                |
| OpenAI Decisions           | Les clients écrits contre ce format, sans LiteLLM                 |
| chat-completions           | Les versions de LiteLLM qui n'ont pas de classifieur auto-hébergé |
| `/classify` au format vLLM | Les outils qui attendent un point de classification vLLM          |
| `/predict` au format TEI   | Les outils qui attendent un classifieur Text Embeddings Inference |

Chaque adaptateur s'active par configuration. Une route non montée répond 404.

## 7. Dimensionner et observer un déploiement

### Une estimation de capacité moyenne

Les coefficients du tableau de la première section viennent d'un Mac. Pour un vCPU de cloud, je multiplie le coût par 3. Ce facteur est une hypothèse de planification tirée d'une mesure sur un seul type de machine. La génération du processeur et le quota accordé le déplacent. La ligne de log `ready` du service donne les coefficients réels du conteneur : ce sont eux qui font foi.

Prenons 100 classifications par seconde en pointe sur des réplicas d'un vCPU, avec des prompts de 150 tokens en moyenne.

| Étape                   | `small`                       | `full`                       |
| ----------------------- | ----------------------------- | ---------------------------- |
| Coût d'une passe        | 3 × (2 + 0,105 × 150) = 53 ms | 3 × (3 + 0,20 × 150) = 99 ms |
| Débit d'un réplica      | 19 requêtes par seconde       | 10 requêtes par seconde      |
| Réplicas pour la pointe | 100 / (19 × 0,7) → 8          | 100 / (10 × 0,7) → 15        |
| Mémoire totale          | 8 Gio                         | 30 Gio                       |

Ce calcul estime une capacité moyenne. Il ne dit rien des percentiles de latence : deux trafics de même longueur moyenne peuvent remplir la file très différemment. La distribution des longueurs compte autant que leur moyenne, comme la fréquence des rafales. Sur les prompts de test du modèle, la médiane est à 62 tokens et le 90ᵉ centile à 456.

Le facteur 0,7 garde de la marge pour les rafales. Je déploie trois réplicas au minimum. Cette convention laisse de la capacité pendant une mise à jour. Elle ne couvre pas seule la perte d'une zone.

Le débit à compter est celui des appels au classifieur. Avec le mode `user_turn` de LiteLLM, le routeur classe le tour de l'utilisateur : une boucle d'agent de vingt appels pour une question coûte une classification. D'après la documentation de LiteLLM, ce mode classe les nouvelles demandes et garde la décision sur les tours de continuation. Ce gain dépend de ce réglage de la gateway. Le cache, une fois activé, retire encore les textes répétés.

### Ce qu'il faut regarder en production

L'incident de la troisième section avait une particularité : le service était disponible et le routage ne fonctionnait presque jamais. Les sondes de disponibilité ne voient pas ce cas. Les métriques du service le montrent. tantive les expose pour Prometheus sur `/metrics` et les exporte en OpenTelemetry.

| Indicateur                          | Ce qu'il vérifie                                  | Où le lire                         |
| ----------------------------------- | ------------------------------------------------- | ---------------------------------- |
| Latence des requêtes, file comprise | Le respect du délai                               | `tantive_request_latency_seconds`  |
| Requêtes refusées en 503            | La fréquence du délestage                         | `tantive_overloaded_total`         |
| Décisions sur un texte tronqué      | La part des décisions prises sur un texte partiel | `tantive_truncated_requests_total` |
| Longueur des prompts                | L'évolution de la charge                          | `tantive_prompt_tokens`            |
| Succès et échecs du cache           | Les passes évitées                                | `tantive_cache_hits_total`         |
| Décisions par palier                | La distribution des paliers prédits               | `tantive_decisions_total`          |
| Taux de secours                     | La part du trafic qui échappe au classifieur      | La gateway                         |

Un succès du cache compte une réponse servie depuis une entrée stockée ou depuis la passe d'une requête identique en cours. Un échec, lu dans `tantive_cache_misses_total`, compte une passe lancée. L'histogramme de latence contient les seules requêtes servies, réponses du cache comprises. Les requêtes délestées se lisent dans le compteur des refus.

Deux mesures manquent au service. La latence publiée confond l'attente dans la file et le temps de calcul. L'écart entre le coût prédit et le coût mesuré n'est pas exposé, comme la première section l'a noté.

Le taux de secours se lit côté gateway. C'est l'indicateur qui aurait signalé l'incident le premier jour.

## 8. Vérifier ce que l'on déploie

Un service placé devant chaque inférence voit passer tous les prompts. L'image qui le porte doit pouvoir être vérifiée par celui qui la déploie. Chaque mécanisme répond à une question distincte :

| Mécanisme                                 | Ce qu'il permet de vérifier                                        |
| ----------------------------------------- | ------------------------------------------------------------------ |
| Signature cosign sans clé                 | L'image a été signée par le workflow de build du dépôt             |
| Provenance SLSA de niveau 3               | L'image a été construite par ce workflow, pour ce tag              |
| SBOM CycloneDX                            | L'inventaire des composants logiciels de l'image                   |
| Sommes de contrôle des poids              | Les fichiers du modèle correspondent aux sommes épinglées au build |
| Poids embarqués dans l'image              | Rien n'est téléchargé au démarrage                                 |
| Capture des prompts désactivée par défaut | Aucun texte n'est conservé sans réglage explicite                  |

La signature se vérifie avec une commande :

```bash
cosign verify ghcr.io/scombat/s1d1-tantive:<version>-small-onnx-int8 \
  --certificate-identity-regexp '^https://github.com/scombat/s1d1-tantive/\.github/workflows/build\.yml@refs/tags/v' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

La provenance se vérifie à part, avec un autre outil et sur le condensat de l'image :

```bash
slsa-verifier verify-image ghcr.io/scombat/s1d1-tantive@sha256:<digest> \
  --source-uri github.com/scombat/s1d1-tantive --source-tag v<version>
```

La signature dit qui a signé l'image. L'attestation de provenance dit depuis quelle source et par quel workflow elle a été construite.

Le contrôle des poids se rejoue depuis l'image elle-même :

```bash
docker run --rm --entrypoint python ghcr.io/scombat/s1d1-tantive:<version>-small-onnx-int8 \
  -m tantive.verify /model /model/checksums.json
```

Ce contrôle compare les fichiers de l'image aux sommes que l'image embarque. Il démontre que les poids n'ont pas changé depuis le build. Leur authenticité se vérifie à part, en comparant ces sommes à celles du dossier `checksums/` du dépôt et à celles que publie le Hub.

Ces mécanismes établissent l'intégrité et la provenance des artefacts. Ils ne prouvent pas l'absence de vulnérabilités. Chaque build passe en plus une analyse Trivy des vulnérabilités hautes et critiques qui ont un correctif.

Le service peut fonctionner sans accès à Internet. La fermeture effective du réseau relève du déploiement.

## 9. Ce que tantive ne fait pas

tantive classe. Le choix du modèle reste à la gateway, au workflow ou au code de l'appelant. J'ai étudié un mode où le service relaierait lui-même la requête vers le modèle choisi puis je l'ai écarté : ce serait refaire une gateway, avec des clés de fournisseurs à garder.

Les images sont prévues pour le CPU. Je n'ai mesuré aucune image GPU pour ce service.

Le palier le plus haut reste celui que le modèle connaît le moins, comme l'épisode précédent l'a montré. La documentation recommande de placer le modèle le plus capable derrière les deux derniers paliers quand une question difficile mal servie coûte cher.

Le code est publié sous Business Source License 1.1 : utilisation hors production autorisée, sur accord en production, puis Apache-2.0 quatre ans après chaque version. Le modèle est sous Apache-2.0.

tantive sait aussi conserver les prompts qu'il classe pour les annoter de nouveau, si celui qui le déploie l'active. Le prochain épisode suit ce chemin sur alliance, l'instance communautaire : ce qu'elle collecte et ce qu'elle refuse de garder.
