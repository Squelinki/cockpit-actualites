// Construit par construire-tldr.mjs depuis src/lib/relais-tldr.ts (TL;DR des pages Actualités) : ne pas modifier à la main.

// relais:profil
var ESPACE_ACTIF = "cockpit";

// src/lib/actualites-sources.ts
var DOMAINES = [
  {
    id: "ia",
    nom: "Intelligence artificielle",
    description: "Mod\xE8les, agents, IA g\xE9n\xE9rative et usages en entreprise",
    sources: [
      { id: "numerama-ia", nom: "Numerama", url: "https://www.numerama.com/tech/intelligence-artificielle/feed/", langue: "fr" },
      { id: "actuia", nom: "ActuIA", url: "https://www.actuia.com/feed/", langue: "fr" },
      { id: "lebigdata", nom: "Le Big Data", url: "https://www.lebigdata.fr/feed", langue: "fr" },
      { id: "lmi-ia", nom: "Le Monde Informatique", url: "https://www.lemondeinformatique.fr/flux/donnees-ia.xml", langue: "fr" },
      { id: "verge-ia", nom: "The Verge", url: "https://www.theverge.com/rss/ai-artificial-intelligence/index.xml", langue: "en" },
      { id: "mittr-ia", nom: "MIT Technology Review", url: "https://www.technologyreview.com/topic/artificial-intelligence/feed", langue: "en" },
      { id: "techcrunch-ia", nom: "TechCrunch", url: "https://techcrunch.com/category/artificial-intelligence/feed/", langue: "en" },
      { id: "venturebeat-ia", nom: "VentureBeat", url: "https://venturebeat.com/category/ai/feed/", langue: "en" },
      { id: "the-decoder", nom: "The Decoder", url: "https://the-decoder.com/feed/", langue: "en" },
      { id: "wired-ia", nom: "Wired", url: "https://www.wired.com/feed/tag/ai/latest/rss", langue: "en" },
      { id: "google-ia", nom: "Google AI Blog", url: "https://blog.google/technology/ai/rss/", langue: "en" }
    ]
  },
  {
    id: "cyber",
    nom: "Cybers\xE9curit\xE9",
    description: "Attaques, failles, alertes et protection des donn\xE9es",
    sources: [
      { id: "numerama-cyber", nom: "Numerama Cyberguerre", url: "https://www.numerama.com/cyberguerre/feed/", langue: "fr" },
      { id: "zataz", nom: "ZATAZ", url: "https://www.zataz.com/feed/", langue: "fr" },
      { id: "cert-fr", nom: "CERT-FR", url: "https://cert.cyber.gouv.fr/actualite/feed/", langue: "fr" },
      { id: "lmi-cyber", nom: "Le Monde Informatique", url: "https://www.lemondeinformatique.fr/flux/cybersecurite-conformite.xml", langue: "fr" },
      { id: "it-connect", nom: "IT-Connect", url: "https://www.it-connect.fr/feed/", langue: "fr" },
      { id: "undernews", nom: "UnderNews", url: "https://www.undernews.fr/feed", langue: "fr" },
      { id: "bleeping", nom: "BleepingComputer", url: "https://www.bleepingcomputer.com/feed/", langue: "en" },
      { id: "thehackernews", nom: "The Hacker News", url: "https://feeds.feedburner.com/TheHackersNews", langue: "en" },
      { id: "securityweek", nom: "SecurityWeek", url: "https://www.securityweek.com/feed/", langue: "en" },
      { id: "therecord", nom: "The Record", url: "https://therecord.media/feed/", langue: "en" },
      { id: "darkreading", nom: "Dark Reading", url: "https://www.darkreading.com/rss.xml", langue: "en" },
      { id: "krebs", nom: "Krebs on Security", url: "https://krebsonsecurity.com/feed/", langue: "en" }
    ]
  },
  {
    id: "cloud",
    nom: "Cloud & IT",
    description: "Cloud, data, infrastructures et DSI",
    sources: [
      { id: "lemagit", nom: "LeMagIT", url: "https://www.lemagit.fr/rss/ContentSyndication.xml", langue: "fr" },
      { id: "silicon", nom: "Silicon.fr", url: "https://www.silicon.fr/feed", langue: "fr" },
      { id: "zdnet-fr", nom: "ZDNet France", url: "https://www.zdnet.fr/feeds/rss/actualites/", langue: "fr" },
      { id: "informatiquenews", nom: "InformatiqueNews", url: "https://www.informatiquenews.fr/feed", langue: "fr" },
      { id: "lmi-cloud", nom: "Le Monde Informatique", url: "https://www.lemondeinformatique.fr/flux/infrastructure-cloud.xml", langue: "fr" },
      { id: "next", nom: "Next", url: "https://next.ink/feed/", langue: "fr" },
      { id: "theregister", nom: "The Register", url: "https://www.theregister.com/headlines.atom", langue: "en" },
      { id: "thenewstack", nom: "The New Stack", url: "https://thenewstack.io/feed/", langue: "en" },
      { id: "ciodive", nom: "CIO Dive", url: "https://www.ciodive.com/feeds/news/", langue: "en" },
      { id: "aws-blog", nom: "AWS News Blog", url: "https://aws.amazon.com/blogs/aws/feed/", langue: "en" },
      { id: "google-cloud", nom: "Google Cloud Blog", url: "https://cloudblog.withgoogle.com/rss/", langue: "en" }
    ]
  },
  {
    id: "microsoft",
    nom: "Microsoft",
    description: "Annonces officielles et articles qui parlent de Microsoft, Copilot, Azure, Windows\u2026",
    sources: [
      { id: "ms-source", nom: "Microsoft Source", url: "https://news.microsoft.com/source/feed/", langue: "en" },
      { id: "ms-blog", nom: "Official Microsoft Blog", url: "https://blogs.microsoft.com/feed/", langue: "en" },
      { id: "ms365-blog", nom: "Microsoft 365 Blog", url: "https://www.microsoft.com/en-us/copilot/blog/feed/", langue: "en" },
      { id: "ms-cloud-blog", nom: "Microsoft Cloud Blog", url: "https://www.microsoft.com/en-us/microsoft-cloud/blog/feed/", langue: "en" },
      { id: "azure-blog", nom: "Azure Blog", url: "https://azure.microsoft.com/en-us/blog/feed/", langue: "en" },
      { id: "ms-security-blog", nom: "Microsoft Security Blog", url: "https://www.microsoft.com/en-us/security/blog/feed/", langue: "en" },
      { id: "windows-blog", nom: "Windows Blog", url: "https://blogs.windows.com/feed/", langue: "en" },
      { id: "verge-microsoft", nom: "The Verge", url: "https://www.theverge.com/rss/microsoft/index.xml", langue: "en" },
      { id: "windowslatest", nom: "Windows Latest", url: "https://www.windowslatest.com/feed/", langue: "en" },
      { id: "windowscentral", nom: "Windows Central", url: "https://www.windowscentral.com/feeds/all", langue: "en" },
      { id: "thurrott", nom: "Thurrott", url: "https://www.thurrott.com/feed", langue: "en" }
    ]
  },
  {
    id: "startups",
    nom: "Startups & business",
    description: "Lev\xE9es de fonds, rachats et \xE9conomie du num\xE9rique",
    sources: [
      { id: "maddyness", nom: "Maddyness", url: "https://www.maddyness.com/feed/", langue: "fr" },
      { id: "figaro-tech", nom: "Le Figaro Tech", url: "https://www.lefigaro.fr/rss/figaro_secteur_high-tech.xml", langue: "fr" },
      {
        id: "lesechos-tech",
        nom: "Les Echos",
        url: "https://services.lesechos.fr/rss/les-echos-tech-medias.xml",
        langue: "fr",
        secours: "site:lesechos.fr/tech-medias"
      },
      {
        id: "lesechos-startup",
        nom: "Les Echos",
        url: "https://services.lesechos.fr/rss/les-echos-start-up.xml",
        langue: "fr",
        secours: "site:lesechos.fr/start-up"
      },
      { id: "lemonde-pixels", nom: "Le Monde Pixels", url: "https://www.lemonde.fr/pixels/rss_full.xml", langue: "fr" },
      { id: "bfm-tech", nom: "BFM Tech&Co", url: "https://www.bfmtv.com/rss/tech/", langue: "fr" },
      { id: "frenchweb", nom: "FrenchWeb", url: "https://www.frenchweb.fr/feed", langue: "fr" },
      { id: "sifted", nom: "Sifted", url: "https://sifted.eu/feed", langue: "en" },
      { id: "techcrunch", nom: "TechCrunch", url: "https://techcrunch.com/feed/", langue: "en" },
      { id: "techeu", nom: "Tech.eu", url: "https://tech.eu/feed/", langue: "en" },
      { id: "eu-startups", nom: "EU-Startups", url: "https://www.eu-startups.com/feed/", langue: "en" },
      { id: "crunchbase", nom: "Crunchbase News", url: "https://news.crunchbase.com/feed/", langue: "en" },
      { id: "geekwire", nom: "GeekWire", url: "https://www.geekwire.com/feed/", langue: "en" },
      { id: "tnw", nom: "The Next Web", url: "https://thenextweb.com/feed", langue: "en" }
    ]
  },
  {
    id: "retail",
    nom: "Retail & e-commerce",
    description: "Commerce connect\xE9, magasins et marques",
    sources: [
      { id: "ecommercemag", nom: "E-commerce Mag", url: "https://www.ecommercemag.fr/feed", langue: "fr" },
      { id: "jdn-commerce", nom: "JDN Commerce", url: "https://www.journaldunet.com/ebusiness/commerce/rss/", langue: "fr" },
      { id: "pointsdevente", nom: "Points de Vente", url: "https://www.pointsdevente.fr/feed/", langue: "fr" },
      { id: "ecommerce-nation", nom: "Ecommerce Nation", url: "https://www.ecommerce-nation.fr/feed/", langue: "fr" },
      { id: "retaildive", nom: "Retail Dive", url: "https://www.retaildive.com/feeds/news/", langue: "en" },
      { id: "modernretail", nom: "Modern Retail", url: "https://www.modernretail.co/feed/", langue: "en" },
      { id: "retailgazette", nom: "Retail Gazette", url: "https://www.retailgazette.co.uk/feed/", langue: "en" },
      { id: "grocerydive", nom: "Grocery Dive", url: "https://www.grocerydive.com/feeds/news/", langue: "en" },
      { id: "digitalcommerce360", nom: "Digital Commerce 360", url: "https://www.digitalcommerce360.com/feed/", langue: "en" },
      { id: "retailtouchpoints", nom: "Retail TouchPoints", url: "https://www.retailtouchpoints.com/feed", langue: "en" },
      { id: "practicalecommerce", nom: "Practical Ecommerce", url: "https://www.practicalecommerce.com/feed", langue: "en" }
    ]
  },
  {
    id: "marketing",
    nom: "Marketing & social",
    description: "Marketing digital, r\xE9seaux sociaux et m\xE9dias",
    sources: [
      { id: "bdm", nom: "Blog du Mod\xE9rateur", url: "https://www.blogdumoderateur.com/feed/", langue: "fr" },
      { id: "emarketing", nom: "e-marketing.fr", url: "https://www.e-marketing.fr/feed", langue: "fr" },
      { id: "siecle-digital", nom: "Si\xE8cle Digital", url: "https://siecledigital.fr/feed/", langue: "fr" },
      { id: "journalducm", nom: "Journal du CM", url: "https://www.journalducm.com/feed/", langue: "fr" },
      { id: "webmarketing-com", nom: "Webmarketing & co'm", url: "https://www.webmarketing-com.com/feed", langue: "fr" },
      { id: "ladn", nom: "L'ADN", url: "https://www.ladn.eu/feed/", langue: "fr" },
      { id: "lareclame", nom: "La R\xE9clame", url: "https://lareclame.fr/feed", langue: "fr" },
      { id: "socialmediatoday", nom: "Social Media Today", url: "https://www.socialmediatoday.com/feeds/news/", langue: "en" },
      { id: "marketingdive", nom: "Marketing Dive", url: "https://www.marketingdive.com/feeds/news/", langue: "en" },
      { id: "digiday", nom: "Digiday", url: "https://digiday.com/feed/", langue: "en" },
      { id: "adweek", nom: "Adweek", url: "https://www.adweek.com/feed/", langue: "en" },
      { id: "searchengineland", nom: "Search Engine Land", url: "https://searchengineland.com/feed", langue: "en" }
    ]
  },
  {
    id: "gadgets",
    nom: "Mobile & gadgets",
    description: "Smartphones, ordinateurs et objets connect\xE9s",
    sources: [
      { id: "01net", nom: "01net", url: "https://www.01net.com/actualites/feed/", langue: "fr" },
      { id: "frandroid", nom: "Frandroid", url: "https://www.frandroid.com/feed", langue: "fr" },
      { id: "lesnumeriques", nom: "Les Num\xE9riques", url: "https://www.lesnumeriques.com/rss.xml", langue: "fr" },
      { id: "jdg", nom: "Journal du Geek", url: "https://www.journaldugeek.com/feed/", langue: "fr" },
      { id: "clubic", nom: "Clubic", url: "https://www.clubic.com/feed/news.rss", langue: "fr" },
      { id: "presse-citron", nom: "Presse-citron", url: "https://www.presse-citron.net/feed/", langue: "fr" },
      { id: "phonandroid", nom: "Phonandroid", url: "https://www.phonandroid.com/feed", langue: "fr" },
      { id: "korben", nom: "Korben", url: "https://korben.info/feed", langue: "fr" },
      { id: "verge", nom: "The Verge", url: "https://www.theverge.com/rss/index.xml", langue: "en" },
      { id: "engadget", nom: "Engadget", url: "https://www.engadget.com/rss.xml", langue: "en" },
      { id: "arstechnica", nom: "Ars Technica", url: "https://feeds.arstechnica.com/arstechnica/index", langue: "en" }
    ]
  }
];
var DOMAINES_GENERAUX = [
  {
    id: "une",
    nom: "\xC0 la une",
    description: "Les grands titres des quotidiens et des cha\xEEnes d'info",
    sources: [
      { id: "lemonde-une", nom: "Le Monde", url: "https://www.lemonde.fr/rss/une.xml", langue: "fr" },
      { id: "figaro-une", nom: "Le Figaro", url: "https://www.lefigaro.fr/rss/figaro_actualites.xml", langue: "fr" },
      { id: "liberation-une", nom: "Lib\xE9ration", url: "https://www.liberation.fr/arc/outboundfeeds/rss-all/?outputType=xml", langue: "fr" },
      { id: "franceinfo-une", nom: "franceinfo", url: "https://www.francetvinfo.fr/titres.rss", langue: "fr" },
      { id: "leparisien-une", nom: "Le Parisien", url: "https://feeds.leparisien.fr/leparisien/rss", langue: "fr" },
      { id: "20minutes-une", nom: "20 Minutes", url: "https://www.20minutes.fr/feeds/rss-une.xml", langue: "fr" },
      { id: "lacroix-une", nom: "La Croix", url: "https://www.la-croix.com/feeds/rss/site.xml", langue: "fr" },
      { id: "bfmtv-une", nom: "BFMTV", url: "https://www.bfmtv.com/rss/news-24-7/", langue: "fr" },
      { id: "lepoint-une", nom: "Le Point", url: "https://www.lepoint.fr/rss.xml", langue: "fr" }
    ]
  },
  {
    id: "politique",
    nom: "Politique",
    description: "Gouvernement, Parlement, \xE9lections et partis",
    sources: [
      {
        id: "lemonde-politique",
        nom: "Le Monde",
        url: "https://www.lemonde.fr/politique/rss_full.xml",
        langue: "fr",
        secours: "site:lemonde.fr/politique"
      },
      {
        id: "figaro-politique",
        nom: "Le Figaro",
        url: "https://www.lefigaro.fr/rss/figaro_politique.xml",
        langue: "fr",
        secours: "site:lefigaro.fr/politique"
      },
      {
        id: "franceinfo-politique",
        nom: "franceinfo",
        url: "https://www.francetvinfo.fr/politique.rss",
        langue: "fr",
        secours: "site:francetvinfo.fr/politique"
      },
      {
        id: "liberation-politique",
        nom: "Lib\xE9ration",
        url: "https://www.liberation.fr/arc/outboundfeeds/rss-all/category/politique/?outputType=xml",
        langue: "fr",
        secours: "site:liberation.fr/politique"
      },
      {
        id: "20minutes-politique",
        nom: "20 Minutes",
        url: "https://www.20minutes.fr/feeds/rss-politique.xml",
        langue: "fr",
        secours: "site:20minutes.fr/politique"
      },
      {
        id: "bfmtv-politique",
        nom: "BFMTV",
        url: "https://www.bfmtv.com/rss/politique/",
        langue: "fr",
        secours: "site:bfmtv.com/politique"
      },
      {
        id: "lepoint-politique",
        nom: "Le Point",
        url: "https://www.lepoint.fr/politique/rss.xml",
        langue: "fr",
        secours: "site:lepoint.fr/politique"
      },
      { id: "publicsenat", nom: "Public S\xE9nat", url: "https://www.publicsenat.fr/rss.xml", langue: "fr" },
      { id: "politico-eu", nom: "Politico Europe", url: "https://www.politico.eu/feed/", langue: "en" }
    ]
  },
  {
    id: "international",
    nom: "International",
    description: "Le monde : conflits, diplomatie, Europe, \xC9tats-Unis\u2026",
    sources: [
      {
        id: "lemonde-international",
        nom: "Le Monde",
        url: "https://www.lemonde.fr/international/rss_full.xml",
        langue: "fr",
        secours: "site:lemonde.fr/international"
      },
      {
        id: "figaro-international",
        nom: "Le Figaro",
        url: "https://www.lefigaro.fr/rss/figaro_international.xml",
        langue: "fr",
        secours: "site:lefigaro.fr/international"
      },
      {
        id: "franceinfo-monde",
        nom: "franceinfo",
        url: "https://www.francetvinfo.fr/monde.rss",
        langue: "fr",
        secours: "site:francetvinfo.fr/monde"
      },
      { id: "france24", nom: "France 24", url: "https://www.france24.com/fr/rss", langue: "fr" },
      { id: "rfi", nom: "RFI", url: "https://www.rfi.fr/fr/rss", langue: "fr" },
      { id: "courrier-international", nom: "Courrier international", url: "https://www.courrierinternational.com/feed/all/rss.xml", langue: "fr" },
      {
        id: "bbc-world",
        nom: "BBC News",
        url: "https://feeds.bbci.co.uk/news/world/rss.xml",
        langue: "en",
        secours: "site:bbc.com/news/world"
      },
      {
        id: "guardian-world",
        nom: "The Guardian",
        url: "https://www.theguardian.com/world/rss",
        langue: "en",
        secours: "site:theguardian.com/world"
      },
      { id: "nyt-world", nom: "The New York Times", url: "https://rss.nytimes.com/services/xml/rss/nyt/World.xml", langue: "en" },
      { id: "aljazeera", nom: "Al Jazeera", url: "https://www.aljazeera.com/xml/rss/all.xml", langue: "en" }
    ]
  },
  {
    id: "economie",
    nom: "\xC9conomie",
    description: "Croissance, emploi, entreprises, budget et pouvoir d'achat",
    sources: [
      {
        id: "lesechos-economie",
        nom: "Les Echos",
        url: "https://services.lesechos.fr/rss/les-echos-economie.xml",
        langue: "fr",
        secours: "site:lesechos.fr/economie-france"
      },
      {
        id: "lemonde-economie",
        nom: "Le Monde",
        url: "https://www.lemonde.fr/economie/rss_full.xml",
        langue: "fr",
        secours: "site:lemonde.fr/economie"
      },
      {
        id: "figaro-economie",
        nom: "Le Figaro",
        url: "https://www.lefigaro.fr/rss/figaro_economie.xml",
        langue: "fr",
        secours: "site:lefigaro.fr/economie"
      },
      {
        id: "franceinfo-economie",
        nom: "franceinfo",
        url: "https://www.francetvinfo.fr/economie.rss",
        langue: "fr",
        secours: "site:francetvinfo.fr/economie"
      },
      {
        id: "bfm-business",
        nom: "BFM Business",
        url: "https://www.bfmtv.com/rss/economie/",
        langue: "fr",
        secours: "site:bfmtv.com/economie"
      },
      { id: "latribune", nom: "La Tribune", url: "https://www.latribune.fr/rss/homepage", langue: "fr" },
      { id: "challenges", nom: "Challenges", url: "https://www.challenges.fr/rss.xml", langue: "fr" },
      { id: "capital", nom: "Capital", url: "https://feed.prismamediadigital.com/v1/cap/rss", langue: "fr", secours: "site:capital.fr" },
      {
        id: "bbc-business",
        nom: "BBC News",
        url: "https://feeds.bbci.co.uk/news/business/rss.xml",
        langue: "en",
        secours: "site:bbc.com/news/business"
      },
      {
        id: "guardian-business",
        nom: "The Guardian",
        url: "https://www.theguardian.com/business/rss",
        langue: "en",
        secours: "site:theguardian.com/business"
      },
      { id: "ft", nom: "Financial Times", url: "https://www.ft.com/?format=rss", langue: "en" }
    ]
  },
  {
    id: "finance",
    nom: "Finance & Bourse",
    description: "March\xE9s, Bourse, banques, investisseurs et grandes fortunes",
    sources: [
      {
        id: "lesechos-finance",
        nom: "Les Echos",
        url: "https://services.lesechos.fr/rss/les-echos-finance-marches.xml",
        langue: "fr",
        secours: "site:lesechos.fr/finance-marches"
      },
      // Sans flux public connu : le relais cherche le flux annoncé par la page, sinon Google News.
      {
        id: "boursorama",
        nom: "Boursorama",
        url: "https://www.boursorama.com/bourse/actualites/",
        langue: "fr",
        secours: "site:boursorama.com/bourse/actualites"
      },
      { id: "investir", nom: "Investir", url: "https://investir.lesechos.fr/", langue: "fr", secours: "site:investir.lesechos.fr" },
      { id: "zonebourse", nom: "Zonebourse", url: "https://www.zonebourse.com/actualite-bourse/", langue: "fr", secours: "site:zonebourse.com" },
      { id: "cnbc", nom: "CNBC", url: "https://www.cnbc.com/id/10000664/device/rss/rss.html", langue: "en" },
      {
        id: "marketwatch",
        nom: "MarketWatch",
        url: "https://feeds.content.dowjones.io/public/rss/mw_topstories",
        langue: "en",
        secours: "site:marketwatch.com"
      },
      {
        id: "wsj-markets",
        nom: "The Wall Street Journal",
        url: "https://feeds.content.dowjones.io/public/rss/RSSMarketsMain",
        langue: "en",
        secours: "site:wsj.com"
      },
      { id: "yahoo-finance", nom: "Yahoo Finance", url: "https://finance.yahoo.com/news/rssindex", langue: "en" },
      { id: "reuters-business", nom: "Reuters", url: "https://www.reuters.com/business/", langue: "en", secours: "site:reuters.com/business" },
      { id: "reuters-markets", nom: "Reuters", url: "https://www.reuters.com/markets/", langue: "en", secours: "site:reuters.com/markets" }
    ]
  }
];
var DOMAINES_MODE = [
  // n°33 : ELLE a sa propre rubrique (demande d'Alix), lue directement par son
  // flux Mode officiel ; s'il se fige, Google News prend le relais.
  {
    id: "elle",
    nom: "ELLE",
    description: "Le magazine ELLE : tendances, silhouettes, shopping et looks des stars",
    sources: [
      {
        id: "elle-fr",
        nom: "Elle",
        url: "https://cdn-elle.ladmedia.fr/var/plain_site/storage/flux_rss/fluxMode.xml",
        langue: "fr",
        secours: "site:elle.fr mode",
        secoursSiVide: true
      }
    ]
  },
  {
    id: "createurs",
    nom: "D\xE9fil\xE9s & cr\xE9ateurs",
    description: "Collections, fashion weeks, maisons et directeurs artistiques",
    sources: [
      { id: "vogue-fr", nom: "Vogue France", url: "https://www.vogue.fr/feed/rss", langue: "fr", secours: "site:vogue.fr" },
      {
        id: "lemonde-mode",
        nom: "Le Monde",
        url: "https://www.lemonde.fr/m-mode/rss_full.xml",
        langue: "fr",
        secours: "site:lemonde.fr/m-mode"
      },
      { id: "numero", nom: "Num\xE9ro", url: "https://www.numero.com/fr/mode", langue: "fr", secours: "site:numero.com/fr/mode" },
      { id: "lofficiel", nom: "L'Officiel", url: "https://www.lofficiel.com/fashion", langue: "fr", secours: "site:lofficiel.com" },
      { id: "vogue-us", nom: "Vogue", url: "https://www.vogue.com/feed/rss", langue: "en", secours: "site:vogue.com/fashion" },
      {
        id: "guardian-fashion",
        nom: "The Guardian",
        url: "https://www.theguardian.com/fashion/rss",
        langue: "en",
        secours: "site:theguardian.com/fashion"
      },
      {
        id: "nyt-style",
        nom: "The New York Times",
        url: "https://rss.nytimes.com/services/xml/rss/nyt/FashionandStyle.xml",
        langue: "en",
        secours: "site:nytimes.com/section/style"
      },
      { id: "dazed", nom: "Dazed", url: "https://www.dazeddigital.com/rss", langue: "en", secours: "site:dazeddigital.com/fashion" }
    ]
  },
  {
    id: "business-mode",
    nom: "Business de la mode & luxe",
    description: "Groupes de luxe, marques, nominations, r\xE9sultats et distribution",
    sources: [
      {
        id: "fashionnetwork-fr",
        nom: "FashionNetwork",
        url: "https://fr.fashionnetwork.com/",
        langue: "fr",
        secours: "site:fr.fashionnetwork.com"
      },
      { id: "journal-du-luxe", nom: "Journal du Luxe", url: "https://journalduluxe.fr/feed/", langue: "fr", secours: "site:journalduluxe.fr" },
      // Page souvent refusée aux serveurs (HTTP 403) : secours par mot-clé, la
      // recherche par chemin (site:…/mode-luxe) ne renvoyait rien (n°31).
      // (Pas de commentaire DANS une source : emballer.py ne lirait plus son secours.)
      {
        id: "lesechos-luxe",
        nom: "Les Echos",
        url: "https://www.lesechos.fr/industrie-services/mode-luxe",
        langue: "fr",
        secours: "site:lesechos.fr luxe"
      },
      { id: "fashionunited-fr", nom: "FashionUnited", url: "https://fashionunited.fr/", langue: "fr", secours: "site:fashionunited.fr" },
      {
        id: "bof",
        nom: "The Business of Fashion",
        url: "https://www.businessoffashion.com/",
        langue: "en",
        secours: "site:businessoffashion.com"
      },
      { id: "wwd", nom: "WWD", url: "https://wwd.com/feed/", langue: "en", secours: "site:wwd.com" },
      { id: "vogue-business", nom: "Vogue Business", url: "https://www.voguebusiness.com/feed/rss", langue: "en", secours: "site:voguebusiness.com" },
      { id: "the-fashion-law", nom: "The Fashion Law", url: "https://www.thefashionlaw.com/feed/", langue: "en", secours: "site:thefashionlaw.com" }
    ]
  },
  {
    id: "tendances",
    nom: "Tendances & style",
    description: "Tendances, silhouettes, street style et beaut\xE9",
    sources: [
      { id: "madame-figaro", nom: "Madame Figaro", url: "https://madame.lefigaro.fr/style/", langue: "fr", secours: "site:madame.lefigaro.fr" },
      // n°31 : flux officiels de Marie Claire (l'ancienne page /mode/ renvoyait 404) ;
      // sa rubrique Beauté remplace Glamour (glamourparis.com n'existe plus).
      {
        id: "marie-claire",
        nom: "Marie Claire",
        url: "https://www.marieclaire.fr/rss/article/20012",
        langue: "fr",
        secours: "site:marieclaire.fr mode"
      },
      {
        id: "marie-claire-beaute",
        nom: "Marie Claire",
        url: "https://www.marieclaire.fr/rss/article/20004",
        langue: "fr",
        secours: "site:marieclaire.fr beaut\xE9"
      },
      { id: "harpers-bazaar", nom: "Harper's Bazaar", url: "https://www.harpersbazaar.com/rss/all.xml/", langue: "en", secours: "site:harpersbazaar.com" },
      { id: "elle-us", nom: "Elle US", url: "https://www.elle.com/rss/all.xml/", langue: "en", secours: "site:elle.com/fashion" },
      // Flux refusé aux serveurs : secours sur tout le site (ses articles ne sont pas sous /fashion, n°31).
      { id: "hypebeast", nom: "Hypebeast", url: "https://hypebeast.com/feed", langue: "en", secours: "site:hypebeast.com" },
      { id: "highsnobiety", nom: "Highsnobiety", url: "https://www.highsnobiety.com/feed/", langue: "en", secours: "site:highsnobiety.com" }
    ]
  }
];
var DOMAINES_DROIT = [
  {
    id: "actu-juridique",
    nom: "Actualit\xE9 du droit",
    description: "R\xE9formes, d\xE9cisions comment\xE9es, doctrine et m\xE9tiers du droit",
    sources: [
      {
        id: "dalloz-actualite",
        nom: "Dalloz Actualit\xE9",
        url: "https://www.dalloz-actualite.fr/",
        langue: "fr",
        secours: "site:dalloz-actualite.fr"
      },
      {
        id: "village-justice",
        nom: "Village de la Justice",
        url: "https://www.village-justice.com/",
        langue: "fr",
        secours: "site:village-justice.com"
      },
      { id: "petit-juriste", nom: "Le Petit Juriste", url: "https://www.lepetitjuriste.fr/feed/", langue: "fr", secours: "site:lepetitjuriste.fr" },
      { id: "actu-juridique", nom: "Actu-Juridique", url: "https://www.actu-juridique.fr/feed/", langue: "fr", secours: "site:actu-juridique.fr" },
      { id: "monde-du-droit", nom: "Le Monde du Droit", url: "https://www.lemondedudroit.fr/", langue: "fr", secours: "site:lemondedudroit.fr" },
      // n°31 : la rubrique Impôts du Monde (budget, fiscalité, jurisprudence
      // fiscale : son M1 de droit fiscal) remplace Décideurs Juridiques, qui
      // refusait le relais (HTTP 403) et n'avait aucun secours.
      {
        id: "lemonde-impots",
        nom: "Le Monde",
        url: "https://www.lemonde.fr/impots/rss_full.xml",
        langue: "fr",
        secours: "site:lemonde.fr imp\xF4ts"
      }
    ]
  },
  {
    id: "justice",
    nom: "Justice & proc\xE8s",
    description: "Proc\xE8s, enqu\xEAtes et d\xE9cisions de justice qui font l'actualit\xE9",
    sources: [
      {
        id: "lemonde-justice",
        nom: "Le Monde",
        url: "https://www.lemonde.fr/justice/rss_full.xml",
        langue: "fr",
        secours: "site:lemonde.fr/justice"
      },
      {
        id: "franceinfo-justice",
        nom: "franceinfo",
        url: "https://www.francetvinfo.fr/faits-divers/justice.rss",
        langue: "fr",
        secours: "site:francetvinfo.fr/faits-divers/justice"
      },
      {
        id: "liberation-justice",
        nom: "Lib\xE9ration",
        url: "https://www.liberation.fr/arc/outboundfeeds/rss-all/category/societe/police-justice/?outputType=xml",
        langue: "fr",
        secours: "site:liberation.fr/societe/police-justice"
      },
      {
        id: "20minutes-justice",
        nom: "20 Minutes",
        url: "https://www.20minutes.fr/feeds/rss-justice.xml",
        langue: "fr",
        secours: "site:20minutes.fr/justice"
      },
      { id: "guardian-law", nom: "The Guardian", url: "https://www.theguardian.com/law/rss", langue: "en", secours: "site:theguardian.com/law" },
      { id: "reuters-legal", nom: "Reuters", url: "https://www.reuters.com/legal/", langue: "en", secours: "site:reuters.com/legal" }
    ]
  },
  {
    id: "institutions",
    nom: "Hautes juridictions & Europe",
    description: "Conseil constitutionnel, Cour de cassation, Conseil d'\xC9tat, CEDH et CJUE",
    sources: [
      {
        id: "conseil-constitutionnel",
        nom: "Conseil constitutionnel",
        url: "https://www.conseil-constitutionnel.fr/",
        langue: "fr",
        secours: "Conseil constitutionnel d\xE9cision"
      },
      { id: "cour-cassation", nom: "Cour de cassation", url: "https://www.courdecassation.fr/", langue: "fr", secours: "Cour de cassation arr\xEAt" },
      { id: "conseil-etat", nom: "Conseil d'\xC9tat", url: "https://www.conseil-etat.fr/", langue: "fr", secours: "Conseil d'Etat d\xE9cision" },
      { id: "cedh", nom: "CEDH", url: "https://www.echr.coe.int/", langue: "fr", secours: "Cour europ\xE9enne des droits de l'homme" },
      { id: "cjue", nom: "CJUE", url: "https://curia.europa.eu/", langue: "fr", secours: "Cour de justice de l'Union europ\xE9enne" }
    ]
  }
];
var TOUS_LES_DOMAINES = [...DOMAINES, ...DOMAINES_GENERAUX, ...DOMAINES_MODE, ...DOMAINES_DROIT];
var DOMAINE_PAR_ID = Object.fromEntries(
  TOUS_LES_DOMAINES.map((domaine) => [domaine.id, domaine])
);
var DOMAINES_PAR_RUBRIQUE = {
  tech: DOMAINES,
  generale: DOMAINES_GENERAUX,
  mode: DOMAINES_MODE,
  droit: DOMAINES_DROIT
};
function domainesDe(rubrique) {
  return DOMAINES_PAR_RUBRIQUE[rubrique] ?? DOMAINES;
}

// src/lib/actualites-texte.ts
var parseur = null;
function texteBrut(valeur) {
  if (typeof valeur !== "string") return "";
  let texte = valeur;
  if (/[<&]/.test(texte)) {
    parseur ??= new DOMParser();
    texte = parseur.parseFromString(texte, "text/html").body.textContent ?? "";
  }
  return texte.replace(/\s+/g, " ").trim();
}
function lienExterne(valeur) {
  if (typeof valeur !== "string") return void 0;
  const brut = valeur.trim();
  if (!brut) return void 0;
  try {
    const url = new URL(brut);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : void 0;
  } catch {
    return void 0;
  }
}
function cleLien(lien) {
  try {
    const url = new URL(lien);
    url.hash = "";
    for (const cle of [...url.searchParams.keys()]) {
      if (cle.startsWith("utm_") || cle === "xtor" || cle === "at_medium" || cle === "at_campaign") url.searchParams.delete(cle);
    }
    return `${url.host.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}${url.search}`.toLowerCase();
  } catch {
    return lien.toLowerCase();
  }
}
var DATE_MIN = Date.UTC(2e3, 0, 1);
var DATE_HEURE = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(Z|[+-]\d{2}:?\d{2})?$/i;
function dateValide(valeur, maintenant = Date.now()) {
  if (typeof valeur !== "string" || !valeur.trim()) return void 0;
  const brut = valeur.trim();
  const iso = DATE_HEURE.exec(brut);
  const temps = Date.parse(iso ? `${iso[1]}T${iso[2]}${iso[3] ?? "Z"}` : brut);
  if (!Number.isFinite(temps) || temps < DATE_MIN) return void 0;
  return Math.min(temps, maintenant);
}
var PIEDS_DE_RESUME = [
  /The post .{0,300}? appeared first on .*$/i,
  /(?:L['’]article|Cet article) .{0,300}? est apparu en premier sur .*$/i,
  /\s*(?:Continue reading|Read more|Lire la suite|Lire l['’]article)\b.*$/i,
  /\s*\[(?:…|\.\.\.)\]\s*$/
];
function resumeCourt(texte, titre) {
  let resume = texte;
  for (const motif of PIEDS_DE_RESUME) resume = resume.replace(motif, "");
  resume = resume.trim();
  if (!resume || resume === titre) return "";
  if (resume.length > 280) resume = `${resume.slice(0, 277).replace(/\s+\S*$/, "")}\u2026`;
  return resume;
}
function titrePropre(titre) {
  return titre.replace(/^(?:Actualité|Actu|ZD Tech)\s*:\s*/i, "").trim();
}
function versArticle(item, source, domaine, maintenant = Date.now()) {
  const titre = titrePropre(texteBrut(item.title));
  if (!titre) return null;
  const liens = Array.isArray(item.links) ? item.links : [];
  const lien = lienExterne(item.primaryLink) ?? liens.map((valeur) => lienExterne(valeur)).find((valeur) => valeur !== void 0) ?? lienExterne(item.id);
  const date = dateValide(item.publishDate, maintenant) ?? dateValide(item.updatedOn, maintenant);
  const resume = resumeCourt(texteBrut(item.summary), titre);
  const categories = Array.isArray(item.categories) ? item.categories.map((categorie) => texteBrut(categorie).toLowerCase()).filter(Boolean).slice(0, 12) : [];
  const id = lien ? cleLien(lien) : `${source.id}:${typeof item.id === "string" && item.id ? item.id : titre}`;
  return { id, titre, lien, resume, date, categories, source, domaine };
}
function cleTitre(titre) {
  return titre.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}
function fusionnerArticles(listes) {
  const liens = /* @__PURE__ */ new Set();
  const titres = /* @__PURE__ */ new Set();
  const sortie = [];
  for (const liste of listes) {
    for (const article of liste ?? []) {
      const titre = cleTitre(article.titre);
      if (liens.has(article.id) || titres.has(titre)) continue;
      liens.add(article.id);
      titres.add(titre);
      sortie.push(article);
    }
  }
  return sortie.sort((a, b) => (b.date ?? 0) - (a.date ?? 0));
}
var MICROSOFT = /(?<![\p{L}\p{N}])(?:Microsoft|Copilot|Azure|Windows|Xbox|LinkedIn|GitHub|Bing|Nadella|Entra ID|Power BI|Dynamics 365|Office 365)(?![\p{L}\p{N}])/u;
function parleDeMicrosoft(article) {
  return MICROSOFT.test(article.titre);
}
function avecDomaineMicrosoft(articles, actif) {
  if (!actif) return [...articles];
  return articles.map(
    (article) => article.domaine !== "microsoft" && parleDeMicrosoft(article) ? { ...article, domaine: "microsoft" } : article
  );
}
var RUBRIQUES_BONS_PLANS = /bons? plans?|deals?|promos?|promotions?|black friday|sponsoris|guides? d['’]achat|comparatif/i;
var TITRE_BON_PLAN = new RegExp(
  [
    String.raw`\(-\s?\d{1,2}\s?%\)`,
    String.raw`\b(?:est|passe|tombe|chute|descend|baisse|revient) (?:à|sous la barre des|sous) \d[\d\s\u00a0.]*(?:,\d{1,2})?\s?€`,
    String.raw`\bperd \d[\d\s\u00a0.]*\s?€`,
    String.raw`(?:^|\s)à \d[\d\s\u00a0.]*(?:,\d{1,2})?\s?€\s*$`,
    String.raw`\bBlack Friday\b.*\sà \d[\d\s\u00a0.]*(?:,\d{1,2})?\s?€`,
    String.raw`\bmoins de \d[\d\s\u00a0.]*\s?€`,
    String.raw`\b(?:son |au )?prix le plus bas\b`,
    String.raw`\bmeilleurs? prix\b`,
    String.raw`^Black Friday\b`,
    String.raw`\bcasse (?:le|son) prix\b`,
    String.raw`\bprix (?:cassé|mini|fou|réduit|en baisse|plancher)(?!\p{L})`,
    String.raw`\bbons? plans?\b`,
    String.raw`\bcode promo\b`,
    String.raw`\ben promotion\b`,
    String.raw`\b(?:meilleures?|top \d+ des?) (?:offres|promos?|promotions|deals|bons plans)\b`,
    String.raw`\boffres? et promotions\b`,
    String.raw`\[sponso\]`,
    String.raw`\bsponsoris[ée]`
  ].join("|"),
  "iu"
);
function estBonPlan(article) {
  return TITRE_BON_PLAN.test(article.titre) || article.categories.some((categorie) => RUBRIQUES_BONS_PLANS.test(categorie));
}
var RUBRIQUES_CULTURE = /^(?:cin[ée]ma|s[ée]ries?|films?|culture geek|people|musique|jouets?|livres?|bd|mangas?|thriller|t[ée]l[ée]r[ée]alit[ée]|streaming vid[ée]o)$/i;
function estHorsSujet(article) {
  return article.domaine === "gadgets" && article.categories.some((categorie) => RUBRIQUES_CULTURE.test(categorie));
}
var JOUR_PARIS = new Intl.DateTimeFormat("fr-CA", {
  timeZone: "Europe/Paris",
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
});
var HEURE_PARIS = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" });
var JOUR_HEURE_PARIS = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Europe/Paris",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit"
});
var DATE_COMPLETE = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "full", timeStyle: "short" });
var JOUR_MOIS_PARIS = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "short" });
var JOUR_TITRE = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long" });
var RETARD_RELAIS_MS = 2 * 36e5;
function sansAccents(texte) {
  return texte.normalize("NFD").replace(new RegExp("\\p{Diacritic}", "gu"), "").toLowerCase();
}
var MOTS_VIDES = new Set(
  "le la les un une des du de d l et ou en au aux ce cet cette ces son sa ses leur leurs notre nos votre vos mon ma mes il elle ils elles on nous vous qui que quoi dont o\xF9 comment pourquoi quand quel quelle quels quelles voici voil\xE0 apr\xE8s avant avec pour par sur sous dans chez vers sans entre contre selon face plus moins tr\xE8s tout tous toute toutes nouveau nouvelle nouveaux nouvelles premier premi\xE8re dernier derni\xE8re est sont ont sera fait faire peut mais donc car si oui non pas ne enfin d\xE9j\xE0 encore alors aussi ici bient\xF4t test tests bon bons plan plans prix promo promos offre offres black friday cyber monday guide comparatif exclusif exclusive interview tribune vid\xE9o video podcast ia ai genai tech france fran\xE7ais fran\xE7aise europe monde world lundi mardi mercredi jeudi vendredi samedi dimanche janvier f\xE9vrier mars avril mai juin juillet ao\xFBt septembre octobre novembre d\xE9cembre the a an and or of to in on for with at by from as is are was were be been how why what when who which this that these those its it new first last more most your our their his her my we you they he she can could will would should may might vs top best deal deals here there now just about after before into over under up out not no yes get gets got says said report reports monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december".split(" ")
);
var MOT = /[\p{L}\p{N}][\p{L}\p{N}'’.+-]*/gu;
function motsDuTitre(titre) {
  const mots = [];
  for (const brut of titre.match(MOT) ?? []) {
    const mot = brut.replace(/^(?:qu|[cdjlmnst])['’]/i, "").replace(/['’]s$/i, "").replace(/[.'’+-]+$/, "");
    if (mot) mots.push(mot);
  }
  return mots;
}
function estSigle(mot) {
  return /^[\p{Lu}\p{N}]{2,6}$/u.test(mot) && new RegExp("\\p{Lu}", "u").test(mot);
}
function estNomPropre(mot) {
  return new RegExp("^\\p{Lu}[\\p{Ll}\\p{N}]", "u").test(mot) || new RegExp("^\\p{Ll}+\\p{Lu}", "u").test(mot) || new RegExp("^\\p{Lu}\\p{Ll}*\\p{Lu}", "u").test(mot);
}
function enTitreAnglais(mots) {
  const longs = mots.filter((mot) => mot.length > 3);
  if (longs.length < 4) return false;
  return longs.filter((mot) => new RegExp("^\\p{Lu}", "u").test(mot)).length / longs.length > 0.7;
}

// src/lib/actualites-tldr.ts
var FENETRE_TLDR = 24 * 36e5;
var NB_HISTOIRES = 8;
var NB_AUSSI = 6;
var MAX_PAR_DOMAINE = 3;
var SEUIL_MEME_HISTOIRE = 0.3;
var RESUME_MAX = 240;
var GENERIQUES = "intelligence artificielle artificial technologie technology numerique digital lance lancent lancer launch launche launched annonce annoncent announce announced devoile devoilent unveil unveiled presente present veut veulent want could would release released sort sortie arrive arrivent debarque pourrait pourraient va vont will peut peuvent can comment how pourquoi why voici here faire fait make made utiliser use using maintenant now desormais enfin bientot soon deux two trois three quatre four cinq five million monde world grand grande big gros grosse petit small vraiment really encore still toujours always jamais never selon according ete been avoir have has had etre sera seront etait was were tres very bien well ans annee year jour day semaine week mois month heure hour minute fois time nombre number partie part like than then also only even just still much many every all any some other another way aurait auraient serait seraient devrait devraient pourrait aurai serai derniere dernier info infos cette ceux celle celui leur dont ainsi donc tandis lors depuis jusqu jusque since until while during people gens";
var VIDES = /* @__PURE__ */ new Set([...[...MOTS_VIDES].map((mot) => sansAccents(mot)), ...GENERIQUES.split(" ")]);
var EQUIVALENTS = {
  valorisation: "valuation",
  milliard: "billion",
  puce: "chip",
  faille: "flaw",
  vulnerabilite: "flaw",
  vulnerability: "flaw",
  vulnerabilitie: "flaw",
  piratage: "hack",
  pirate: "hacker",
  hacked: "hack",
  hacking: "hack",
  cyberattaque: "attack",
  attaque: "attack",
  supermarche: "supermarket",
  frigo: "fridge",
  refrigerateur: "fridge",
  iranien: "iran",
  iranienne: "iran",
  iranian: "iran",
  chine: "china",
  pekin: "china",
  beijing: "china",
  chinoi: "china",
  chinoise: "china",
  chinese: "china",
  espion: "spy",
  espionne: "spy",
  espionnage: "spy",
  spying: "spy",
  scandale: "scandal",
  licenciement: "layoff",
  rachat: "acquisition",
  rachete: "acquisition",
  acquiert: "acquisition",
  acquire: "acquisition",
  buy: "acquisition",
  levee: "funding",
  leve: "funding",
  raise: "funding",
  adolescent: "teen",
  ado: "teen",
  teenager: "teen",
  mineur: "teen",
  application: "app",
  appli: "app",
  enfant: "child",
  children: "child",
  kid: "child",
  modele: "model",
  agentique: "agent",
  agentic: "agent",
  navigateur: "browser",
  smartphone: "phone",
  telephone: "phone",
  voiture: "car",
  electrique: "electric",
  donnee: "data",
  fuite: "leak",
  rancongiciel: "ransomware",
  amende: "fine",
  proce: "lawsuit",
  plainte: "lawsuit",
  reglementation: "regulation",
  interdire: "ban",
  interdiction: "ban",
  banned: "ban",
  algorithme: "algorithm",
  abonnement: "subscription",
  prix: "price",
  bulle: "bubble",
  pdg: "ceo",
  patron: "ceo",
  dirigeant: "ceo",
  fusee: "rocket",
  jeu: "game",
  jeux: "game",
  securite: "security",
  zeroday: "zeroday",
  // Marketing, commerce et entreprise (sources françaises et anglaises).
  publicite: "ads",
  publicitaire: "ads",
  pub: "ads",
  advertising: "ads",
  annonceur: "advertiser",
  createur: "creator",
  influenceur: "influencer",
  revenu: "revenue",
  magasin: "store",
  boutique: "store",
  enseigne: "retailer",
  distributeur: "retailer",
  hypermarche: "hypermarket",
  chariot: "cart",
  panier: "cart",
  livraison: "delivery",
  paiement: "payment",
  banque: "bank",
  emploi: "job",
  salarie: "employee",
  employe: "employee",
  partenariat: "partnership",
  investissement: "investment",
  investit: "investment",
  invest: "investment",
  breach: "leak"
};
var EXPRESSIONS = [
  [/\b(?:introduction|entree) en bourse\b/g, " ipo "],
  [/\bzero[\s-]?days?\b/g, " zeroday "],
  [/\bmises? a jour\b/g, " update "],
  [/\breseaux? soci(?:al|aux)\b/g, " socialmedia "],
  [/\bsocial (?:media|networks?)\b/g, " socialmedia "]
];
function singulier(mot) {
  if (/\d/.test(mot) || mot.length <= 4) return mot;
  return mot.endsWith("s") && !mot.endsWith("ss") ? mot.slice(0, -1) : mot;
}
function motsCles(texte, max = Number.POSITIVE_INFINITY) {
  let propre = sansAccents(texte).replace(/['’`]/g, " ");
  for (const [motif, remplacement] of EXPRESSIONS) propre = propre.replace(motif, remplacement);
  const vus = /* @__PURE__ */ new Set();
  for (const brut of propre.match(/[a-z0-9][a-z0-9.+-]*/g) ?? []) {
    const nettoye = brut.replace(/[.+-]+$/, "");
    if (nettoye.length < 2 || VIDES.has(nettoye)) continue;
    if (/^[\d.,]+$/.test(nettoye) && !/^\d+\.\d+$/.test(nettoye)) continue;
    const singulierMot = singulier(nettoye);
    const mot = EQUIVALENTS[singulierMot] ?? EQUIVALENTS[nettoye] ?? singulierMot;
    if (VIDES.has(mot)) continue;
    vus.add(mot);
    if (vus.size >= max) break;
  }
  return [...vus];
}
var MOTS_RESUME_MAX = 40;
function nomsPropresVus(articles) {
  const noms = /* @__PURE__ */ new Set();
  for (const article of articles) {
    const mots = motsDuTitre(article.titre);
    if (enTitreAnglais(mots)) continue;
    mots.slice(1).forEach((mot) => {
      if (estNomPropre(mot)) noms.add(mot);
    });
  }
  return noms;
}
var MOT_TITRE = /[\p{L}\p{N}][\p{L}\p{N}'’.+-]*/gu;
var CLES_DU_MOT = /* @__PURE__ */ new Map();
function clesDuMot(mot) {
  let cles = CLES_DU_MOT.get(mot);
  if (!cles) {
    cles = motsCles(mot);
    if (CLES_DU_MOT.size > 5e3) CLES_DU_MOT.clear();
    CLES_DU_MOT.set(mot, cles);
  }
  return cles;
}
function empreinte(article, nomsPropres) {
  const anglais = enTitreAnglais(motsDuTitre(article.titre));
  const entites = /* @__PURE__ */ new Set();
  const paires = /* @__PURE__ */ new Set();
  let precedent = null;
  let position = 0;
  for (const correspondance of article.titre.matchAll(MOT_TITRE)) {
    const debut = correspondance.index;
    const mot = correspondance[0].replace(/^(?:qu|[cdjlmnst])['’]/i, "").replace(/['’]s$/i, "").replace(/[.'’+-]+$/, "");
    if (!mot) continue;
    const fiable = estSigle(mot) || new RegExp("\\p{Ll}\\p{Lu}", "u").test(mot) || new RegExp("\\p{N}", "u").test(mot) && new RegExp("\\p{L}", "u").test(mot);
    const nomPropre = estNomPropre(mot) && (anglais || position === 0 ? nomsPropres.has(mot) : true);
    position += 1;
    const cles = fiable || nomPropre ? clesDuMot(mot) : [];
    for (const cle2 of cles) entites.add(cle2);
    const cle = cles.length === 1 ? cles[0] : null;
    if (cle && precedent && /^\s+$/.test(article.titre.slice(precedent.fin, debut))) paires.add(`${precedent.cle} ${cle}`);
    precedent = cle ? { cle, fin: debut + correspondance[0].length } : null;
  }
  return {
    titre: new Set(motsCles(article.titre)),
    resume: new Set(motsCles(article.resume, MOTS_RESUME_MAX)),
    entites,
    paires
  };
}
var SANS_ANCRAGE = new Set(
  "microsoft window google apple iphone ipad ios mac macos android samsung galaxy meta facebook instagram whatsapp amazon aws openai chatgpt gpt anthropic claude gemini nvidia copilot azure linkedin github xbox bing office tiktok youtube twitter tesla intel amd qualcomm pc app phone ordinateur computer laptop photo ecran screen video electric car tool outil update flaw hack hacker attack breach leak data model agent chip price security cloud game user utilisateur service plateforme platform site web internet reseau network compte account entreprise company startup client customer marche market produit product fonction feature version mode option systeme system logiciel software appareil device cree creer create".split(" ")
);
var SANS_ANCRAGE_GENERAL = /* @__PURE__ */ new Set([
  ...SANS_ANCRAGE,
  ...motsCles(
    "Emmanuel Macron Donald Trump Marine Le Pen Jordan Bardella Jean-Luc M\xE9lenchon Vladimir Poutine Putin Volodymyr Zelensky Benyamin Benjamin Netanyahou Netanyahu Xi Jinping Joe Biden Elon Musk Ursula von der Leyen France fran\xE7ais fran\xE7aise pr\xE9sident pr\xE9sidente gouvernement ministre Premier \xC9tat \xC9tats-Unis USA am\xE9ricain am\xE9ricaine Europe europ\xE9en europ\xE9enne UE Bruxelles Paris Assembl\xE9e S\xE9nat d\xE9put\xE9 d\xE9put\xE9s parti Bourse CAC Wall Street dollar euro taux prix guerre Ukraine Russie Isra\xEBl Gaza Chine P\xE9kin Washington Londres police justice tribunal mort morts victime victimes d\xE9c\xE8s"
  )
]);
var SANS_ANCRAGE_MODE = /* @__PURE__ */ new Set([
  ...SANS_ANCRAGE,
  ...motsCles(
    "Chanel Dior Louis Vuitton Gucci Prada Herm\xE8s Saint Laurent Balenciaga Valentino Fendi Celine Loewe Miu Miu Jacquemus Givenchy Versace Burberry Bottega Veneta Chlo\xE9 Schiaparelli Mugler LVMH Kering Richemont Zara H&M Shein Uniqlo Fashion Week d\xE9fil\xE9 d\xE9fil\xE9s collection collections mode luxe tendance tendances look looks robe robes sac sacs Paris Milan Londres London New York printemps \xE9t\xE9 automne hiver"
  )
]);
var SANS_ANCRAGE_DROIT = /* @__PURE__ */ new Set([
  ...SANS_ANCRAGE_GENERAL,
  ...motsCles(
    "Cour cassation Conseil \xC9tat constitutionnel CEDH CJUE tribunal tribunaux proc\xE8s juge juges avocat avocats loi lois d\xE9cision d\xE9cisions arr\xEAt arr\xEAts justice droit droits juridique juridiques parquet procureur"
  )
]);
var SANS_ANCRAGE_PAR_RUBRIQUE = {
  tech: SANS_ANCRAGE,
  generale: SANS_ANCRAGE_GENERAL,
  mode: SANS_ANCRAGE_MODE,
  droit: SANS_ANCRAGE_DROIT
};
var REVUE_DE_PRESSE = /^(?:zdnet morning|brands briefing|the download|morning brief|en bref)\b/i;
function comparateur(articles, rubrique = "tech") {
  const sansAncrage = SANS_ANCRAGE_PAR_RUBRIQUE[rubrique] ?? SANS_ANCRAGE;
  const nomsPropres = nomsPropresVus(articles);
  const empreintes = articles.map((article) => empreinte(article, nomsPropres));
  const presence = /* @__PURE__ */ new Map();
  for (const { titre, resume, paires } of empreintes) {
    for (const mot of /* @__PURE__ */ new Set([...titre, ...resume, ...paires])) presence.set(mot, (presence.get(mot) ?? 0) + 1);
  }
  const total = articles.length;
  const idf = (mot) => Math.log((total + 1) / (presence.get(mot) ?? 1));
  const poids = (mot, a, b) => idf(mot) * (a.entites.has(mot) || b?.entites.has(mot) ? 1.5 : 1);
  const masses = empreintes.map(
    (e) => [...e.titre].reduce((somme, mot) => somme + ((presence.get(mot) ?? 0) >= 2 ? poids(mot, e) : 0), 0)
  );
  const parTitre = /* @__PURE__ */ new Map();
  empreintes.forEach((e, index) => {
    for (const mot of e.titre) {
      const liste = parTitre.get(mot);
      if (liste) liste.push(index);
      else parTitre.set(mot, [index]);
    }
  });
  const vues = /* @__PURE__ */ new Set();
  const candidats = [];
  empreintes.forEach((e, i) => {
    for (const mot of /* @__PURE__ */ new Set([...e.titre, ...e.resume])) {
      for (const j of parTitre.get(mot) ?? []) {
        if (j === i) continue;
        const [petit, grand] = i < j ? [i, j] : [j, i];
        const cle = petit * total + grand;
        if (vues.has(cle)) continue;
        vues.add(cle);
        candidats.push([petit, grand]);
      }
    }
  });
  const comparer = (i, j) => {
    const a = empreintes[i];
    const b = empreintes[j];
    let indices = 0;
    let partages = 0;
    let entites = 0;
    let ancre = false;
    let titresLies = false;
    const mots = [];
    for (const mot of a.titre) {
      if (b.titre.has(mot)) {
        indices += poids(mot, a, b);
        partages += 1;
        mots.push(mot);
        const nomPropre = a.entites.has(mot) || b.entites.has(mot);
        if (nomPropre) entites += 1;
        if (!sansAncrage.has(mot)) ancre = true;
        if (!sansAncrage.has(mot)) titresLies = true;
      } else if (b.resume.has(mot)) {
        indices += 0.5 * poids(mot, a, b);
        partages += 0.5;
        mots.push(`(${mot})`);
        if (a.entites.has(mot)) entites += 1;
        if (!sansAncrage.has(mot)) ancre = true;
      }
    }
    for (const mot of b.titre) {
      if (!a.titre.has(mot) && a.resume.has(mot)) {
        indices += 0.5 * poids(mot, a, b);
        partages += 0.5;
        mots.push(`(${mot})`);
        if (b.entites.has(mot)) entites += 1;
        if (!sansAncrage.has(mot)) ancre = true;
      }
    }
    for (const paire of a.paires) {
      if (b.paires.has(paire)) {
        indices += 1.5 * idf(paire);
        if (rubrique === "tech" || !paire.split(" ").some((mot) => sansAncrage.has(mot))) {
          ancre = true;
          titresLies = true;
        }
        mots.push(`[${paire}]`);
      }
    }
    const masse = Math.min(masses[i], masses[j]);
    return {
      similarite: masse > 0 ? indices / masse : 0,
      // Il faut un nom propre en commun et au moins un mot distinctif commun aux deux titres
      // (pas seulement au résumé, ni seulement « Microsoft » ou « iPhone »).
      lie: partages >= 2 && entites > 0 && ancre && titresLies,
      mots
    };
  };
  return { comparer, candidats };
}
function memeHistoire(rapprochement) {
  return rapprochement.lie && rapprochement.similarite >= SEUIL_MEME_HISTOIRE;
}
function regrouper(articles, rubrique) {
  const { comparer, candidats } = comparateur(articles, rubrique);
  const parent = articles.map((_, index) => index);
  const racine = (index) => {
    let courant = index;
    while (parent[courant] !== courant) {
      parent[courant] = parent[parent[courant]];
      courant = parent[courant];
    }
    return courant;
  };
  const revue = articles.map((article) => REVUE_DE_PRESSE.test(article.titre));
  const proches = /* @__PURE__ */ new Map();
  for (const [i, j] of candidats) {
    if (revue[i] || revue[j]) continue;
    const rapprochement = comparer(i, j);
    if (rapprochement.similarite > 0) proches.set(`${i}:${j}`, Math.min(1, rapprochement.similarite));
    if (!memeHistoire(rapprochement)) continue;
    const [ri, rj] = [racine(i), racine(j)];
    if (ri !== rj) parent[rj] = ri;
  }
  const groupes = /* @__PURE__ */ new Map();
  articles.forEach((_, index) => {
    const cle = racine(index);
    const membres = groupes.get(cle);
    if (membres) membres.push(index);
    else groupes.set(cle, [index]);
  });
  return [...groupes.values()].map((membres) => ({
    articles: membres.map((index) => articles[index]),
    centralites: membres.map((index) => {
      if (membres.length < 2) return 0;
      const somme = membres.reduce(
        (total, autre) => total + (autre === index ? 0 : proches.get(`${Math.min(index, autre)}:${Math.max(index, autre)}`) ?? 0),
        0
      );
      return somme / (membres.length - 1);
    })
  }));
}
var POIDS_DOMAINE = {
  microsoft: 1.5,
  ia: 1,
  retail: 1,
  startups: 0.5,
  cyber: 0.5,
  marketing: 0.5,
  cloud: 0.25,
  gadgets: -1,
  // Actualités générales : la politique et la finance d'abord (demande de Samy).
  politique: 1,
  finance: 1,
  international: 0.75,
  economie: 0.75,
  une: 0.25,
  // Actualités mode et juridique (espace d'Alix).
  elle: 0.75,
  createurs: 1,
  "business-mode": 1,
  tendances: 0.5,
  institutions: 1.5,
  "actu-juridique": 1,
  justice: 0.75
};
var SOURCES_OFFICIELLES = /* @__PURE__ */ new Set(["ms-source", "ms-blog"]);
var FAIT_MARQUANT = new RegExp(
  [
    String.raw`\b(?:ipo|introduction en bourse|entr[ée]e en bourse|valorisation|valuation)\b`,
    String.raw`\b(?:rach[eè]te|rachat|acquiert|acquisition|acquires?|buys?|merger|fusion)\b`,
    String.raw`\b(?:l[eè]ve|lev[ée]e de fonds|raises?|funding|financement)\b`,
    String.raw`\b(?:lance|launche?s?|d[ée]voile|unveils?|releases?|annonce|announces?|sort|d[ée]ploie|rolls? out|d[ée]barque|s['’]implante|arrive en france)\b`,
    String.raw`\b(?:faille|flaws?|vuln[ée]rabilit|zero[- ]?day|ransomware|ran[çc]ongiciel|cyberattaque|piratage|hack|breach|fuite)`,
    String.raw`\b(?:amende|sanction|fines?d?|antitrust|proc[èe]s|lawsuit|plainte|enqu[êe]te|probe|cnil|commission europ[ée]enne|ai act|dma|dsa)\b`,
    String.raw`\b(?:loi|projet de loi|r[ée]glement|regulat|interdi|ban)\w*`,
    String.raw`\b(?:licenci|layoffs?|suppressions? de postes|plan social|faillite|bankruptcy|redressement)\w*`,
    String.raw`\b(?:r[ée]sultats|chiffre d['’]affaires|earnings|revenue|b[ée]n[ée]fice)\b`,
    String.raw`\b(?:pdg|ceo|nouveau patron|d[ée]missionne|steps down|scandale?|scandal)\b`
  ].join("|"),
  "iu"
);
var PAS_UNE_NOUVELLE = new RegExp(
  [
    String.raw`^(?:test|essai|prise en main|hands-on|review|tuto|tutoriel|guide|quiz|podcast|vid[ée]o|tribune|opinion|interview|newsletter)\b`,
    String.raw`\b(?:comment (?:choisir|faire|bien)|how to|lequel choisir|which .{0,40} to buy|vs\.?|versus|comparatif|meilleur(?:e)?s? .{0,30} (?:du moment|de l['’]ann[ée]e)|top \d+)\b`,
    String.raw`\b(?:zdnet morning|brands briefing|the week in|this week in|en bref|morning brief|weekly)\b`,
    String.raw`\b(?:astuces?|tips|conseils)\b`
  ].join("|"),
  "iu"
);
var FAIT_MARQUANT_GENERAL = new RegExp(
  [
    String.raw`\b(?:mort|morte|meurt|d[ée]c[èe]s|d[ée]c[ée]d[ée]e?|s['’][ée]teint|dies|died|death|obs[èe]ques|hommage)\b`,
    String.raw`\b(?:[ée]lection|[ée]lu|[ée]lue|scrutin|vote|votes|r[ée]f[ée]rendum|sondage|primaire|candidat|candidate|elected)\b`,
    String.raw`\b(?:gouvernement|premier ministre|remaniement|d[ée]mission|d[ée]missionne|nomm[ée]e?|motion de censure|49[.,]3|dissolution|resigns?)\b`,
    String.raw`\b(?:attentat|attaque|explosion|fusillade|s[ée]isme|tremblement de terre|ouragan|cyclone|inondations?|incendie|crash|earthquake|hurricane)\b`,
    String.raw`\b(?:guerre|cessez-le-feu|frappes?|offensive|invasion|otage|sanctions?|ceasefire|strikes?)\b`,
    String.raw`\b(?:accord|sommet|trait[ée]|n[ée]gociations?|summit|deal|agreement)\b`,
    String.raw`\b(?:gr[èe]ve|manifestation|mobilisation|blocage)\b`,
    String.raw`\b(?:budget|loi de finances|r[ée]forme|projet de loi|retraites?|imp[ôo]ts?|taxe)\b`,
    String.raw`\b(?:bourse|cac 40|wall street|krach|record|chute|plonge|s['’]envole|taux|bce|fed|inflation|ch[ôo]mage|pib|r[ée]cession|faillite|rachat|fusion|ipo)\b`
  ].join("|"),
  "iu"
);
var FAIT_MARQUANT_MODE = new RegExp(
  [
    String.raw`\b(?:nomm[ée]e?|directeur artistique|directrice artistique|creative director|quitte|d[ée]part|succ[èe]de|appointed|steps down|exits?)\b`,
    String.raw`\b(?:rach[èe]te|rachat|acquisition|acquiert|fusion|chiffre d['’]affaires|r[ée]sultats|ventes|revenue|sales|profit|faillite|redressement)\b`,
    String.raw`\b(?:d[ée]fil[ée]|haute couture|fashion week|premi[èe]re collection|debut collection|runway|show)\b`,
    String.raw`\b(?:contrefa[çc]on|proc[èe]s|condamn[ée]e?|plainte|lawsuit|sues?|counterfeit|trademark|marque d[ée]pos[ée]e)\b`,
    String.raw`\b(?:mort|meurt|d[ée]c[èe]s|s['’][ée]teint|dies|died|hommage)\b`
  ].join("|"),
  "iu"
);
var FAIT_MARQUANT_DROIT = new RegExp(
  [
    String.raw`\b(?:d[ée]cision|arr[êe]t|censure|censur[ée]e?|qpc|avis|jurisprudence|revirement|ruling|judgment|verdict)\b`,
    String.raw`\b(?:condamn[ée]e?|relax[ée]e?|acquitt[ée]e?|mis(?:e)? en examen|garde à vue|proc[èe]s|r[ée]quisitoire|jugement|appel|pourvoi)\b`,
    String.raw`\b(?:loi|projet de loi|proposition de loi|d[ée]cret|ordonnance|r[ée]forme|directive|r[èe]glement|promulgu[ée]e?)\b`
  ].join("|"),
  "iu"
);
var FAIT_MARQUANT_PAR_RUBRIQUE = {
  tech: FAIT_MARQUANT,
  generale: FAIT_MARQUANT_GENERAL,
  mode: FAIT_MARQUANT_MODE,
  droit: FAIT_MARQUANT_DROIT
};
var FRANCE = /\b(?:France|français(?:e|es)?|French|Paris|Hexagone|CNIL|Arcom|Bercy|Élysée)\b/u;
function heures(ms) {
  return ms / 36e5;
}
function domaineDominant(articles) {
  const comptes = /* @__PURE__ */ new Map();
  for (const article of articles) comptes.set(article.domaine, (comptes.get(article.domaine) ?? 0) + 1);
  if (comptes.size > 1) comptes.delete("gadgets");
  if (comptes.size > 1) comptes.delete("une");
  let meilleur = articles[0].domaine;
  let valeur = Number.NEGATIVE_INFINITY;
  for (const [domaine, nombre] of comptes) {
    const note = nombre + POIDS_DOMAINE[domaine] / 10;
    if (note > valeur) {
      valeur = note;
      meilleur = domaine;
    }
  }
  return meilleur;
}
function estPasUneNouvelle(titre) {
  return PAS_UNE_NOUVELLE.test(titre) || /\?\s*$/.test(titre);
}
function noteHistoire(articles, domaine, maintenant, rubrique) {
  const sources = new Set(articles.map((article) => article.source.nom));
  const langues = new Set(articles.map((article) => article.source.langue));
  const extra = sources.size - 1;
  let note = 2.5 * Math.min(extra, 3) + Math.max(0, extra - 3);
  if (langues.size > 1) note += 1;
  note += POIDS_DOMAINE[domaine];
  if (articles.some((article) => SOURCES_OFFICIELLES.has(article.source.id))) note += 1;
  const titres = articles.map((article) => article.titre);
  if (titres.some((titre) => (FAIT_MARQUANT_PAR_RUBRIQUE[rubrique] ?? FAIT_MARQUANT).test(titre))) note += 0.75;
  if (titres.some((titre) => FRANCE.test(titre))) note += 0.5;
  if (titres.every((titre) => estPasUneNouvelle(titre))) note -= 2;
  if (articles.every((article) => !article.resume)) note -= 1;
  const plusRecent = Math.max(...articles.map((article) => article.date ?? 0));
  note -= 0.08 * Math.max(0, heures(maintenant - plusRecent));
  return Math.round(note * 100) / 100;
}
function qualite(article) {
  let note = 0;
  if (article.source.langue === "fr") note += 1.5;
  if (article.resume.length >= 80) note += 1.5;
  else if (article.resume) note += 0.5;
  if (estPasUneNouvelle(article.titre)) note -= 2.5;
  if (SOURCES_OFFICIELLES.has(article.source.id)) note += 0.5;
  if (article.titre.length > 150) note -= 0.5;
  return note;
}
function phrasesCompletes(texte, max = RESUME_MAX) {
  const propre = texte.replace(/\s+/g, " ").trim();
  if (propre.length <= max) return propre;
  const phrases = propre.match(/[^.!?…]+(?:[.!?…]+["»”’)]*\s*|$)/g) ?? [propre];
  let sortie = "";
  for (const phrase of phrases) {
    if ((sortie + phrase).trim().length > max) break;
    sortie += phrase;
  }
  sortie = sortie.trim();
  if (sortie.length >= 60) return sortie;
  return `${propre.slice(0, max - 1).replace(/[\s,;:–-]+\S*$/, "")}\u2026`;
}
function versHistoire({ articles, centralites }, maintenant, rubrique) {
  const notes = new Map(articles.map((article, index) => [article, qualite(article) + 2 * centralites[index]]));
  const tries = [...articles].sort(
    (a, b) => (notes.get(b) ?? 0) - (notes.get(a) ?? 0) || (b.date ?? 0) - (a.date ?? 0)
  );
  const principal = tries[0];
  const sources = [];
  for (const article of tries) if (!sources.some((source) => source.nom === article.source.nom)) sources.push(article.source);
  const domaine = domaineDominant(articles);
  const avecResume = (principal.resume ? principal : void 0) ?? tries.find((article) => article.resume && article.source.langue === principal.source.langue);
  return {
    id: principal.id,
    principal,
    articles: [principal, ...tries.slice(1).sort((a, b) => (b.date ?? 0) - (a.date ?? 0))],
    sources,
    domaine,
    date: Math.max(...articles.map((article) => article.date ?? 0)),
    score: noteHistoire(articles, domaine, maintenant, rubrique),
    resume: avecResume ? phrasesCompletes(avecResume.resume) : ""
  };
}
function histoiresDuJour(articles, maintenant, rubrique = "tech") {
  const recents = articles.filter((article) => article.date !== void 0 && article.date >= maintenant - FENETRE_TLDR).sort((a, b) => (b.date ?? 0) - (a.date ?? 0));
  return regrouper(recents, rubrique).map((groupe) => versHistoire(groupe, maintenant, rubrique)).sort((a, b) => b.score - a.score || b.date - a.date);
}
var DOMAINES_PRIORITAIRES = {
  tech: ["microsoft", "retail"],
  // Espace d'Alix : la politique et l'international d'abord (Bourse masquée par défaut).
  generale: ESPACE_ACTIF === "alix" ? ["politique", "international", "economie"] : ["politique", "finance", "economie", "international"],
  mode: ["createurs", "business-mode", "elle", "tendances"],
  droit: ["institutions", "actu-juridique", "justice"]
};
function tldrDuJour(articles, maintenant, options = {}) {
  const nombre = options.nombre ?? NB_HISTOIRES;
  const rubrique = options.rubrique ?? "tech";
  const histoires = histoiresDuJour(articles, maintenant, rubrique);
  const choisies = [];
  const parDomaine = /* @__PURE__ */ new Map();
  for (const histoire of histoires) {
    if (choisies.length >= nombre) break;
    if ((parDomaine.get(histoire.domaine) ?? 0) >= MAX_PAR_DOMAINE) continue;
    choisies.push(histoire);
    parDomaine.set(histoire.domaine, (parDomaine.get(histoire.domaine) ?? 0) + 1);
  }
  const candidates = histoires.filter(
    (histoire) => !choisies.includes(histoire) && histoire.score > 0 && histoire.principal.lien !== void 0 && !estPasUneNouvelle(histoire.principal.titre)
  );
  const aussi = [];
  const domainesAussi = /* @__PURE__ */ new Set();
  const ajouter = (histoire) => {
    if (!histoire || aussi.length >= (options.aussi ?? NB_AUSSI) || domainesAussi.has(histoire.domaine)) return;
    aussi.push(histoire);
    domainesAussi.add(histoire.domaine);
  };
  for (const domaine of DOMAINES_PRIORITAIRES[rubrique]) ajouter(candidates.find((histoire) => histoire.domaine === domaine));
  for (const histoire of candidates) ajouter(histoire);
  return {
    histoires: choisies,
    aussi,
    examines: histoires.reduce((total, histoire) => total + histoire.articles.length, 0)
  };
}

// src/lib/relais-tldr.ts
function estObjet(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function tldrPourNotification(flux, rubrique, urls, maintenant, { nombre = 2, francais = false } = {}) {
  if (!estObjet(flux)) return [];
  const voulues = new Set(urls);
  const listes = [];
  let microsoft = false;
  for (const domaine of domainesDe(rubrique)) {
    for (const source of domaine.sources) {
      if (!voulues.has(source.url)) continue;
      if (domaine.id === "microsoft") microsoft = true;
      const entree = flux[source.url];
      if (!estObjet(entree) || entree.ok !== true || !Array.isArray(entree.items)) continue;
      const articles = [];
      for (const item of entree.items) {
        if (!estObjet(item)) continue;
        const article = versArticle(item, source, domaine.id, maintenant);
        if (article) articles.push(article);
      }
      listes.push(articles);
    }
  }
  const retenus = avecDomaineMicrosoft(fusionnerArticles(listes), rubrique === "tech" && microsoft).filter(
    (article) => !estHorsSujet(article) && !estBonPlan(article)
  );
  const infos = [];
  for (const histoire of tldrDuJour(retenus, maintenant, { rubrique }).histoires) {
    if (infos.length >= nombre) break;
    const principal = francais ? histoire.articles.find((article) => article.source.langue === "fr") : histoire.principal;
    if (!principal) continue;
    const autres = histoire.sources.map((source) => source.nom).filter((nom) => nom !== principal.source.nom);
    infos.push({ titre: principal.titre, sources: [principal.source.nom, ...autres], langue: principal.source.langue });
  }
  return infos;
}
export {
  tldrPourNotification
};
