const LEVELS = ['A1', 'A2', 'B1', 'B2'];

const FOCUSES = {
  travel:  { label: 'Reizen',            desc: 'Route vragen, tickets, onderweg' },
  chat:    { label: 'Dagelijks gesprek', desc: 'Begroetingen, vrienden, small talk' },
  food:    { label: 'Eten & cultuur',    desc: 'Cafés, restaurants, tradities' },
  grammar: { label: 'Grammatica',        desc: 'Eerst structuur, extra werkwoordoefening' }
};

// Nederlandse uitleg per zin-id (valt terug op de Engelse note).
const NOTES_NL = {
  1: "«Scusi» is de beleefdheidsvorm (Lei) – perfect voor vreemden. Tegen vrienden of kinderen zeg je «Scusa» (tu).",
  2: "«Come stai?» is informeel (tu). Tegen ouderen of vreemden zeg je «Come sta?» (Lei). «Come va?» is de ontspannen alledaagse variant.",
  3: "«Vorrei» (ik zou graag) is de beleefde manier om te bestellen – «Voglio» (ik wil) klinkt bot. Aan de bar zeggen Italianen gewoon «Un caffè, per favore».",
  4: "Letterlijk «ik noem mezelf Anna» (wederkerend werkwoord chiamarsi). Vertaal niet woord voor woord: «mijn naam» wordt hier niet gebruikt.",
  5: "Italianen zetten het vraagwoord in gesproken taal vaak achteraan. Bestemmingen krijgen «per» (richting): «un biglietto per Firenze».",
  6: "Je moet meestal zelf om de rekening vragen – de ober brengt hem niet uit zichzelf. Een klein «coperto» (couvert) is normaal en fooi is optioneel.",
  7: "«Ci vediamo» betekent letterlijk «we zien elkaar» – wederkerend gebruik, heel gebruikelijk om af te spreken.",
  8: "Passato prossimo = hulpwerkwoord (avere/essere) + voltooid deelwoord. De meeste werkwoorden gebruiken «avere»; bewegingswerkwoorden zoals «andare» gebruiken «essere».",
  9: "De conditionalis is extra beleefd. Dit is de tu-vorm; tegen een vreemde zeg je «Saprebbe dirmi…» (Lei).",
  10: "Een idioom: letterlijk «ik zie het uur niet». Vertaal «kan niet wachten» nooit woord voor woord.",
  11: "«della» = di + la. Bijvoeglijke naamwoorden van herkomst (romana) schrijf je met kleine letter en ze komen overeen met het zelfstandig naamwoord (cucina → romana).",
  12: "Imperfetto (ero, andavo) beschrijft gewoontes en achtergronden in het verleden – de «vroeger deed ik»-tijd.",
  13: "Hypothetisch «als»: congiuntivo imperfetto (avessi) in de als-zin + condizionale (viaggerei) in de hoofdzin.",
  14: "De infinitief werkt als zelfstandig naamwoord en onderwerp (Mangiare…). «Fuori» = buiten, dus «mangiare fuori» = uit eten gaan.",
  15: "Volledig formeel (Lei + conditionalis). Italianen zeggen vaak gewoon «Scusi, per andare al museo?» – kort en natuurlijk.",
  16: "«Pensare che» + congiuntivo (sia). Na meningswerkwoorden vraagt het Italiaans de aanvoegende wijs; «che» kan wegvallen na «credo»."
};

// Practice phrases. alt = natural/idiomatic alternative.
const SEED_PHRASES = [
  { id: 1, level: 'A1', focus: 'travel', it: "Scusi, dov'è la stazione?",
    en: 'Excuse me, where is the station?', nl: 'Pardon, waar is het station?',
    alt: "Mi scusi, sa dov'è la stazione?",
    note: "«Scusi» is the formal (Lei) form – perfect for strangers. With friends or kids say «Scusa» (tu)." },
  { id: 2, level: 'A1', focus: 'chat', it: 'Come stai?',
    en: 'How are you?', nl: 'Hoe gaat het met je?',
    alt: 'Come va?',
    note: "«Come stai?» is informal (tu). To an elder or stranger use «Come sta?» (Lei). «Come va?» is the relaxed everyday version." },
  { id: 3, level: 'A1', focus: 'food', it: 'Vorrei un caffè, per favore.',
    en: "I'd like a coffee, please.", nl: 'Ik wil graag een koffie, alstublieft.',
    alt: 'Un caffè, per favore.',
    note: "«Vorrei» (I would like) is the polite way to order – «Voglio» (I want) sounds blunt. At the bar locals simply say «Un caffè, per favore»." },
  { id: 4, level: 'A1', focus: 'chat', it: 'Mi chiamo Anna.',
    en: 'My name is Anna.', nl: 'Ik heet Anna.',
    alt: 'Sono Anna.',
    note: "Literally «I call myself Anna» (reflexive verb chiamarsi). Don't translate word-for-word: «My name» is not used here." },
  { id: 5, level: 'A2', focus: 'travel', it: 'Quanto costa il biglietto per Firenze?',
    en: 'How much is the ticket to Florence?', nl: 'Hoeveel kost het kaartje naar Florence?',
    alt: 'Il biglietto per Firenze quanto costa?',
    note: "Italian often moves the question word to the end in speech. Destinations take «per» (towards): «un biglietto per Firenze»." },
  { id: 6, level: 'A2', focus: 'food', it: 'Il conto, per favore.',
    en: 'The bill, please.', nl: 'De rekening, alstublieft.',
    alt: 'Possiamo avere il conto, per favore?',
    note: "You usually have to ask for the bill – waiters won't bring it. A small «coperto» (cover charge) is normal and tipping is optional." },
  { id: 7, level: 'A2', focus: 'chat', it: 'Ci vediamo domani sera.',
    en: 'See you tomorrow evening.', nl: 'Tot morgenavond.',
    alt: 'A domani sera!',
    note: "«Ci vediamo» literally means «we see each other» – a reciprocal use of the reflexive form, very common for making plans." },
  { id: 8, level: 'A2', focus: 'grammar', it: 'Ho mangiato una pizza ieri.',
    en: 'I ate a pizza yesterday.', nl: 'Ik heb gisteren een pizza gegeten.',
    alt: 'Ieri ho mangiato una pizza.',
    note: "Passato prossimo = auxiliary (avere/essere) + past participle. Most verbs use «avere»; verbs of movement like «andare» use «essere»." },
  { id: 9, level: 'B1', focus: 'travel', it: 'Sapresti dirmi come arrivare al centro?',
    en: 'Could you tell me how to get to the centre?', nl: 'Zou je me kunnen zeggen hoe ik in het centrum kom?',
    alt: 'Come si arriva in centro?',
    note: "Conditional = extra polite. This is the tu form; to a stranger say «Saprebbe dirmi…» (Lei)." },
  { id: 10, level: 'B1', focus: 'chat', it: "Non vedo l'ora di vederti.",
    en: "I can't wait to see you.", nl: 'Ik kan niet wachten om je te zien.',
    alt: 'Ho una gran voglia di vederti.',
    note: "An idiom: literally «I don't see the hour». Never translate «can't wait» word-for-word." },
  { id: 11, level: 'B1', focus: 'food', it: 'Questo piatto è tipico della cucina romana.',
    en: 'This dish is typical of Roman cuisine.', nl: 'Dit gerecht is typisch voor de Romeinse keuken.',
    alt: 'Questo è un piatto tipico romano.',
    note: "«della» = di + la. Adjectives of origin (romana) are lowercase and agree with the noun (cucina → romana)." },
  { id: 12, level: 'B1', focus: 'grammar', it: 'Quando ero piccolo, andavo al mare ogni estate.',
    en: 'When I was little, I went to the sea every summer.', nl: 'Toen ik klein was, ging ik elke zomer naar zee.',
    alt: 'Da piccolo andavo al mare ogni estate.',
    note: "Imperfetto (ero, andavo) describes habits and backgrounds in the past – the «used to» tense." },
  { id: 13, level: 'B2', focus: 'chat', it: 'Se avessi più tempo, viaggerei di più.',
    en: 'If I had more time, I would travel more.', nl: 'Als ik meer tijd had, zou ik meer reizen.',
    alt: 'Se solo avessi più tempo, viaggerei di più.',
    note: "Hypothetical «if»: congiuntivo imperfetto (avessi) in the if-clause + condizionale (viaggerei) in the result." },
  { id: 14, level: 'B2', focus: 'food', it: 'Mangiare fuori in Italia è un rito, non solo un pasto.',
    en: 'Eating out in Italy is a ritual, not just a meal.', nl: 'Uit eten gaan in Italië is een ritueel, niet slechts een maaltijd.',
    alt: 'Mangiare fuori in Italia è più che un semplice pasto: è un vero rito.',
    note: "The infinitive works as a noun subject (Mangiare…). «Fuori» = outside, hence «mangiare fuori» = eat out." },
  { id: 15, level: 'B2', focus: 'travel', it: 'Mi scusi, potrebbe indicarmi la strada per il museo?',
    en: 'Excuse me, could you show me the way to the museum?', nl: 'Pardon, kunt u mij de weg naar het museum wijzen?',
    alt: 'Scusi, per andare al museo?',
    note: "Fully formal (Lei + conditional). Italians often just say «Scusi, per andare al museo?» – short and natural." },
  { id: 16, level: 'B2', focus: 'grammar', it: 'Penso che sia già partito.',
    en: 'I think he has already left.', nl: 'Ik denk dat hij al vertrokken is.',
    alt: 'Credo sia già partito.',
    note: "«Pensare che» + congiuntivo (sia). After opinion verbs Italian wants the subjunctive; «che» can be dropped after «credo»." }
];

const PRONOUNS = ['io', 'tu', 'lui/lei', 'noi', 'voi', 'loro'];

const TENSES = {
  presente:     { label: 'Presente',         nl: 'tegenwoordige tijd',          level: 'A1' },
  passato:      { label: 'Passato prossimo', nl: 'voltooid tegenwoordige tijd', level: 'A2' },
  imperfetto:   { label: 'Imperfetto',       nl: 'onvoltooid verleden tijd',    level: 'B1' },
  futuro:       { label: 'Futuro semplice',  nl: 'toekomende tijd',             level: 'B1' },
  condizionale: { label: 'Condizionale',     nl: 'voorwaardelijke wijs',        level: 'B2' }
};

// Starter verbs, copied into the database on first run (then extend via "Add verbs").
// A verb may carry `forms` (tense -> six comma-separated forms: io, tu, lui/lei, noi, voi, loro)
// that override the conjugation rules. Other tenses are generated from the rules in app.js.
// Optional fields: aux:'essere', pp:'irregular participle', isc:true (-isco verbs).
const SEED_VERBS = [
  { inf: 'essere', en: 'to be', nl: 'zijn', level: 'A1', aux: 'essere', forms: {
    presente: 'sono,sei,è,siamo,siete,sono',
    passato: 'sono stato,sei stato,è stato,siamo stati,siete stati,sono stati',
    imperfetto: 'ero,eri,era,eravamo,eravate,erano',
    futuro: 'sarò,sarai,sarà,saremo,sarete,saranno',
    condizionale: 'sarei,saresti,sarebbe,saremmo,sareste,sarebbero' } },
  { inf: 'avere', en: 'to have', nl: 'hebben', level: 'A1', forms: {
    presente: 'ho,hai,ha,abbiamo,avete,hanno',
    passato: 'ho avuto,hai avuto,ha avuto,abbiamo avuto,avete avuto,hanno avuto',
    imperfetto: 'avevo,avevi,aveva,avevamo,avevate,avevano',
    futuro: 'avrò,avrai,avrà,avremo,avrete,avranno',
    condizionale: 'avrei,avresti,avrebbe,avremmo,avreste,avrebbero' } },
  { inf: 'parlare', en: 'to speak', nl: 'spreken', level: 'A1', forms: {
    presente: 'parlo,parli,parla,parliamo,parlate,parlano',
    passato: 'ho parlato,hai parlato,ha parlato,abbiamo parlato,avete parlato,hanno parlato',
    imperfetto: 'parlavo,parlavi,parlava,parlavamo,parlavate,parlavano',
    futuro: 'parlerò,parlerai,parlerà,parleremo,parlerete,parleranno',
    condizionale: 'parlerei,parleresti,parlerebbe,parleremmo,parlereste,parlerebbero' } },
  { inf: 'mangiare', en: 'to eat', nl: 'eten', level: 'A1', forms: {
    presente: 'mangio,mangi,mangia,mangiamo,mangiate,mangiano',
    passato: 'ho mangiato,hai mangiato,ha mangiato,abbiamo mangiato,avete mangiato,hanno mangiato',
    imperfetto: 'mangiavo,mangiavi,mangiava,mangiavamo,mangiavate,mangiavano',
    futuro: 'mangerò,mangerai,mangerà,mangeremo,mangerete,mangeranno',
    condizionale: 'mangerei,mangeresti,mangerebbe,mangeremmo,mangereste,mangerebbero' } },
  { inf: 'andare', en: 'to go', nl: 'gaan', level: 'A1', aux: 'essere', forms: {
    presente: 'vado,vai,va,andiamo,andate,vanno',
    passato: 'sono andato,sei andato,è andato,siamo andati,siete andati,sono andati',
    imperfetto: 'andavo,andavi,andava,andavamo,andavate,andavano',
    futuro: 'andrò,andrai,andrà,andremo,andrete,andranno',
    condizionale: 'andrei,andresti,andrebbe,andremmo,andreste,andrebbero' } },
  { inf: 'fare', en: 'to do / make', nl: 'doen / maken', level: 'A1', forms: {
    presente: 'faccio,fai,fa,facciamo,fate,fanno',
    passato: 'ho fatto,hai fatto,ha fatto,abbiamo fatto,avete fatto,hanno fatto',
    imperfetto: 'facevo,facevi,faceva,facevamo,facevate,facevano',
    futuro: 'farò,farai,farà,faremo,farete,faranno',
    condizionale: 'farei,faresti,farebbe,faremmo,fareste,farebbero' } },
  { inf: 'volere', en: 'to want', nl: 'willen', level: 'A2', forms: {
    presente: 'voglio,vuoi,vuole,vogliamo,volete,vogliono',
    passato: 'ho voluto,hai voluto,ha voluto,abbiamo voluto,avete voluto,hanno voluto',
    imperfetto: 'volevo,volevi,voleva,volevamo,volevate,volevano',
    futuro: 'vorrò,vorrai,vorrà,vorremo,vorrete,vorranno',
    condizionale: 'vorrei,vorresti,vorrebbe,vorremmo,vorreste,vorrebbero' } },
  { inf: 'potere', en: 'to be able to', nl: 'kunnen', level: 'A2', forms: {
    presente: 'posso,puoi,può,possiamo,potete,possono',
    passato: 'ho potuto,hai potuto,ha potuto,abbiamo potuto,avete potuto,hanno potuto',
    imperfetto: 'potevo,potevi,poteva,potevamo,potevate,potevano',
    futuro: 'potrò,potrai,potrà,potremo,potrete,potranno',
    condizionale: 'potrei,potresti,potrebbe,potremmo,potreste,potrebbero' } },
  { inf: 'venire', en: 'to come', nl: 'komen', level: 'A2', aux: 'essere', forms: {
    presente: 'vengo,vieni,viene,veniamo,venite,vengono',
    passato: 'sono venuto,sei venuto,è venuto,siamo venuti,siete venuti,sono venuti',
    imperfetto: 'venivo,venivi,veniva,venivamo,venivate,venivano',
    futuro: 'verrò,verrai,verrà,verremo,verrete,verranno',
    condizionale: 'verrei,verresti,verrebbe,verremmo,verreste,verrebbero' } }
];

// Verbs conjugated by the rules in app.js (only exceptions are listed).
SEED_VERBS.push(
  { inf: 'abitare', en: 'to live (somewhere)', nl: 'wonen', level: 'A1' },
  { inf: 'amare', en: 'to love', nl: 'houden van', level: 'A1' },
  { inf: 'ascoltare', en: 'to listen', nl: 'luisteren', level: 'A1' },
  { inf: 'comprare', en: 'to buy', nl: 'kopen', level: 'A1' },
  { inf: 'lavorare', en: 'to work', nl: 'werken', level: 'A1' },
  { inf: 'studiare', en: 'to study', nl: 'studeren', level: 'A1' },
  { inf: 'cercare', en: 'to look for', nl: 'zoeken', level: 'A2' },
  { inf: 'pagare', en: 'to pay', nl: 'betalen', level: 'A2' },
  { inf: 'viaggiare', en: 'to travel', nl: 'reizen', level: 'A2' },
  { inf: 'aspettare', en: 'to wait', nl: 'wachten', level: 'A2' },
  { inf: 'dormire', en: 'to sleep', nl: 'slapen', level: 'A1' },
  { inf: 'partire', en: 'to leave', nl: 'vertrekken', level: 'A2', aux: 'essere' },
  { inf: 'capire', en: 'to understand', nl: 'begrijpen', level: 'A1', isc: true },
  { inf: 'finire', en: 'to finish', nl: 'eindigen', level: 'A2', isc: true },
  { inf: 'preferire', en: 'to prefer', nl: 'verkiezen', level: 'A2', isc: true },
  { inf: 'leggere', en: 'to read', nl: 'lezen', level: 'A2', pp: 'letto' },
  { inf: 'scrivere', en: 'to write', nl: 'schrijven', level: 'A2', pp: 'scritto' },
  { inf: 'prendere', en: 'to take', nl: 'nemen', level: 'A1', pp: 'preso' },
  { inf: 'vivere', en: 'to live', nl: 'leven', level: 'B1', pp: 'vissuto',
    forms: { futuro: 'vivrò,vivrai,vivrà,vivremo,vivrete,vivranno', condizionale: 'vivrei,vivresti,vivrebbe,vivremmo,vivreste,vivrebbero' } },
  { inf: 'vedere', en: 'to see', nl: 'zien', level: 'A1', pp: 'visto',
    forms: { futuro: 'vedrò,vedrai,vedrà,vedremo,vedrete,vedranno', condizionale: 'vedrei,vedresti,vedrebbe,vedremmo,vedreste,vedrebbero' } },
  { inf: 'dire', en: 'to say', nl: 'zeggen', level: 'A2', pp: 'detto',
    forms: { presente: 'dico,dici,dice,diciamo,dite,dicono', imperfetto: 'dicevo,dicevi,diceva,dicevamo,dicevate,dicevano',
      futuro: 'dirò,dirai,dirà,diremo,direte,diranno', condizionale: 'direi,diresti,direbbe,diremmo,direste,direbbero' } },
  { inf: 'sapere', en: 'to know', nl: 'weten', level: 'A2', pp: 'saputo',
    forms: { presente: 'so,sai,sa,sappiamo,sapete,sanno', futuro: 'saprò,saprai,saprà,sapremo,saprete,sapranno',
      condizionale: 'saprei,sapresti,saprebbe,sapremmo,sapreste,saprebbero' } },
  { inf: 'uscire', en: 'to go out', nl: 'uitgaan', level: 'A2', aux: 'essere',
    forms: { presente: 'esco,esci,esce,usciamo,uscite,escono' } },
  { inf: 'stare', en: 'to stay / be (well)', nl: 'zijn / blijven', level: 'A1', aux: 'essere', pp: 'stato',
    forms: { presente: 'sto,stai,sta,stiamo,state,stanno', futuro: 'starò,starai,starà,staremo,starete,staranno',
      condizionale: 'starei,staresti,starebbe,staremmo,stareste,starebbero' } },
  { inf: 'dare', en: 'to give', nl: 'geven', level: 'A2', pp: 'dato',
    forms: { presente: 'do,dai,dà,diamo,date,danno', futuro: 'darò,darai,darà,daremo,darete,daranno',
      condizionale: 'darei,daresti,darebbe,daremmo,dareste,darebbero' } },
  { inf: 'bere', en: 'to drink', nl: 'drinken', level: 'A1', pp: 'bevuto',
    forms: { presente: 'bevo,bevi,beve,beviamo,bevete,bevono', imperfetto: 'bevevo,bevevi,beveva,bevevamo,bevevate,bevevano',
      futuro: 'berrò,berrai,berrà,berremo,berrete,berranno', condizionale: 'berrei,berresti,berrebbe,berremmo,berreste,berrebbero' } }
);

const reversoUrl = inf => 'https://coniugazione.reverso.net/coniugazione-italiano-verbo-' + inf + '.html';
