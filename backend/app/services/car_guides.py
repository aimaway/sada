"""Guides IFIX utilisables sans IA externe : gestes simples, et cas ou il ne faut rien tenter."""
import re
import unicodedata


def plain(text: str) -> str:
    text = unicodedata.normalize("NFD", text.lower())
    return re.sub(r"[^a-z0-9]+", " ", "".join(c for c in text if unicodedata.category(c) != "Mn")).strip()


# Le danger passe avant tout, y compris avant la reponse de l'IA.
SAFETY = [
    (r"\bfrein|\bbrake|pedale.{0,8}(molle|dure|plancher)|liquide de frein",
     "Problème de freinage possible : arrêtez le véhicule en sécurité et ne reprenez pas la route. Les freins ne se réparent pas soi-même sans formation."),
    (r"fume|smoke|brule|en feu|prend feu|flamme",
     "Fumée ou odeur de brûlé : arrêtez-vous, coupez le contact, éloignez tout le monde. En cas de flammes, appelez les secours (15) et n'ouvrez pas le capot."),
    (r"surchauff|overheat|temperature (monte|rouge|trop)|voyant temperature",
     "Surchauffe : arrêtez-vous et coupez le moteur. Attendez au moins 30 minutes et n'ouvrez jamais le bouchon de refroidissement à chaud : le liquide brûle."),
    (r"(odeur|fuite|sent).{0,20}(essence|carburant|gasoil|diesel)|fuel leak",
     "Fuite de carburant possible : arrêtez le moteur, pas de flamme ni de cigarette, éloignez-vous et faites intervenir un professionnel."),
    (r"direction.{0,12}(dure|bloque|floue|flotte|assistee)|volant.{0,12}(dur|bloque|flotte)|steering",
     "Problème de direction : arrêtez-vous en sécurité et ne conduisez plus avant un contrôle."),
    (r"airbag|hybride|haute tension|cable orange",
     "Airbags et haute tension : ne démontez rien. Seul un professionnel équipé peut intervenir."),
]

GUIDES = [
    dict(slug="battery", title="Batterie faible", category_id="1",
         match=r"demarre pas|demarre plus|demarrage|demarrer|\bclic|batterie|no start|battery",
         questions=["Les phares éclairent-ils normalement ?", "Entendez-vous un clic ou rien du tout ?"],
         causes=["Batterie déchargée", "Cosses oxydées ou desserrées", "Démarreur ou alternateur"],
         tools=["Câbles de démarrage", "Gants", "Lunettes"],
         steps=["N'essayez pas si la batterie est gonflée, fendue ou coule.",
                "Contact coupé sur les deux voitures, sans qu'elles se touchent.",
                "Câble rouge : borne + de la batterie faible, puis borne + de la bonne batterie.",
                "Câble noir : borne − de la bonne batterie, puis une partie métallique nue du moteur en panne, loin de la batterie.",
                "Démarrez la bonne voiture, attendez 5 minutes, puis essayez l'autre.",
                "Retirez les câbles dans l'ordre inverse, puis roulez 30 minutes et faites tester la batterie."],
         stop="Arrêtez si les câbles chauffent, si cela fait des étincelles ou après trois essais."),
    dict(slug="tyre", title="Pneu à plat", category_id="4",
         match=r"pneu|creve|crevaison|\broue|tyre|tire",
         questions=["Êtes-vous à l'écart de la circulation, sur un sol plat ?", "Avez-vous une roue de secours ?"],
         causes=["Crevaison", "Valve abîmée", "Pression trop basse"],
         tools=["Cric", "Clé de roue", "Roue de secours", "Gilet et triangle"],
         steps=["Ne changez pas une roue sur l'autoroute ou en pente : mettez-vous à l'abri et appelez.",
                "Frein à main serré, première engagée ou position P, feux de détresse et triangle.",
                "Desserrez les écrous d'un quart de tour, roue encore au sol.",
                "Placez le cric au point prévu par le manuel. Ne passez jamais sous la voiture.",
                "Changez la roue, serrez à la main, reposez la voiture, puis serrez en étoile.",
                "Contrôlez le serrage après 50 km et respectez la vitesse indiquée sur la roue de secours."],
         stop="Arrêtez si la voiture bouge sur le cric ou si un écrou ne vient pas."),
    dict(slug="wipers", title="Essuie-glaces et lave-glace", category_id="2",
         match=r"essuie|lave glace|pare brise (sale|trouble)|wiper",
         questions=["Le balai laisse-t-il des traces ou ne bouge-t-il plus ?"],
         causes=["Balais usés", "Réservoir vide", "Fusible ou moteur"],
         tools=["Balais à la bonne longueur", "Liquide lave-glace"],
         steps=["Contact coupé, relevez le bras et posez un chiffon sur le pare-brise.",
                "Pressez la languette, faites glisser l'ancien balai, clipsez le nouveau.",
                "Remplissez le réservoir marqué d'un pare-brise, puis essayez."],
         stop="Si le bras ne bouge plus, contrôlez le fusible avec le manuel, sans forcer."),
    dict(slug="bulb", title="Ampoule grillée", category_id="1",
         match=r"ampoule|phare|\bfeux?\b (arriere|stop|avant|de)|clignotant|\bbulb|headlight",
         questions=["Une seule ampoule ou plusieurs ?", "Avez-vous des phares LED ou xénon ?"],
         causes=["Ampoule grillée", "Fusible", "Mauvais contact"],
         tools=["Ampoule du modèle indiqué dans le manuel", "Gants propres"],
         steps=["Contact coupé, attendez que l'ampoule refroidisse.",
                "Débranchez le connecteur et retirez l'ampoule sans forcer.",
                "Montez la neuve sans toucher le verre avec les doigts, rebranchez et testez."],
         stop="Phares xénon ou LED : ne démontez pas, la tension est dangereuse."),
    dict(slug="coolant", title="Niveau de liquide de refroidissement", category_id="2",
         match=r"liquide (de )?refroid|radiateur|antigel|coolant",
         questions=["Le moteur est-il froid depuis plusieurs heures ?", "Voyez-vous une flaque sous la voiture ?"],
         causes=["Niveau bas", "Fuite de durite", "Pompe à eau"],
         tools=["Liquide indiqué dans le manuel", "Gants"],
         steps=["Uniquement moteur froid : regardez le vase d'expansion, entre MIN et MAX.",
                "Ouvrez le bouchon lentement avec un chiffon, complétez jusqu'à MAX, refermez.",
                "Contrôlez le niveau le lendemain : s'il a baissé, il y a une fuite."],
         stop="N'ouvrez jamais à chaud. Si le niveau baisse encore, ne roulez pas."),
    dict(slug="oil", title="Niveau d'huile", category_id="2",
         match=r"huile|vidange|jauge|\boil",
         questions=["Le voyant rouge d'huile est-il allumé ?"],
         causes=["Niveau bas", "Vidange à faire", "Fuite"],
         tools=["Huile indiquée dans le manuel", "Chiffon", "Entonnoir"],
         steps=["Voyant rouge allumé : coupez le moteur et ne roulez plus.",
                "Sol plat, moteur arrêté depuis 10 minutes : essuyez la jauge, replongez-la, lisez.",
                "Sous le MIN, ajoutez 0,25 litre à la fois et contrôlez. Ne dépassez pas le MAX."],
         stop="Si le voyant rouge reste allumé après l'ajout, ne démarrez plus."),
    dict(slug="cabin-filter", title="Climatisation faible", category_id="2",
         match=r"clim|air froid|filtre (d )?habitacle|mauvaise odeur",
         questions=["L'air sort-il faiblement, ou fort mais tiède ?"],
         causes=["Filtre d'habitacle bouché", "Manque de gaz", "Compresseur"],
         tools=["Filtre d'habitacle du bon modèle"],
         steps=["Repérez le filtre dans le manuel, souvent derrière la boîte à gants.",
                "Retirez l'ancien en notant le sens de la flèche, posez le neuf dans le même sens."],
         stop="Ne touchez pas au circuit de gaz : il est sous pression."),
]
DEFAULT = dict(slug="default", title="À préciser", category_id="2",
               questions=["Quand le problème apparaît-il : au démarrage, en roulant, à l'arrêt ?",
                          "Un voyant est-il allumé ? De quelle couleur ?", "Depuis quand ?"],
               causes=[], tools=[], steps=["Voyant rouge : arrêtez-vous. Voyant orange : faites contrôler sans tarder."],
               stop="")


def danger(text: str) -> str | None:
    low = plain(text)
    return next((advice for rule, advice in SAFETY if re.search(rule, low)), None)


def guide(text: str) -> dict:
    low = plain(text)
    return next((g for g in GUIDES if re.search(g["match"], low)), DEFAULT)
